import type { Address, Hex } from "viem";
import type { ClaimErrorBody, ClaimErrorCode } from "./errors";
import { type ClaimTypedData, claimTypedData } from "./typed-data";

/**
 * The browser side of the claim: what the card does between "Claim for free"
 * and the token. It talks to the claim API through `ClaimApi` and to the wallet
 * through `ClaimWallet`, both passed in, so every transition is a plain unit
 * test and the card never names a chain, a URL or an address.
 */

/** Where one claim attempt stands. `idle` is "nothing in flight". */
export type ClaimPhase =
  | { kind: "idle" }
  | { kind: "verifying" }
  | { kind: "signing"; nonce: Hex }
  | { kind: "minting"; txHash?: Hex }
  | { kind: "claimed"; txHash: Hex; tokenId: string }
  | { kind: "rejected" }
  | { kind: "already" }
  /** `until` is a clock reading in milliseconds, as `now()` reports. */
  | { kind: "rate"; until: number }
  | { kind: "daily" }
  | { kind: "error" };

/** A claim API answer that was not a success. */
export class ClaimApiError extends Error {
  readonly code: ClaimErrorCode | "network";
  readonly retryAfter: number | undefined;

  constructor(code: ClaimErrorCode | "network", retryAfter?: number) {
    super(code);
    this.name = "ClaimApiError";
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export type MintStatus =
  | { status: "pending" }
  | { status: "failed" }
  | { status: "confirmed"; txHash: Hex; tokenId: string };

export type ClaimApi = {
  nonce: (body: {
    address: Address;
    chainId: number;
    turnstileToken: string;
  }) => Promise<{ nonce: Hex; deadline: number }>;
  claim: (body: {
    address: Address;
    chainId: number;
    nonce: Hex;
    deadline: number;
    signature: Hex;
  }) => Promise<{ txHash: Hex }>;
  status: (query: { chainId: number; txHash: Hex }) => Promise<MintStatus>;
};

export type ClaimWallet = {
  signTypedData: (typedData: ClaimTypedData) => Promise<Hex>;
};

export type ClaimDeps = {
  api: ClaimApi;
  wallet: ClaimWallet;
  /** A fresh single-use Cloudflare Turnstile token. */
  turnstileToken: () => Promise<string>;
  /** Milliseconds since the epoch. */
  now: () => number;
  /** Resolves after `ms`; the poll loop's only wait. */
  sleep: (ms: number) => Promise<void>;
};

export type ClaimInput = {
  address: Address;
  chainId: number;
  /** The registry's deployed contract, or `null` for a chain with none. */
  contract: Address | null;
};

/** How often the status endpoint is asked while a mint settles. */
export const POLL_INTERVAL_MS = 2_000;
/**
 * After this long without a final answer the card shows `error`. It must outlast
 * the relayer's own patience (handlers.ts: a stuck mint is replaced after 90 s,
 * twice, and an unknown hash counts as pending for 120 s), or a slow mint that
 * succeeds confirms after the card gave up; a test pins it to those constants.
 */
export const POLL_GIVE_UP_MS = 420_000;
/** The longest the bot check may take, interactive challenge included. */
export const TURNSTILE_TIMEOUT_MS = 60_000;
/** The longest the nonce and status requests may take. */
export const REQUEST_TIMEOUT_MS = 15_000;
/**
 * The longest the claim request may take: above the claim route's `maxDuration`
 * (90 s), because aborting the fetch does not stop the server, which sends the
 * mint all the same. A test pins it to the route.
 */
export const CLAIM_REQUEST_TIMEOUT_MS = 95_000;
/** Seconds shown when the API says `rate_limited` without a `retryAfter`. */
export const DEFAULT_RETRY_SECONDS = 30;

/**
 * True when the wallet refused the request. Wallets report it as EIP-1193 code
 * 4001 or viem's `UserRejectedRequestError`, often wrapped in other errors, so
 * the whole cause chain is read.
 */
export function isUserRejection(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth += 1) {
    const candidate = current as { name?: unknown; code?: unknown; cause?: unknown };
    if (candidate.code === 4001 || candidate.name === "UserRejectedRequestError") {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}

/** The phase an API failure ends in. */
export function phaseForFailure(error: unknown, nowMs: number): ClaimPhase {
  if (!(error instanceof ClaimApiError)) {
    return { kind: "error" };
  }
  switch (error.code) {
    case "already_claimed":
      return { kind: "already" };
    case "rate_limited":
      return { kind: "rate", until: nowMs + (error.retryAfter ?? DEFAULT_RETRY_SECONDS) * 1000 };
    case "daily_limit":
      return { kind: "daily" };
    default:
      return { kind: "error" };
  }
}

type ClaimRun = {
  /** Called with each new phase while this run is still the current one. */
  setPhase: (phase: ClaimPhase) => void;
  /** False once the visitor cancelled, switched chain or disconnected. */
  isCurrent: () => boolean;
};

/**
 * Runs one claim to its end: bot check, nonce, signature, claim, then polling
 * until the mint is confirmed. Every outcome is reported through `setPhase`;
 * nothing is thrown. A run that is no longer current stops reporting.
 */
export async function runClaim(deps: ClaimDeps, input: ClaimInput, run: ClaimRun): Promise<void> {
  const report = (phase: ClaimPhase) => {
    if (run.isCurrent()) {
      run.setPhase(phase);
    }
  };

  if (input.contract === null) {
    report({ kind: "error" });
    return;
  }

  try {
    report({ kind: "verifying" });
    const turnstileToken = await withTimeout(deps.turnstileToken(), TURNSTILE_TIMEOUT_MS);
    if (!run.isCurrent()) return;

    const { nonce, deadline } = await deps.api.nonce({
      address: input.address,
      chainId: input.chainId,
      turnstileToken,
    });
    if (!run.isCurrent()) return;

    report({ kind: "signing", nonce });
    let signature: Hex;
    try {
      signature = await deps.wallet.signTypedData(
        claimTypedData({
          chainId: input.chainId,
          contract: input.contract,
          wallet: input.address,
          nonce,
          deadline,
        }),
      );
    } catch (error) {
      report(isUserRejection(error) ? { kind: "rejected" } : { kind: "error" });
      return;
    }
    if (!run.isCurrent()) return;

    report({ kind: "minting" });
    const { txHash } = await deps.api.claim({
      address: input.address,
      chainId: input.chainId,
      nonce,
      deadline,
      signature,
    });
    report({ kind: "minting", txHash });

    await poll(deps, input.chainId, txHash, run, report);
  } catch (error) {
    report(phaseForFailure(error, deps.now()));
  }
}

/** Rejects with `error` when `work` takes longer than `ms`; the timer never outlives it. */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ClaimApiError("error")), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function poll(
  deps: ClaimDeps,
  chainId: number,
  txHash: Hex,
  run: ClaimRun,
  report: (phase: ClaimPhase) => void,
): Promise<void> {
  const startedAt = deps.now();

  while (run.isCurrent()) {
    await deps.sleep(POLL_INTERVAL_MS);
    if (!run.isCurrent()) return;

    if (deps.now() - startedAt > POLL_GIVE_UP_MS) {
      report({ kind: "error" });
      return;
    }

    let result: MintStatus;
    try {
      result = await deps.api.status({ chainId, txHash });
    } catch {
      // A failed poll says nothing about the mint: ask again until the deadline.
      continue;
    }

    if (result.status === "confirmed") {
      report({ kind: "claimed", txHash: result.txHash, tokenId: result.tokenId });
      return;
    }
    if (result.status === "failed") {
      report({ kind: "error" });
      return;
    }
  }
}

const JSON_HEADERS = { "content-type": "application/json" } as const;

async function readError(response: Response): Promise<ClaimApiError> {
  let body: Partial<ClaimErrorBody> = {};
  try {
    body = (await response.json()) as Partial<ClaimErrorBody>;
  } catch {
    // Not JSON (a gateway page): an error all the same.
  }
  const retryAfter =
    typeof body.retryAfter === "number" && body.retryAfter > 0 ? body.retryAfter : undefined;
  return new ClaimApiError(typeof body.error === "string" ? body.error : "error", retryAfter);
}

async function send(
  fetcher: typeof fetch,
  timeoutMs: number,
  input: string,
  init?: RequestInit,
): Promise<unknown> {
  let response: Response;
  try {
    // A request that hangs (a stalled mobile connection) ends as a network failure.
    response = await fetcher(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ClaimApiError("network");
  }
  if (!response.ok) {
    throw await readError(response);
  }
  try {
    return await response.json();
  } catch {
    throw new ClaimApiError("error");
  }
}

function post(
  fetcher: typeof fetch,
  timeoutMs: number,
  path: string,
  body: unknown,
): Promise<unknown> {
  return send(fetcher, timeoutMs, path, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
}

/** A string field of an untrusted JSON answer, or an `error` failure. */
function field(value: unknown, name: string): string {
  const found = (value as Record<string, unknown> | null)?.[name];
  if (typeof found !== "string") {
    throw new ClaimApiError("error");
  }
  return found;
}

/** The claim API over `fetch`. The answers are checked, not trusted. */
export function createClaimApi(
  fetcher: typeof fetch = fetch,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
  claimTimeoutMs: number = CLAIM_REQUEST_TIMEOUT_MS,
): ClaimApi {
  return {
    async nonce(body) {
      const answer = await post(fetcher, timeoutMs, "/api/pov/nonce", body);
      const deadline = (answer as { deadline?: unknown } | null)?.deadline;
      if (typeof deadline !== "number") {
        throw new ClaimApiError("error");
      }
      return { nonce: field(answer, "nonce") as Hex, deadline };
    },
    async claim(body) {
      const answer = await post(fetcher, claimTimeoutMs, "/api/pov/claim", body);
      return { txHash: field(answer, "txHash") as Hex };
    },
    async status({ chainId, txHash }) {
      const query = new URLSearchParams({ chainId: String(chainId), txHash });
      const answer = await send(fetcher, timeoutMs, `/api/pov/status?${query.toString()}`);
      const status = field(answer, "status");
      if (status === "confirmed") {
        return {
          status,
          txHash: field(answer, "txHash") as Hex,
          tokenId: field(answer, "tokenId"),
        };
      }
      if (status === "pending" || status === "failed") {
        return { status };
      }
      throw new ClaimApiError("error");
    },
  };
}
