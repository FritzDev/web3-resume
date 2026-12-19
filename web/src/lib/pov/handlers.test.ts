import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAIM_ABUSE_LIMITS, PENDING_RETRY_SECONDS } from "@/lib/store";
import { handleClaim, handleNonce } from "./handlers";
import {
  CHAIN_ID,
  ClaimMintError,
  createHarness,
  OTHER_CHAIN_ID,
  OTHER_CONTRACT,
  PREVIEW_CHAIN_ID,
  post,
  signedClaim,
  TEST_IP,
  type TestHarness,
  TX_HASH,
  testAccount,
} from "./testing";
import { TurnstileUnavailableError } from "./turnstile";
import { nonceFromBytes32 } from "./typed-data";

let harness: TestHarness;
let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  // The client IP is trusted only on Vercel, which sets it.
  vi.stubEnv("VERCEL", "1");
  harness = createHarness();
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const deps = () => harness.deps;

async function nonceRequest(body: unknown, headers?: Record<string, string>) {
  const response = await handleNonce(post("nonce", body, headers), deps);
  return { response, body: (await response.json()) as Record<string, unknown> };
}

async function claimRequest(body: unknown, headers?: Record<string, string>) {
  const response = await handleClaim(post("claim", body, headers), deps);
  return { response, body: (await response.json()) as Record<string, unknown> };
}

const validNonceBody = () => ({
  address: testAccount().address,
  chainId: CHAIN_ID,
  turnstileToken: "token-from-the-widget",
});

describe("POST /api/pov/nonce", () => {
  it("issues a single-use bytes32 nonce and a deadline after the bot check", async () => {
    const { response, body } = await nonceRequest(validNonceBody());

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.nonce).toMatch(/^0x0{32}[0-9a-f]{32}$/);
    expect(body.deadline).toBe(harness.nowSeconds() + 600);
    expect(harness.turnstileCalls).toEqual([{ token: "token-from-the-widget", ip: TEST_IP }]);
    // The nonce really is in the store, and is consumable exactly once.
    const token = nonceFromBytes32(body.nonce as string) as string;
    expect(await harness.store.consumeNonce(token)).toBe(true);
    expect(await harness.store.consumeNonce(token)).toBe(false);
  });

  it("accepts an all-lower-case address and refuses a bad checksum", async () => {
    const address = testAccount().address;
    expect(
      (await nonceRequest({ ...validNonceBody(), address: address.toLowerCase() })).response.status,
    ).toBe(200);
    const broken = `0x${address
      .slice(2)
      .replace(/[a-f]/i, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()))}`;
    expect(broken).not.toBe(address);
    const refused = await nonceRequest({ ...validNonceBody(), address: broken });
    expect(refused.response.status).toBe(400);
    expect(refused.body).toEqual({ error: "error" });
  });

  it.each([
    ["no body at all", ""],
    ["not JSON", "{nope"],
    ["an array", "[]"],
    ["a missing token", { address: testAccount().address, chainId: CHAIN_ID }],
    ["an empty token", { ...validNonceBody(), turnstileToken: "" }],
    ["a token past 2048 characters", { ...validNonceBody(), turnstileToken: "x".repeat(2049) }],
    ["a string chain id", { ...validNonceBody(), chainId: String(CHAIN_ID) }],
    ["a fractional chain id", { ...validNonceBody(), chainId: 1.5 }],
    ["an unknown key", { ...validNonceBody(), extra: true }],
    ["a short address", { ...validNonceBody(), address: "0x1234" }],
  ])("rejects %s with a plain error and checks nothing", async (_name, body) => {
    const { response, body: payload } = await nonceRequest(body);

    expect(response.status).toBe(400);
    expect(payload).toEqual({ error: "error" });
    expect(harness.turnstileCalls).toHaveLength(0);
  });

  it("refuses a body past the size cap, declared or streamed", async () => {
    const huge = JSON.stringify({ ...validNonceBody(), turnstileToken: "x".repeat(40_000) });

    const streamed = await nonceRequest(huge);
    const declared = await nonceRequest(huge, { "content-length": String(huge.length) });

    expect(streamed.response.status).toBe(400);
    expect(declared.response.status).toBe(400);
    expect(harness.turnstileCalls).toHaveLength(0);
  });

  it("refuses a request that has no body stream", async () => {
    const response = await handleNonce(
      new Request("http://localhost/api/pov/nonce", { method: "POST" }),
      deps,
    );
    expect(response.status).toBe(400);
  });

  it.each([
    ["a chain outside the registry", 999_999],
    ["a preview chain with no deployed contract", PREVIEW_CHAIN_ID],
  ])("answers unsupported_chain for %s, before spending the bot check", async (_name, chainId) => {
    const { response, body } = await nonceRequest({ ...validNonceBody(), chainId });

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "unsupported_chain" });
    expect(harness.turnstileCalls).toHaveLength(0);
  });

  it("answers bot_check_failed (403) when Turnstile refuses the token, and issues nothing", async () => {
    harness.setHuman(false);

    const { response, body } = await nonceRequest(validNonceBody());

    expect(response.status).toBe(403);
    expect(body).toEqual({ error: "bot_check_failed" });
  });

  it("answers a plain error (502) when Turnstile cannot be reached", async () => {
    harness.deps.turnstile = async () => {
      throw new TurnstileUnavailableError();
    };

    const { response, body } = await nonceRequest(validNonceBody());

    expect(response.status).toBe(502);
    expect(body).toEqual({ error: "error" });
  });

  it("limits nonce requests per IP, with retryAfter, and stops calling Turnstile", async () => {
    const limit = CLAIM_ABUSE_LIMITS.noncePerIpPerHour;
    for (let index = 0; index < limit; index += 1) {
      expect((await nonceRequest(validNonceBody())).response.status).toBe(200);
    }

    const { response, body } = await nonceRequest(validNonceBody());

    expect(response.status).toBe(429);
    expect(body.error).toBe("rate_limited");
    expect(body.retryAfter).toBe(1800);
    expect(response.headers.get("retry-after")).toBe("1800");
    expect(harness.turnstileCalls).toHaveLength(limit);
    // Another network is unaffected.
    expect(
      (await nonceRequest(validNonceBody(), { "x-real-ip": "198.51.100.9" })).response.status,
    ).toBe(200);
  });

  it("returns no internal detail when something unexpected throws", async () => {
    harness.deps.store.issueNonce = async () => {
      throw new Error("redis://default:hunter2@db.internal:6379 refused");
    };

    const { response, body } = await nonceRequest(validNonceBody());

    expect(response.status).toBe(500);
    expect(body).toEqual({ error: "error" });
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("hunter2");
  });

  it("answers a plain error when the dependencies cannot be built", async () => {
    const response = await handleNonce(post("nonce", validNonceBody()), () => {
      throw new Error("UPSTASH_REDIS_REST_TOKEN is missing");
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "error" });
  });
});

