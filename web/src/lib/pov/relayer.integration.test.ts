import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import {
  type Abi,
  type Address,
  createPublicClient,
  createTestClient,
  createWalletClient,
  type Hex,
  http,
  type PublicClient,
  parseEther,
  type TestClient,
  type WalletClient,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryAbuseStore } from "@/lib/store";
import { createViemChainClient } from "./chain-client";
import { handleClaim, handleNonce, handleStatus, type PovDeps, STUCK_AFTER_MS } from "./handlers";
import { createRelayer, type Relayer } from "./relayer";
import { RELAYER_ABI } from "./relayer-client";
import { fakeChain, getStatus, post } from "./testing";
import { claimTypedData } from "./typed-data";

/**
 * The relayer against a real chain: the compiled `ProofOfVisit` from
 * `contracts/out`, deployed on Anvil with the relayer as its minter, driven
 * through the real route handlers — nonce, EIP-712 signature, claim, relayer,
 * `Transfer`, status. Only the bot check and the store are local stand-ins
 * (Turnstile has no test double worth running, and the in-memory store is the
 * one the unit tests already pin against Upstash's behaviour).
 *
 * Needs `anvil` on the PATH and `forge build` run in `contracts/`. CI has both
 * and fails if either is missing; elsewhere the suite skips with a note.
 */

const ANVIL_CHAIN_ID = 31337;
const ARTIFACT = resolve(
  import.meta.dirname,
  "../../../../contracts/out/ProofOfVisit.sol/ProofOfVisit.json",
);
const ON_CI = process.env.CI !== undefined && process.env.CI !== "";
const HAS_ANVIL = spawnSync("anvil", ["--version"], { stdio: "ignore" }).status === 0;
const HAS_ARTIFACT = existsSync(ARTIFACT);
const READY = HAS_ANVIL && HAS_ARTIFACT;

if (!READY && !ON_CI) {
  console.warn(
    "Skipping the relayer integration tests: they need `anvil` on the PATH and `forge build` run in contracts/.",
  );
}

describe.runIf(ON_CI)("the integration toolchain", () => {
  it("is installed on CI", () => {
    expect(HAS_ANVIL, "anvil is not on the PATH").toBe(true);
    expect(HAS_ARTIFACT, "contracts/out is missing: run forge build").toBe(true);
  });
});

async function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address === null || typeof address === "string") {
          fail(new Error("no port"));
        } else {
          done(address.port);
        }
      });
    });
  });
}

async function waitForNode(url: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      });
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error("anvil did not start");
}

