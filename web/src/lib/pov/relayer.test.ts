import {
  type Address,
  encodeAbiParameters,
  encodeEventTopics,
  type Hex,
  type Log,
  zeroAddress,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAbuseStore } from "@/lib/store";
import { CLAIM_CHAIN_READS } from "./chain-client";
import { ClaimMintError } from "./minter";
import { CLAIM_WORST_CASE_MS, createRelayer, MAX_SEND_ATTEMPTS, type Relayer } from "./relayer";
import {
  MintRevertedError,
  RELAYER_ABI,
  type RelayerChainClient,
  type RelayerReceipt,
  type RelayerTransaction,
  RPC_TIMEOUT_MS,
  SendRaceError,
} from "./relayer-client";
import { CHAIN_ID, CONTRACT, fakeChain, OTHER_CHAIN_ID, testAccount } from "./testing";
import { SITEVERIFY_TIMEOUT_MS } from "./turnstile";

const account = privateKeyToAccount(generatePrivateKey());
const WALLET = testAccount().address;
const HASH = `0x${"11".repeat(32)}` as const;
const OTHER_HASH = `0x${"22".repeat(32)}` as const;
const ETHER = 10n ** 18n;

/** A `Transfer` log of the contract, as a receipt carries it. */
function transferLog(parameters: {
  from: Address;
  to: Address;
  tokenId: bigint;
  address?: Address;
}) {
  return {
    address: parameters.address ?? CONTRACT,
    topics: encodeEventTopics({
      abi: RELAYER_ABI,
      eventName: "Transfer",
      args: { from: parameters.from, to: parameters.to, tokenId: parameters.tokenId },
    }),
    data: encodeAbiParameters([], []),
  } as unknown as Log;
}

type FakeChain = RelayerChainClient & {
  balance: bigint;
  sends: Array<{ wallet: Address; gas: bigint; bumpPercent: number }>;
  replacements: Array<{ transaction: RelayerTransaction; bumpPercent: number }>;
  estimate: () => Promise<bigint>;
  send: () => Promise<Hex>;
  receipts: Map<string, RelayerReceipt>;
  transactions: Map<string, RelayerTransaction>;
};

function fakeClient(): FakeChain {
  const client: FakeChain = {
    balance: 5n * ETHER,
    sends: [],
    replacements: [],
    estimate: async () => 100_000n,
    send: async () => HASH,
    receipts: new Map(),
    transactions: new Map(),
    getBalance: async () => client.balance,
    estimateMintGas: () => client.estimate(),
    sendMint: async ({ wallet, gas, bumpPercent }) => {
      client.sends.push({ wallet, gas, bumpPercent });
      return client.send();
    },
    getTransaction: async (hash) => client.transactions.get(hash) ?? null,
    getReceipt: async (hash) => client.receipts.get(hash) ?? null,
    replaceTransaction: async (transaction, bumpPercent) => {
      client.replacements.push({ transaction, bumpPercent });
      return OTHER_HASH;
    },
  };
  return client;
}

let chain: FakeChain;
let store: MemoryAbuseStore;
let alerts: string[];
let sleeps: number[];
let clock: number;
let relayer: Relayer;
let errorLog: ReturnType<typeof vi.spyOn>;

