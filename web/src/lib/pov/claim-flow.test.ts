import { describe, expect, it, vi } from "vitest";
import {
  CLAIM_REQUEST_TIMEOUT_MS,
  type ClaimApi,
  ClaimApiError,
  type ClaimDeps,
  type ClaimInput,
  type ClaimPhase,
  createClaimApi,
  DEFAULT_RETRY_SECONDS,
  isUserRejection,
  POLL_GIVE_UP_MS,
  POLL_INTERVAL_MS,
  phaseForFailure,
  runClaim,
  TURNSTILE_TIMEOUT_MS,
} from "./claim-flow";
import { DROPPED_AFTER_MS, MAX_REPLACEMENTS, STUCK_AFTER_MS } from "./handlers";

const ADDRESS = "0x00000000000000000000000000000000000a11ce" as const;
const CONTRACT = "0x00000000000000000000000000000000000b0b00" as const;
const NONCE = `0x${"0".repeat(32)}${"1f".repeat(16)}` as const;
const TX = `0x${"ab".repeat(32)}` as const;
const SIGNATURE = `0x${"11".repeat(65)}` as const;
const INPUT: ClaimInput = { address: ADDRESS, chainId: 31001, contract: CONTRACT };

function makeDeps(overrides: Partial<ClaimApi> = {}, clock = { now: 1_000_000 }) {
  const api: ClaimApi = {
    nonce: vi.fn(async () => ({ nonce: NONCE, deadline: 4_000_000_000 })),
    claim: vi.fn(async () => ({ txHash: TX })),
    status: vi.fn(async () => ({ status: "confirmed" as const, txHash: TX, tokenId: "7" })),
    ...overrides,
  };
  const deps: ClaimDeps = {
    api,
    wallet: { signTypedData: vi.fn(async () => SIGNATURE) },
    turnstileToken: vi.fn(async () => "token"),
    now: () => clock.now,
    sleep: vi.fn(async (ms: number) => {
      clock.now += ms;
    }),
  };
  return { api, deps, clock };
}

async function phasesOf(deps: ClaimDeps, input = INPUT, isCurrent = () => true) {
  const phases: ClaimPhase[] = [];
  await runClaim(deps, input, { setPhase: (phase) => phases.push(phase), isCurrent });
  return phases;
}