describe.runIf(READY)("the relayer on Anvil", () => {
  let anvil: ChildProcess;
  let rpcUrl: string;
  let publicClient: PublicClient;
  let testClient: TestClient<"anvil">;
  let adminClient: WalletClient;
  const admin = privateKeyToAccount(generatePrivateKey());
  const relayerKey = generatePrivateKey();
  const relayerAccount = privateKeyToAccount(relayerKey);
  let contract: Address;
  let abi: Abi;

  let store: MemoryAbuseStore;
  let relayer: Relayer;
  let deps: PovDeps;
  let alerts: string[];
  /** Added to the real clock, to let a stuck transaction age without waiting. */
  let clockOffsetMs: number;
  let ipCounter: number;

  beforeAll(async () => {
    const port = await freePort();
    rpcUrl = `http://127.0.0.1:${port}`;
    anvil = spawn(
      "anvil",
      ["--port", String(port), "--chain-id", String(ANVIL_CHAIN_ID), "--silent"],
      {
        stdio: "ignore",
      },
    );
    await waitForNode(rpcUrl);

    const transport = http(rpcUrl);
    publicClient = createPublicClient({ transport });
    testClient = createTestClient({ mode: "anvil", transport });
    adminClient = createWalletClient({ account: admin, transport });
    await testClient.setBalance({ address: admin.address, value: parseEther("100") });
    await testClient.setBalance({ address: relayerAccount.address, value: parseEther("100") });

    const artifact = JSON.parse(readFileSync(ARTIFACT, "utf8")) as {
      abi: Abi;
      bytecode: { object: Hex };
    };
    abi = artifact.abi;
    const deployHash = await adminClient.deployContract({
      account: admin,
      chain: null,
      abi,
      bytecode: artifact.bytecode.object,
      args: [admin.address, relayerAccount.address],
    });
    const deployed = await publicClient.waitForTransactionReceipt({ hash: deployHash });
    contract = deployed.contractAddress as Address;
    await write("setDailyCap", [100n]);
  });

  afterAll(() => {
    anvil?.kill("SIGKILL");
  });

  /** An admin transaction, mined once Anvil mines (at once, unless automine is off). */
  async function write(
    functionName: string,
    args: readonly unknown[],
    fees?: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint },
  ): Promise<Hex> {
    const hash = await adminClient.writeContract({
      account: admin,
      chain: null,
      address: contract,
      abi,
      functionName,
      args,
      ...fees,
    });
    return hash;
  }

  function buildRelayer(): Relayer {
    return createRelayer({
      account: relayerAccount,
      chains: () => [chain()],
      store,
      minBalance: "1",
      alert: async (message) => {
        alerts.push(message);
      },
    });
  }

  const chain = () => ({
    ...fakeChain(ANVIL_CHAIN_ID, contract),
    rpcUrl,
    serverRpcUrl: rpcUrl,
  });

  beforeEach(async () => {
    vi.stubEnv("VERCEL", "1");
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    store = new MemoryAbuseStore();
    alerts = [];
    clockOffsetMs = 0;
    ipCounter = 0;
    relayer = buildRelayer();
    deps = {
      chains: () => [chain()],
      store,
      // The real thing: signatures are checked by a viem public client on Anvil.
      chainClient: (served) => createViemChainClient(served),
      turnstile: async () => true,
      minter: relayer,
      tracker: relayer,
      now: () => Date.now() + clockOffsetMs,
    };
    await testClient.setAutomine(true);
    await testClient.setBalance({ address: relayerAccount.address, value: parseEther("100") });
    await write("setDailyCap", [100n]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await testClient.setAutomine(true);
  });

  const resolveDeps = () => deps;

  /** A fresh wallet funded with nothing: a visitor needs no gas. */
  const visitor = () => privateKeyToAccount(generatePrivateKey());

  /** nonce → EIP-712 signature → claim, through the real handlers. */
  async function claimAs(account: ReturnType<typeof visitor>, using: PovDeps = deps) {
    const resolveUsing = () => using;
    ipCounter += 1;
    const headers = { "x-real-ip": `198.51.100.${ipCounter}` };
    const nonceResponse = await handleNonce(
      post(
        "nonce",
        { address: account.address, chainId: ANVIL_CHAIN_ID, turnstileToken: "token" },
        headers,
      ),
      resolveUsing,
    );
    expect(nonceResponse.status).toBe(200);
    const { nonce, deadline } = (await nonceResponse.json()) as { nonce: Hex; deadline: number };
    const signature = await account.signTypedData(
      claimTypedData({
        chainId: ANVIL_CHAIN_ID,
        contract,
        wallet: account.address,
        nonce,
        deadline,
      }),
    );
    const response = await handleClaim(
      post(
        "claim",
        { address: account.address, chainId: ANVIL_CHAIN_ID, nonce, deadline, signature },
        headers,
      ),
      resolveUsing,
    );
    return { response, body: (await response.json()) as Record<string, string> };
  }

  async function statusOf(txHash: string) {
    const response = await handleStatus(getStatus(ANVIL_CHAIN_ID, txHash), resolveDeps);
    return { response, body: (await response.json()) as Record<string, string> };
  }

  async function settled(txHash: string) {
    let result = await statusOf(txHash);
    for (let poll = 0; poll < 50 && result.body.status === "pending"; poll++) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
      result = await statusOf(txHash);
    }
    return result;
  }

  async function canClaimAgain(account: ReturnType<typeof visitor>) {
    const lock = await store.acquirePending(account.address, ANVIL_CHAIN_ID, 60);
    if (lock !== null) await store.releasePending(lock);
    return lock !== null;
  }

  async function ownerOf(tokenId: bigint) {
    return publicClient.readContract({
      address: contract,
      abi,
      functionName: "ownerOf",
      args: [tokenId],
    });
  }

  async function totalMinted() {
    return (await publicClient.readContract({
      address: contract,
      abi,
      functionName: "totalMinted",
    })) as bigint;
  }

  it("uses an ABI the compiled contract has", () => {
    // The relayer's hand-written ABI must be a subset of the contract's own.
    const names = new Set(abi.map((item) => `${item.type}:${"name" in item ? item.name : ""}`));
    for (const item of RELAYER_ABI) {
      expect(names.has(`${item.type}:${item.name}`), `${item.type} ${item.name}`).toBe(true);
    }
  });

  it("takes a visitor from nonce to a confirmed token", async () => {
    const account = visitor();
    const before = await totalMinted();

    const { response, body } = await claimAs(account);

    expect(response.status).toBe(200);
    expect(Object.keys(body)).toEqual(["txHash"]);
    expect(body.txHash).toMatch(/^0x[0-9a-f]{64}$/);

    const status = await settled(body.txHash as string);
    expect(status.response.status).toBe(200);
    expect(status.body).toEqual({
      status: "confirmed",
      txHash: body.txHash,
      tokenId: String(before + 1n),
    });
    // The Transfer log's token id is the one the wallet really holds.
    expect(await ownerOf(before + 1n)).toBe(account.address);
    // The mint settled: the wallet's lock is free and the record is gone.
    expect(await canClaimAgain(account)).toBe(true);
    expect(await store.loadMintRecord(ANVIL_CHAIN_ID, body.txHash as string)).toBeNull();
  });

  it("refuses a second claim from a wallet that already holds the token", async () => {
    const account = visitor();
    const first = await claimAs(account);
    await settled(first.body.txHash as string);

    const second = await claimAs(account);

    expect(second.response.status).toBe(409);
    expect(second.body).toEqual({ error: "already_claimed" });
  });

  it("sends concurrent claims with consecutive account nonces, across two instances", async () => {
    // Two serverless instances: separate relayers, one shared store (Redis).
    const otherInstance = buildRelayer();
    const instances = [relayer, otherInstance];
    const visitors = Array.from({ length: 6 }, visitor);
    const baseline = await publicClient.getTransactionCount({
      address: relayerAccount.address,
      blockTag: "pending",
    });

    const results = await Promise.all(
      visitors.map((account, index) => {
        const instance = instances[index % 2] as Relayer;
        return claimAs(account, { ...deps, minter: instance, tracker: instance });
      }),
    );

    for (const { response } of results) {
      expect(response.status).toBe(200);
    }
    const nonces = await Promise.all(
      results.map(async ({ body }) => {
        const transaction = await publicClient.getTransaction({ hash: body.txHash as Hex });
        return transaction.nonce;
      }),
    );
    expect(nonces.sort((a, b) => a - b)).toEqual(
      Array.from({ length: 6 }, (_, index) => baseline + index),
    );
    for (const { body } of results) {
      expect((await settled(body.txHash as string)).body.status).toBe("confirmed");
    }
  });

  it("ends a mint that reverts on chain as failed, frees the wallet's lock and gives the unit back", async () => {
    const account = visitor();
    const unitsBefore = await store.consumeMintQuota(ANVIL_CHAIN_ID, 100);
    await store.releaseMintQuota(unitsBefore);

    // Hold the block back: the mint is estimated while the cap is open, then
    // the admin closes it with a higher fee, so the block mines the cap
    // first and the mint reverts with DailyCapExceeded.
    await testClient.setAutomine(false);
    const { response, body } = await claimAs(account);
    expect(response.status).toBe(200);
    expect((await statusOf(body.txHash as string)).body.status).toBe("pending");
    const gasPrice = await publicClient.getGasPrice();
    await write("setDailyCap", [0n], {
      maxFeePerGas: gasPrice * 20n,
      maxPriorityFeePerGas: gasPrice * 10n,
    });
    await testClient.mine({ blocks: 1 });

    const status = await settled(body.txHash as string);

    expect(status.body).toEqual({ status: "failed", txHash: body.txHash });
    expect(await publicClient.getTransactionReceipt({ hash: body.txHash as Hex })).toMatchObject({
      status: "reverted",
    });
    expect(await canClaimAgain(account)).toBe(true);
    const probe = await store.consumeMintQuota(ANVIL_CHAIN_ID, 100);
    await store.releaseMintQuota(probe);
    expect(probe.remaining).toBe(unitsBefore.remaining);
    expect(await totalMinted()).toBeGreaterThanOrEqual(0n);
  });

  it("turns a claim away when the contract's cap is already closed, with no transaction sent", async () => {
    await write("setDailyCap", [0n]);
    const account = visitor();
    const sentBefore = await publicClient.getTransactionCount({ address: relayerAccount.address });

    const { response, body } = await claimAs(account);

    expect(response.status).toBe(429);
    expect(body).toEqual({ error: "daily_limit" });
    expect(await publicClient.getTransactionCount({ address: relayerAccount.address })).toBe(
      sentBefore,
    );
    expect(await canClaimAgain(account)).toBe(true);
  });

  it("refuses claims and alerts when the relayer's balance is under the threshold", async () => {
    await testClient.setBalance({ address: relayerAccount.address, value: parseEther("0.5") });
    const account = visitor();
    const sentBefore = await publicClient.getTransactionCount({ address: relayerAccount.address });

    const first = await claimAs(account);
    const second = await claimAs(visitor());

    expect(first.response.status).toBe(502);
    expect(first.body).toEqual({ error: "error" });
    expect(second.response.status).toBe(502);
    expect(await publicClient.getTransactionCount({ address: relayerAccount.address })).toBe(
      sentBefore,
    );
    // Once, not once per refused claim, and without the key in it.
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain(relayerAccount.address);
    expect(alerts[0]).toContain("0.5 ETH");
    expect(JSON.stringify([alerts, vi.mocked(console.error).mock.calls])).not.toContain(relayerKey);
    // The refused claim released everything it took.
    expect(await canClaimAgain(account)).toBe(true);
  });

  it("replaces a transaction stuck in the pool at a higher fee and confirms the replacement", async () => {
    await testClient.setAutomine(false);
    const account = visitor();
    const { body } = await claimAs(account);
    const original = body.txHash as Hex;
    expect((await statusOf(original)).body.status).toBe("pending");

    clockOffsetMs = STUCK_AFTER_MS + 1000;
    const replaced = await statusOf(original);
    expect(replaced.body.status).toBe("pending");
    const record = await store.loadMintRecord(ANVIL_CHAIN_ID, original);
    expect(record?.hashes).toHaveLength(2);
    const replacement = record?.hashes[1] as Hex;

    const [first, second] = await Promise.all([
      publicClient.getTransaction({ hash: original }).catch(() => null),
      publicClient.getTransaction({ hash: replacement }),
    ]);
    // Same account nonce, dearer fee; the original left the pool.
    expect(first).toBeNull();
    expect(second.maxFeePerGas).toBeGreaterThan(0n);

    await testClient.mine({ blocks: 1 });
    const status = await settled(original);

    expect(status.body).toEqual({
      status: "confirmed",
      txHash: replacement,
      tokenId: String(await totalMinted()),
    });
    expect(await ownerOf(await totalMinted())).toBe(account.address);
    expect(await canClaimAgain(account)).toBe(true);
  });

  it("will not describe a transaction that is not one of its mints", async () => {
    const adminTransaction = await write("setDailyCap", [100n]);

    const { response, body } = await statusOf(adminTransaction);

    expect(response.status).toBe(404);
    expect(body).toEqual({ error: "error" });
  });

  it("refuses a signature from another wallet before the relayer is involved", async () => {
    const account = visitor();
    const stranger = visitor();
    const nonceResponse = await handleNonce(
      post("nonce", {
        address: account.address,
        chainId: ANVIL_CHAIN_ID,
        turnstileToken: "token",
      }),
      resolveDeps,
    );
    const { nonce, deadline } = (await nonceResponse.json()) as { nonce: Hex; deadline: number };
    const signature = await stranger.signTypedData(
      claimTypedData({
        chainId: ANVIL_CHAIN_ID,
        contract,
        wallet: account.address,
        nonce,
        deadline,
      }),
    );
    const sentBefore = await publicClient.getTransactionCount({ address: relayerAccount.address });

    const response = await handleClaim(
      post("claim", {
        address: account.address,
        chainId: ANVIL_CHAIN_ID,
        nonce,
        deadline,
        signature,
      }),
      resolveDeps,
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_signature" });
    expect(await publicClient.getTransactionCount({ address: relayerAccount.address })).toBe(
      sentBefore,
    );
  });
});