function build(
  overrides: { minBalance?: string; alert?: (message: string) => Promise<void> } = {},
) {
  relayer = createRelayer({
    account,
    chains: () => [fakeChain(CHAIN_ID, CONTRACT), fakeChain(31009, null)],
    store,
    minBalance: overrides.minBalance ?? "1",
    alert:
      overrides.alert ??
      (async (message) => {
        alerts.push(message);
      }),
    clientFor: () => chain,
    // A virtual clock that moves only when the relayer waits, but waits a real
    // tick so other mints interleave: polling for 10 s costs milliseconds.
    now: () => clock,
    sleep: async (milliseconds) => {
      sleeps.push(milliseconds);
      clock += milliseconds;
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  });
}

beforeEach(() => {
  chain = fakeClient();
  store = new MemoryAbuseStore();
  alerts = [];
  sleeps = [];
  clock = 0;
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  build();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const mint = (wallet: Address = WALLET, chainId = CHAIN_ID) => relayer.mint({ chainId, wallet });

describe("relayer.mint", () => {
  it("sends the mint and returns its hash, with a fifth more gas than estimated", async () => {
    await expect(mint()).resolves.toEqual({ txHash: HASH });

    expect(chain.sends).toEqual([{ wallet: WALLET, gas: 120_000n, bumpPercent: 0 }]);
  });

  it("is the address of the key, which is public", () => {
    expect(relayer.address).toBe(account.address);
  });

  it("refuses a chain the registry does not serve, and one with no contract", async () => {
    await expect(mint(WALLET, OTHER_CHAIN_ID)).rejects.toMatchObject({ code: "error" });
    await expect(mint(WALLET, 31009)).rejects.toMatchObject({ code: "error" });
    expect(chain.sends).toEqual([]);
  });

  describe("the low-balance guard", () => {
    it("refuses the claim and sends the alert when the balance is under the threshold", async () => {
      chain.balance = ETHER - 1n;

      await expect(mint()).rejects.toMatchObject({ code: "error" });

      expect(chain.sends).toEqual([]);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toContain(account.address);
      expect(alerts[0]).toContain(`chain ${CHAIN_ID}`);
      expect(alerts[0]).toContain("0.999999999999999999 ETH");
      expect(alerts[0]).toContain("1 ETH");
    });

    it("lets a balance exactly at the threshold through", async () => {
      chain.balance = ETHER;

      await expect(mint()).resolves.toEqual({ txHash: HASH });
      expect(alerts).toEqual([]);
    });

    it("alerts once an hour per chain, however many claims bounce", async () => {
      chain.balance = 0n;

      for (let claim = 0; claim < 3; claim++) {
        await expect(mint()).rejects.toBeInstanceOf(ClaimMintError);
      }

      expect(alerts).toHaveLength(1);
    });

    it("still refuses the claim when the alert cannot be sent, and logs only the class", async () => {
      chain.balance = 0n;
      build({
        alert: async () => {
          throw new TypeError("https://hooks.test/secret-path");
        },
      });

      await expect(mint()).rejects.toMatchObject({ code: "error" });

      expect(errorLog).toHaveBeenCalledWith("[relayer] alert failed: TypeError");
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain("secret-path");
    });

    it("alerts again on the next claim when the delivery failed", async () => {
      chain.balance = 0n;
      let deliveries = 0;
      build({
        alert: async (message) => {
          deliveries += 1;
          if (deliveries === 1) throw new Error("webhook 503");
          alerts.push(message);
        },
      });

      await expect(mint()).rejects.toMatchObject({ code: "error" });
      expect(alerts).toEqual([]);
      await expect(mint()).rejects.toMatchObject({ code: "error" });
      await expect(mint()).rejects.toMatchObject({ code: "error" });

      // The failed delivery gave the hour's slot back; the delivered one keeps it.
      expect(deliveries).toBe(2);
      expect(alerts).toHaveLength(1);
    });

    it("reads the threshold in the chain's own decimals", async () => {
      build({ minBalance: "0.5" });
      chain.balance = ETHER / 2n;

      await expect(mint()).resolves.toEqual({ txHash: HASH });
    });

    it("refuses with a plain error when the balance cannot be read", async () => {
      chain.getBalance = async () => {
        throw new Error("https://rpc.test/key");
      };

      await expect(mint()).rejects.toMatchObject({ code: "error" });

      expect(errorLog).toHaveBeenCalledWith("[relayer] balance failed: Error");
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain("rpc.test");
    });
  });

  describe("the send queue", () => {
    it("sends one mint at a time per chain, holding the lock until the send is accepted", async () => {
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const inFlight: string[] = [];
      chain.send = async () => {
        inFlight.push("start");
        await gate;
        inFlight.push("end");
        return HASH;
      };
      const second = testAccount().address;

      const first = mint();
      await vi.waitFor(() => expect(inFlight).toEqual(["start"]));
      const queued = mint(second);
      // The second mint is polling for the lock, not sending.
      await vi.waitFor(() => expect(sleeps.length).toBeGreaterThan(0));
      expect(chain.sends).toHaveLength(1);

      release();
      await Promise.all([first, queued]);

      expect(inFlight).toEqual(["start", "end", "start", "end"]);
      expect(chain.sends.map((send) => send.wallet)).toEqual([WALLET, second]);
    });

    it("releases the lock when a send fails, so the next mint is not stuck", async () => {
      chain.send = async () => {
        throw new Error("boom");
      };
      await expect(mint()).rejects.toMatchObject({ code: "error" });

      chain.send = async () => HASH;
      await expect(mint()).resolves.toEqual({ txHash: HASH });
    });

    it("gives up with a plain error when the queue stays busy", async () => {
      await store.acquireLock(`relayer:send:${CHAIN_ID}`, 3600);

      await expect(mint()).rejects.toMatchObject({ code: "error" });

      expect(chain.sends).toEqual([]);
      // It waited its 10 seconds in polls, not in one stretch.
      expect(clock).toBeGreaterThanOrEqual(10_000);
      expect(sleeps.length).toBeGreaterThan(10);
    });

    it("uses a lock per chain", async () => {
      await store.acquireLock(`relayer:send:${CHAIN_ID + 1}`, 60);

      await expect(mint()).resolves.toEqual({ txHash: HASH });
    });
  });

  describe("what the contract refuses", () => {
    it.each([
      ["AlreadyClaimed", "already_claimed"],
      ["DailyCapExceeded", "daily_limit"],
      ["AccessControlUnauthorizedAccount", "error"],
    ])("maps a simulated %s to %s without sending", async (reason, code) => {
      chain.estimate = async () => {
        throw new MintRevertedError(reason);
      };

      await expect(mint()).rejects.toMatchObject({ code });

      expect(chain.sends).toEqual([]);
    });
  });

  describe("retries", () => {
    it("tries again with a higher fee after a nonce collision, up to a bound", async () => {
      let attempts = 0;
      chain.send = async () => {
        attempts += 1;
        if (attempts < 3) throw new SendRaceError();
        return HASH;
      };

      await expect(mint()).resolves.toEqual({ txHash: HASH });

      expect(chain.sends.map((send) => send.bumpPercent)).toEqual([0, 25, 50]);
      expect(sleeps).toHaveLength(2);
    });

    it("stops after the bound and answers a plain error", async () => {
      chain.send = async () => {
        throw new SendRaceError();
      };

      await expect(mint()).rejects.toMatchObject({ code: "error" });

      expect(chain.sends).toHaveLength(MAX_SEND_ATTEMPTS);
    });

    it("does not send again after a failure that may have reached the node", async () => {
      chain.send = async () => {
        throw new Error("timeout");
      };

      await expect(mint()).rejects.toMatchObject({ code: "error" });

      expect(chain.sends).toHaveLength(1);
      expect(errorLog).toHaveBeenCalledWith("[relayer] send failed: Error");
    });

    it("asks again when the estimate fails before anything was sent", async () => {
      let calls = 0;
      chain.estimate = async () => {
        calls += 1;
        if (calls === 1) throw new Error("rpc hiccup");
        return 100_000n;
      };

      await expect(mint()).resolves.toEqual({ txHash: HASH });
      expect(calls).toBe(2);
    });

    it("stops asking after the bound when the estimate keeps failing", async () => {
      let calls = 0;
      chain.estimate = async () => {
        calls += 1;
        throw new Error("rpc down");
      };

      await expect(mint()).rejects.toMatchObject({ code: "error" });

      expect(calls).toBe(MAX_SEND_ATTEMPTS);
      expect(chain.sends).toEqual([]);
    });
  });

  describe("the lock's life", () => {
    it("fits the worst case of a claim under the route's time limit", async () => {
      const { maxDuration } = await import("@/app/api/pov/claim/route");

      // Everything a claim waits on, one after the other: the bot check, the
      // chain reads, then the relayer. Room is left for the store and the response.
      const worstCase =
        SITEVERIFY_TIMEOUT_MS + CLAIM_CHAIN_READS * RPC_TIMEOUT_MS + CLAIM_WORST_CASE_MS;
      expect(worstCase + 10_000).toBeLessThanOrEqual(maxDuration * 1000);
    });

    it("does not retry an attempt that would run past the lock", async () => {
      // A slow node: the estimate takes the whole attempt budget, then fails
      // before anything was sent. A second attempt would end after the lock
      // lapsed, so the mint stops instead of sending as a stranger to the queue.
      let calls = 0;
      chain.estimate = async () => {
        calls += 1;
        clock += 20_000;
        throw new Error("rpc slow");
      };

      await expect(mint()).rejects.toMatchObject({ code: "error" });

      expect(calls).toBe(1);
      expect(chain.sends).toEqual([]);
    });

    it("retries while a whole attempt still fits", async () => {
      let calls = 0;
      chain.estimate = async () => {
        calls += 1;
        clock += 5_000;
        if (calls === 1) throw new Error("rpc slow");
        return 100_000n;
      };

      await expect(mint()).resolves.toEqual({ txHash: HASH });
      expect(calls).toBe(2);
    });

    it("does not send a collision's retry once the lock is nearly over", async () => {
      chain.send = async () => {
        clock += 15_000;
        throw new SendRaceError();
      };

      await expect(mint()).rejects.toMatchObject({ code: "error" });

      expect(chain.sends).toHaveLength(1);
    });
  });

  it("never logs the key, however a failure is reported", async () => {
    chain.send = async () => {
      throw new Error(`failed with ${account.address}`);
    };
    await mint().catch(() => {});

    const logged = JSON.stringify([...errorLog.mock.calls, ...vi.mocked(console.info).mock.calls]);
    expect(logged).not.toContain(account.address);
  });
});

describe("relayer.inspect", () => {
  const receipt = (overrides: Partial<RelayerReceipt> = {}): RelayerReceipt => ({
    status: "success",
    from: account.address,
    to: CONTRACT,
    logs: [transferLog({ from: zeroAddress, to: WALLET, tokenId: 9n })],
    ...overrides,
  });

  it("reads the token id from the mint's Transfer log", async () => {
    chain.receipts.set(HASH, receipt());

    await expect(relayer.inspect(CHAIN_ID, HASH)).resolves.toEqual({
      state: "confirmed",
      tokenId: 9n,
    });
  });

  it("ignores a Transfer that is not a mint, and one from another contract", async () => {
    chain.receipts.set(
      HASH,
      receipt({
        logs: [
          transferLog({ from: WALLET, to: account.address, tokenId: 1n }),
          transferLog({ from: zeroAddress, to: WALLET, tokenId: 2n, address: OTHER_CONTRACT }),
        ],
      }),
    );

    await expect(relayer.inspect(CHAIN_ID, HASH)).resolves.toEqual({ state: "foreign" });
  });

  it("reports a revert", async () => {
    chain.receipts.set(HASH, receipt({ status: "reverted", logs: [] }));

    await expect(relayer.inspect(CHAIN_ID, HASH)).resolves.toEqual({ state: "reverted" });
  });

  it("does not describe a transaction another account sent, or one to another address", async () => {
    chain.receipts.set(HASH, receipt({ from: WALLET }));
    chain.receipts.set(OTHER_HASH, receipt({ to: WALLET }));
    chain.receipts.set(`0x${"33".repeat(32)}`, receipt({ to: null }));

    await expect(relayer.inspect(CHAIN_ID, HASH)).resolves.toEqual({ state: "foreign" });
    await expect(relayer.inspect(CHAIN_ID, OTHER_HASH)).resolves.toEqual({ state: "foreign" });
    await expect(relayer.inspect(CHAIN_ID, `0x${"33".repeat(32)}`)).resolves.toEqual({
      state: "foreign",
    });
  });

  it("is pending while the pool holds it, unknown when nothing does", async () => {
    chain.transactions.set(HASH, {
      from: account.address,
      nonce: 1,
      to: CONTRACT,
      input: "0x",
      gas: 1n,
    });

    await expect(relayer.inspect(CHAIN_ID, HASH)).resolves.toEqual({ state: "pending" });
    await expect(relayer.inspect(CHAIN_ID, OTHER_HASH)).resolves.toEqual({ state: "unknown" });
  });

  it("does not call a pooled transaction of another account or to another address its own", async () => {
    const pooled = { nonce: 1, input: "0x", gas: 1n } as const;
    chain.transactions.set(HASH, { ...pooled, from: WALLET, to: CONTRACT });
    chain.transactions.set(OTHER_HASH, { ...pooled, from: account.address, to: WALLET });

    await expect(relayer.inspect(CHAIN_ID, HASH)).resolves.toEqual({ state: "foreign" });
    await expect(relayer.inspect(CHAIN_ID, OTHER_HASH)).resolves.toEqual({ state: "foreign" });
  });

  it("refuses a chain the registry does not serve", async () => {
    await expect(relayer.inspect(OTHER_CHAIN_ID, HASH)).rejects.toBeInstanceOf(ClaimMintError);
  });
});

describe("relayer.speedUp", () => {
  it("sends the same transaction again, 25% dearer, and returns the new hash", async () => {
    const transaction: RelayerTransaction = {
      from: account.address,
      nonce: 4,
      to: CONTRACT,
      input: "0xdead",
      gas: 120_000n,
      maxFeePerGas: 100n,
      maxPriorityFeePerGas: 10n,
    };
    chain.transactions.set(HASH, transaction);

    await expect(relayer.speedUp(CHAIN_ID, HASH)).resolves.toBe(OTHER_HASH);

    expect(chain.replacements).toEqual([{ transaction, bumpPercent: 25 }]);
  });

  it("fails when the transaction is no longer in the pool", async () => {
    await expect(relayer.speedUp(CHAIN_ID, HASH)).rejects.toThrow("not in the pool");
    expect(chain.replacements).toEqual([]);
  });
});

const OTHER_CONTRACT = "0x00000000000000000000000000000000000b0b00" as Address;