describe("runClaim", () => {
  it("walks verifying, signing, minting and claimed, sending what the API checks", async () => {
    const { api, deps } = makeDeps();

    expect((await phasesOf(deps)).map((phase) => phase.kind)).toEqual([
      "verifying",
      "signing",
      "minting",
      "minting",
      "claimed",
    ]);
    expect(api.nonce).toHaveBeenCalledWith({
      address: ADDRESS,
      chainId: 31001,
      turnstileToken: "token",
    });
    expect(api.claim).toHaveBeenCalledWith({
      address: ADDRESS,
      chainId: 31001,
      nonce: NONCE,
      deadline: 4_000_000_000,
      signature: SIGNATURE,
    });
    // The wallet signs the EIP-712 claim of this chain's contract.
    expect(deps.wallet.signTypedData).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: expect.objectContaining({ chainId: 31001, verifyingContract: CONTRACT }),
        message: { wallet: ADDRESS, nonce: NONCE, deadline: 4_000_000_000n },
      }),
    );
  });

  it("reports the transaction hash while the mint settles, then the token", async () => {
    const { deps } = makeDeps({
      status: vi
        .fn<ClaimApi["status"]>()
        .mockResolvedValueOnce({ status: "pending" })
        .mockResolvedValueOnce({ status: "confirmed", txHash: TX, tokenId: "128" }),
    });

    const phases = await phasesOf(deps);

    expect(phases).toContainEqual({ kind: "minting", txHash: TX });
    expect(phases.at(-1)).toEqual({ kind: "claimed", txHash: TX, tokenId: "128" });
    expect(deps.sleep).toHaveBeenCalledTimes(2);
    expect(deps.sleep).toHaveBeenCalledWith(POLL_INTERVAL_MS);
  });

  it("waits longer for the claim than the claim route can run", async () => {
    const { maxDuration } = await import("@/app/api/pov/claim/route");
    expect(CLAIM_REQUEST_TIMEOUT_MS).toBeGreaterThan(maxDuration * 1000);

    // The nonce and status timeout (here 20 ms) does not apply to a slow claim.
    const slow = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return Response.json({ txHash: TX });
    });
    const answer = await createClaimApi(slow as unknown as typeof fetch, 20).claim({
      address: ADDRESS,
      chainId: 1,
      nonce: NONCE,
      deadline: 1,
      signature: SIGNATURE,
    });
    expect(answer).toEqual({ txHash: TX });
  });

  it("ends a request that hangs as a network failure", async () => {
    const hangs = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    await expect(
      createClaimApi(hangs as unknown as typeof fetch, 20).status({ chainId: 1, txHash: TX }),
    ).rejects.toMatchObject({ code: "network" });
    expect(hangs).toHaveBeenCalledOnce();
  });

  it("keeps polling through a failed status request", async () => {
    const { deps } = makeDeps({
      status: vi
        .fn<ClaimApi["status"]>()
        .mockRejectedValueOnce(new ClaimApiError("network"))
        .mockResolvedValueOnce({ status: "confirmed", txHash: TX, tokenId: "1" }),
    });

    expect((await phasesOf(deps)).at(-1)?.kind).toBe("claimed");
  });

  it("ends in error when the mint failed on chain", async () => {
    const { deps } = makeDeps({ status: vi.fn(async () => ({ status: "failed" as const })) });
    expect((await phasesOf(deps)).at(-1)).toEqual({ kind: "error" });
  });

  it("gives up with error when the mint never settles", async () => {
    const { api, deps } = makeDeps({ status: vi.fn(async () => ({ status: "pending" as const })) });

    expect((await phasesOf(deps)).at(-1)).toEqual({ kind: "error" });
    expect(vi.mocked(api.status).mock.calls.length).toBeLessThanOrEqual(
      POLL_GIVE_UP_MS / POLL_INTERVAL_MS,
    );
  });

  it("keeps polling longer than the relayer takes to replace or drop a mint", () => {
    expect(POLL_GIVE_UP_MS).toBeGreaterThan(
      STUCK_AFTER_MS * (MAX_REPLACEMENTS + 1) + DROPPED_AFTER_MS,
    );
  });

  it("shows the token of a mint that confirms after 200 seconds", async () => {
    const started = { pending: 0 };
    const { deps } = makeDeps({
      status: vi.fn(async () =>
        started.pending++ < 100
          ? { status: "pending" as const }
          : { status: "confirmed" as const, txHash: TX, tokenId: "9" },
      ),
    });

    expect((await phasesOf(deps)).at(-1)).toEqual({ kind: "claimed", txHash: TX, tokenId: "9" });
  });

  it("ends in error when the bot check never answers", async () => {
    vi.useFakeTimers();
    try {
      const { api, deps } = makeDeps();
      vi.mocked(deps.turnstileToken).mockReturnValue(new Promise<string>(() => undefined));

      const done = phasesOf(deps);
      await vi.advanceTimersByTimeAsync(TURNSTILE_TIMEOUT_MS);

      expect((await done).at(-1)).toEqual({ kind: "error" });
      expect(api.nonce).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a chain without a deployed contract before asking for anything", async () => {
    const { api, deps } = makeDeps();

    expect(await phasesOf(deps, { ...INPUT, contract: null })).toEqual([{ kind: "error" }]);
    expect(deps.turnstileToken).not.toHaveBeenCalled();
    expect(api.nonce).not.toHaveBeenCalled();
  });

  it("ends in error when the bot check fails", async () => {
    const { api, deps } = makeDeps();
    vi.mocked(deps.turnstileToken).mockRejectedValue(new Error("turnstile error"));

    expect((await phasesOf(deps)).at(-1)).toEqual({ kind: "error" });
    expect(api.nonce).not.toHaveBeenCalled();
  });

  it("shows rejected when the wallet refuses, and sends no claim", async () => {
    const { api, deps } = makeDeps();
    vi.mocked(deps.wallet.signTypedData).mockRejectedValue(
      Object.assign(new Error("User rejected"), { code: 4001 }),
    );

    expect((await phasesOf(deps)).at(-1)).toEqual({ kind: "rejected" });
    expect(api.claim).not.toHaveBeenCalled();
  });

  it("shows error when the wallet fails for another reason", async () => {
    const { deps } = makeDeps();
    vi.mocked(deps.wallet.signTypedData).mockRejectedValue(new Error("wallet crashed"));

    expect((await phasesOf(deps)).at(-1)).toEqual({ kind: "error" });
  });

  it.each([
    ["already_claimed", undefined, { kind: "already" }],
    ["daily_limit", undefined, { kind: "daily" }],
    ["rate_limited", 12, { kind: "rate", until: 1_000_000 + 12_000 }],
    ["rate_limited", undefined, { kind: "rate", until: 1_000_000 + DEFAULT_RETRY_SECONDS * 1000 }],
    ["invalid_signature", undefined, { kind: "error" }],
    ["expired", undefined, { kind: "error" }],
    ["bot_check_failed", undefined, { kind: "error" }],
    ["network", undefined, { kind: "error" }],
  ] as const)("maps a claim API %s (retry after %s) to %j", async (code, retryAfter, expected) => {
    const { deps } = makeDeps({
      claim: vi.fn(async () => {
        throw new ClaimApiError(code, retryAfter);
      }),
    });

    expect((await phasesOf(deps)).at(-1)).toEqual(expected);
  });

  it("maps a nonce API failure the same way", async () => {
    const { deps } = makeDeps({
      nonce: vi.fn(async () => {
        throw new ClaimApiError("rate_limited", 5);
      }),
    });

    expect((await phasesOf(deps)).at(-1)).toEqual({ kind: "rate", until: 1_005_000 });
  });

  it("stops reporting once the run is no longer current", async () => {
    let current = true;
    const { api, deps } = makeDeps();
    vi.mocked(deps.wallet.signTypedData).mockImplementation(async () => {
      current = false; // the visitor cancelled while the wallet was open
      return SIGNATURE;
    });

    const phases = await phasesOf(deps, INPUT, () => current);

    expect(phases.map((phase) => phase.kind)).toEqual(["verifying", "signing"]);
    expect(api.claim).not.toHaveBeenCalled();
  });

  it("stops polling once the run is no longer current", async () => {
    let current = true;
    const { api, deps } = makeDeps({ status: vi.fn(async () => ({ status: "pending" as const })) });
    vi.mocked(deps.sleep).mockImplementation(async () => {
      current = false;
    });

    await phasesOf(deps, INPUT, () => current);

    expect(api.status).not.toHaveBeenCalled();
  });

  it("stops after the bot check or the nonce when the run was replaced", async () => {
    let current = true;
    const first = makeDeps();
    vi.mocked(first.deps.turnstileToken).mockImplementation(async () => {
      current = false;
      return "token";
    });
    await phasesOf(first.deps, INPUT, () => current);
    expect(first.api.nonce).not.toHaveBeenCalled();

    current = true;
    const second = makeDeps();
    vi.mocked(second.api.nonce).mockImplementation(async () => {
      current = false;
      return { nonce: NONCE, deadline: 4_000_000_000 };
    });
    expect((await phasesOf(second.deps, INPUT, () => current)).map((phase) => phase.kind)).toEqual([
      "verifying",
    ]);
    expect(second.deps.wallet.signTypedData).not.toHaveBeenCalled();
  });
});