describe("POST /api/pov/claim", () => {
  it("mints for a valid signed claim and returns only the transaction hash", async () => {
    const claim = await signedClaim(harness);

    const { response, body } = await claimRequest(claim.body);

    expect(response.status).toBe(200);
    expect(body).toEqual({ txHash: TX_HASH });
    expect(harness.minted).toEqual([{ chainId: CHAIN_ID, wallet: claim.account.address }]);
  });

  it("verifies on the chain the body names, with that chain's contract in the domain", async () => {
    const claim = await signedClaim(harness, {
      domain: { chainId: OTHER_CHAIN_ID, contract: OTHER_CONTRACT },
    });

    const { response } = await claimRequest({ ...claim.body, chainId: OTHER_CHAIN_ID });

    expect(response.status).toBe(200);
    expect(harness.minted).toEqual([{ chainId: OTHER_CHAIN_ID, wallet: claim.account.address }]);
  });

  it("accepts the wallet in lower case and hands the relayer the checksummed one", async () => {
    const claim = await signedClaim(harness);

    const { response } = await claimRequest({
      ...claim.body,
      address: claim.account.address.toLowerCase(),
    });

    expect(response.status).toBe(200);
    expect(harness.minted[0]?.wallet).toBe(claim.account.address);
  });

  it("rejects a signature made for another chain's domain", async () => {
    const claim = await signedClaim(harness, { domain: { chainId: OTHER_CHAIN_ID } });

    const { response, body } = await claimRequest(claim.body);

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "invalid_signature" });
    expect(harness.minted).toHaveLength(0);
  });

  it("rejects a signature made for another contract's domain", async () => {
    const claim = await signedClaim(harness, { domain: { contract: OTHER_CONTRACT } });

    const { body } = await claimRequest(claim.body);

    expect(body).toEqual({ error: "invalid_signature" });
  });

  it("rejects a signature by another wallet", async () => {
    const victim = testAccount();
    const claim = await signedClaim(harness, { wallet: victim.address });

    const { response, body } = await claimRequest({ ...claim.body, address: victim.address });

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "invalid_signature" });
    expect(harness.minted).toHaveLength(0);
  });

  it("rejects a signature checked against a different deadline", async () => {
    const claim = await signedClaim(harness);

    const { body } = await claimRequest({ ...claim.body, deadline: claim.deadline + 1 });

    expect(body).toEqual({ error: "invalid_signature" });
  });

  it("rejects a malformed signature as invalid_signature, not a server error", async () => {
    const claim = await signedClaim(harness);

    const { response, body } = await claimRequest({ ...claim.body, signature: "0x1234" });

    expect(response.status).toBe(400);
    expect(body.error).toBe("invalid_signature");
  });

  it("does not lock the victim's wallet when the signature is not theirs", async () => {
    const victim = testAccount();
    const claim = await signedClaim(harness, { wallet: victim.address });
    await claimRequest({ ...claim.body, address: victim.address });

    expect(await harness.store.acquirePending(victim.address, CHAIN_ID, 60)).not.toBeNull();
  });

  it("rejects a replayed nonce, so a second request cannot mint again", async () => {
    const claim = await signedClaim(harness);
    expect((await claimRequest(claim.body)).response.status).toBe(200);

    const { response, body } = await claimRequest(claim.body);

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "expired" });
    expect(harness.minted).toHaveLength(1);
  });

  it("rejects a nonce this server never issued", async () => {
    const claim = await signedClaim(harness);
    const forged = `0x${"0".repeat(32)}${"1".repeat(32)}`;

    const { body } = await claimRequest({ ...claim.body, nonce: forged });

    expect(body).toEqual({ error: "expired" });
  });

  it.each([
    ["too short", `0x${"1".repeat(32)}`],
    ["upper case", `0x${"0".repeat(32)}${"A".repeat(32)}`],
    ["not padded", `0x${"1".repeat(64)}`],
  ])("rejects a nonce that is %s before touching the store", async (_name, nonce) => {
    const claim = await signedClaim(harness);

    const { response, body } = await claimRequest({ ...claim.body, nonce });

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "error" });
  });

  it("rejects a deadline that has passed, and leaves the nonce unused", async () => {
    const claim = await signedClaim(harness, { deadlineIn: 30 });
    harness.advance(31);

    const { response, body } = await claimRequest(claim.body);

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "expired" });
    // Refused before the nonce was consumed or the IP quota counted.
    expect(await harness.store.consumeNonce(nonceFromBytes32(claim.nonce) as string)).toBe(true);
    expect(harness.minted).toHaveLength(0);
  });

  it("treats a deadline equal to now as passed", async () => {
    const claim = await signedClaim(harness, { deadlineIn: 30 });
    harness.advance(30);

    expect((await claimRequest(claim.body)).body).toEqual({ error: "expired" });
  });

  it("rejects a signed far-future deadline once the nonce itself has lapsed", async () => {
    const claim = await signedClaim(harness, { deadlineIn: 86_400 });
    harness.advance(601);

    const { body } = await claimRequest(claim.body);

    expect(body).toEqual({ error: "expired" });
    expect(harness.minted).toHaveLength(0);
  });

  it.each([
    ["a chain outside the registry", 999_999],
    ["a preview chain with no deployed contract", PREVIEW_CHAIN_ID],
  ])("answers unsupported_chain for %s", async (_name, chainId) => {
    const claim = await signedClaim(harness);

    const { response, body } = await claimRequest({ ...claim.body, chainId });

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "unsupported_chain" });
  });

  it.each([
    ["a missing signature", (body: Record<string, unknown>) => ({ ...body, signature: undefined })],
    ["a non-hex signature", (body: Record<string, unknown>) => ({ ...body, signature: "0xzz" })],
    [
      "an odd-length signature",
      (body: Record<string, unknown>) => ({ ...body, signature: "0x123" }),
    ],
    [
      "an oversized signature",
      (body: Record<string, unknown>) => ({ ...body, signature: `0x${"ab".repeat(9000)}` }),
    ],
    ["a negative deadline", (body: Record<string, unknown>) => ({ ...body, deadline: -1 })],
    [
      "a string deadline",
      (body: Record<string, unknown>) => ({ ...body, deadline: "99999999999" }),
    ],
    ["an unknown key", (body: Record<string, unknown>) => ({ ...body, turnstileToken: "x" })],
  ])("rejects %s with a plain error and counts nothing", async (_name, tamper) => {
    const claim = await signedClaim(harness);

    const { response, body } = await claimRequest(tamper(claim.body));

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "error" });
    // The nonce was not consumed.
    expect(await harness.store.consumeNonce(nonceFromBytes32(claim.nonce) as string)).toBe(true);
  });

  it("refuses a holder who already claimed, without taking the lock or a daily unit", async () => {
    harness.setBalance(1n);
    const claim = await signedClaim(harness);

    const { response, body } = await claimRequest(claim.body);

    expect(response.status).toBe(409);
    expect(body).toEqual({ error: "already_claimed" });
    expect(harness.minted).toHaveLength(0);
    expect(await harness.store.acquirePending(claim.account.address, CHAIN_ID, 60)).not.toBeNull();
    expect((await harness.store.consumeMintQuota(CHAIN_ID, 100)).remaining).toBe(99);
  });

  it("limits claim requests per IP with 429 and retryAfter, whatever the wallet", async () => {
    const limit = CLAIM_ABUSE_LIMITS.perIpPerHour;
    for (let index = 0; index < limit; index += 1) {
      expect((await claimRequest((await signedClaim(harness)).body)).response.status).toBe(200);
    }
    const next = await signedClaim(harness);

    const { response, body } = await claimRequest(next.body);

    expect(response.status).toBe(429);
    expect(body.error).toBe("rate_limited");
    expect(body.retryAfter).toBe(1800);
    expect(response.headers.get("retry-after")).toBe("1800");
    expect(harness.minted).toHaveLength(limit);
    // The refused request kept its nonce: nothing was spent but the quota.
    expect(await harness.store.consumeNonce(nonceFromBytes32(next.nonce) as string)).toBe(true);
  });

  it("opens the IP window again an hour later", async () => {
    for (let index = 0; index < CLAIM_ABUSE_LIMITS.perIpPerHour; index += 1) {
      await claimRequest((await signedClaim(harness)).body);
    }
    harness.advance(1801);

    expect((await claimRequest((await signedClaim(harness)).body)).response.status).toBe(200);
  });

  it("allows one pending claim per wallet and chain", async () => {
    let release: () => void = () => {};
    harness.setMint(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ txHash: TX_HASH });
        }),
    );
    const account = testAccount();
    const first = await signedClaim(harness, { account });
    const second = await signedClaim(harness, { account });
    const inFlight = claimRequest(first.body);
    await vi.waitFor(() => expect(release).not.toBeUndefined());
    await new Promise((resolve) => setTimeout(resolve, 0));

    const { response, body } = await claimRequest(second.body);

    expect(response.status).toBe(429);
    expect(body).toEqual({ error: "rate_limited", retryAfter: PENDING_RETRY_SECONDS });
    release();
    expect((await inFlight).response.status).toBe(200);
  });

  it("keeps the wallet locked after a successful mint until the lock expires", async () => {
    const account = testAccount();
    expect(
      (await claimRequest((await signedClaim(harness, { account })).body)).response.status,
    ).toBe(200);

    const { body } = await claimRequest((await signedClaim(harness, { account })).body);

    expect(body.error).toBe("rate_limited");
    harness.advance(301);
    expect(
      (await claimRequest((await signedClaim(harness, { account })).body)).response.status,
    ).toBe(200);
  });

  it("refuses with daily_limit (429) once the chain's day is spent, and frees the lock", async () => {
    for (let index = 0; index < CLAIM_ABUSE_LIMITS.perChainPerDay; index += 1) {
      await harness.store.consumeMintQuota(CHAIN_ID, CLAIM_ABUSE_LIMITS.perChainPerDay);
    }
    const claim = await signedClaim(harness);

    const { response, body } = await claimRequest(claim.body);

    expect(response.status).toBe(429);
    expect(body).toEqual({ error: "daily_limit" });
    expect(harness.minted).toHaveLength(0);
    expect(await harness.store.acquirePending(claim.account.address, CHAIN_ID, 60)).not.toBeNull();
  });

  it("counts the daily cap per chain", async () => {
    for (let index = 0; index < CLAIM_ABUSE_LIMITS.perChainPerDay; index += 1) {
      await harness.store.consumeMintQuota(CHAIN_ID, CLAIM_ABUSE_LIMITS.perChainPerDay);
    }
    const claim = await signedClaim(harness, {
      domain: { chainId: OTHER_CHAIN_ID, contract: OTHER_CONTRACT },
    });

    expect((await claimRequest({ ...claim.body, chainId: OTHER_CHAIN_ID })).response.status).toBe(
      200,
    );
  });

  it("gives the unit and the lock back when the relayer fails, and says nothing of why", async () => {
    harness.setMint(async () => {
      throw new Error("insufficient funds for https://rpc.test/key-s3cret");
    });
    const account = testAccount();

    const { response, body } = await claimRequest((await signedClaim(harness, { account })).body);

    expect(response.status).toBe(500);
    expect(body).toEqual({ error: "error" });
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("s3cret");
    expect(await harness.store.acquirePending(account.address, CHAIN_ID, 60)).not.toBeNull();
    expect((await harness.store.consumeMintQuota(CHAIN_ID, 100)).remaining).toBe(99);
  });

  it.each([
    ["error", 502, "error"],
    ["already_claimed", 409, "already_claimed"],
    ["daily_limit", 429, "daily_limit"],
  ] as const)("maps a relayer's %s refusal to the same API error", async (code, status, error) => {
    harness.setMint(async () => {
      throw new ClaimMintError(code);
    });
    const account = testAccount();

    const { response, body } = await claimRequest((await signedClaim(harness, { account })).body);

    expect(response.status).toBe(status);
    expect(body).toEqual({ error });
    expect(await harness.store.acquirePending(account.address, CHAIN_ID, 60)).not.toBeNull();
    expect((await harness.store.consumeMintQuota(CHAIN_ID, 100)).remaining).toBe(99);
  });

  it("still answers when giving back after a failed mint itself fails", async () => {
    harness.setMint(async () => {
      throw new ClaimMintError("error");
    });
    harness.deps.store.releaseMintQuota = async () => {
      throw new Error("redis is down");
    };
    harness.deps.store.releasePending = async () => {
      throw new Error("redis is down");
    };

    const { response, body } = await claimRequest((await signedClaim(harness)).body);

    expect(response.status).toBe(502);
    expect(body).toEqual({ error: "error" });
  });

  it("frees the lock when the daily count itself cannot be read", async () => {
    const account = testAccount();
    harness.deps.store.consumeMintQuota = async () => {
      throw new Error("redis is down");
    };

    const { response, body } = await claimRequest((await signedClaim(harness, { account })).body);

    expect(response.status).toBe(500);
    expect(body).toEqual({ error: "error" });
    expect(await harness.store.acquirePending(account.address, CHAIN_ID, 60)).not.toBeNull();
  });

  it("answers 502 without detail when the signature check cannot reach the chain", async () => {
    harness.deps.chainClient = () => ({
      verifyClaim: async () => {
        throw new Error("fetch failed: https://rpc.example/v2/api-key-s3cret");
      },
      balanceOf: async () => 0n,
    });

    const { response, body } = await claimRequest((await signedClaim(harness)).body);

    expect(response.status).toBe(502);
    expect(body).toEqual({ error: "error" });
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("s3cret");
    expect(harness.minted).toHaveLength(0);
  });

  it("answers 502 when the balance read fails", async () => {
    harness.deps.chainClient = () => ({
      verifyClaim: async () => true,
      balanceOf: async () => {
        throw new Error("rpc timeout");
      },
    });

    const { response } = await claimRequest((await signedClaim(harness)).body);

    expect(response.status).toBe(502);
    expect(harness.minted).toHaveLength(0);
  });

  it("trusts a chain client that vouches for a smart-contract wallet's signature", async () => {
    // ERC-1271 / ERC-6492: no private key signs for the wallet; the chain says yes.
    const contractWallet = testAccount().address;
    const calls: unknown[] = [];
    harness.deps.chainClient = () => ({
      verifyClaim: async (parameters) => {
        calls.push(parameters);
        return true;
      },
      balanceOf: async () => 0n,
    });
    const claim = await signedClaim(harness, { wallet: contractWallet });

    const { response } = await claimRequest({ ...claim.body, address: contractWallet });

    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it("returns no internal detail when something unexpected throws", async () => {
    harness.deps.store.consumeQuota = async () => {
      throw new Error("redis://default:hunter2@db.internal:6379 refused");
    };

    const { response, body } = await claimRequest((await signedClaim(harness)).body);

    expect(response.status).toBe(500);
    expect(body).toEqual({ error: "error" });
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("hunter2");
  });

  it("does not let concurrent requests with one nonce both mint", async () => {
    const claim = await signedClaim(harness);

    const results = await Promise.all([claimRequest(claim.body), claimRequest(claim.body)]);

    expect(results.map((result) => result.response.status).sort()).toEqual([200, 400]);
    expect(harness.minted).toHaveLength(1);
  });
});