describe("isUserRejection", () => {
  it.each([
    [Object.assign(new Error("x"), { code: 4001 }), true],
    [Object.assign(new Error("x"), { name: "UserRejectedRequestError" }), true],
    [new Error("wrapper", { cause: Object.assign(new Error("x"), { code: 4001 }) }), true],
    [new Error("plain"), false],
    ["a string", false],
    [null, false],
  ])("reads %s as %s", (error, expected) => {
    expect(isUserRejection(error)).toBe(expected);
  });
});

describe("phaseForFailure", () => {
  it("treats anything that is not an API error as a generic error", () => {
    expect(phaseForFailure(new Error("boom"), 0)).toEqual({ kind: "error" });
  });
});

describe("createClaimApi", () => {
  const reply = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it("posts the nonce request and returns the nonce and its deadline", async () => {
    const fetcher = reply(200, { nonce: NONCE, deadline: 99 });
    const answer = await createClaimApi(fetcher).nonce({
      address: ADDRESS,
      chainId: 1,
      turnstileToken: "t",
    });

    expect(answer).toEqual({ nonce: NONCE, deadline: 99 });
    const [path, init] = (fetcher.mock.calls as unknown as [string, RequestInit][])[0] as [
      string,
      RequestInit,
    ];
    expect(path).toBe("/api/pov/nonce");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      address: ADDRESS,
      chainId: 1,
      turnstileToken: "t",
    });
  });

  it("posts the claim and returns the transaction hash", async () => {
    const fetcher = reply(200, { txHash: TX });
    const answer = await createClaimApi(fetcher).claim({
      address: ADDRESS,
      chainId: 1,
      nonce: NONCE,
      deadline: 99,
      signature: SIGNATURE,
    });

    expect(answer).toEqual({ txHash: TX });
    expect((fetcher.mock.calls as unknown as string[][])[0]?.[0]).toBe("/api/pov/claim");
  });

  it("asks the status endpoint with the chain and the hash", async () => {
    const fetcher = reply(200, { status: "confirmed", txHash: TX, tokenId: "5" });

    expect(await createClaimApi(fetcher).status({ chainId: 7, txHash: TX })).toEqual({
      status: "confirmed",
      txHash: TX,
      tokenId: "5",
    });
    expect((fetcher.mock.calls as unknown as string[][])[0]?.[0]).toBe(
      `/api/pov/status?chainId=7&txHash=${TX}`,
    );
  });

  it.each(["pending", "failed"])("reads a %s status", async (status) => {
    expect(
      await createClaimApi(reply(200, { status, txHash: TX })).status({ chainId: 1, txHash: TX }),
    ).toEqual({ status });
  });

  it("raises the API's error code and its retryAfter", async () => {
    const api = createClaimApi(reply(429, { error: "rate_limited", retryAfter: 9 }));

    await expect(
      api.claim({ address: ADDRESS, chainId: 1, nonce: NONCE, deadline: 1, signature: SIGNATURE }),
    ).rejects.toMatchObject({ code: "rate_limited", retryAfter: 9 });
  });

  it("ignores a retryAfter that is not a positive number", async () => {
    const api = createClaimApi(reply(429, { error: "rate_limited", retryAfter: -1 }));

    await expect(api.status({ chainId: 1, txHash: TX })).rejects.toMatchObject({
      code: "rate_limited",
      retryAfter: undefined,
    });
  });

  it("calls a non-JSON failure and an unknown code a generic error", async () => {
    const html = createClaimApi(vi.fn(async () => new Response("<html>", { status: 502 })));
    await expect(html.status({ chainId: 1, txHash: TX })).rejects.toMatchObject({ code: "error" });

    const unknown = createClaimApi(reply(500, { message: "nope" }));
    await expect(unknown.status({ chainId: 1, txHash: TX })).rejects.toMatchObject({
      code: "error",
    });
  });

  it("reports a request that never got an answer as a network failure", async () => {
    const api = createClaimApi(
      vi.fn(async () => {
        throw new TypeError("failed to fetch");
      }),
    );

    await expect(api.status({ chainId: 1, txHash: TX })).rejects.toMatchObject({
      code: "network",
    });
  });

  it.each([
    ["a body that is not JSON", () => new Response("ok", { status: 200 })],
    ["a nonce without a deadline", () => Response.json({ nonce: NONCE })],
    ["an unknown status", () => Response.json({ status: "weird" })],
    ["a status that is not text", () => Response.json({ status: 3 })],
  ])("refuses %s", async (_name, make) => {
    const api = createClaimApi(vi.fn(async () => make()));

    await expect(
      api.nonce({ address: ADDRESS, chainId: 1, turnstileToken: "t" }),
    ).rejects.toThrow();
    await expect(api.status({ chainId: 1, txHash: TX })).rejects.toThrow();
  });
});
