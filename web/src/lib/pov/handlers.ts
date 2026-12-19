import type { ServerPovChain } from "@/lib/chains/registry";
import {
  type AbuseStore,
  CLAIM_ABUSE_LIMITS,
  claimIpKey,
  clientIpFrom,
  IP_WINDOW_SECONDS,
  NONCE_TTL_SECONDS,
  nonceIpKey,
  PENDING_RETRY_SECONDS,
  PENDING_TTL_SECONDS,
  type PendingClaim,
  type QuotaDecision,
} from "@/lib/store";
import type { PovChainClient } from "./chain-client";
import { CLAIM_ERROR_STATUS, type ClaimErrorBody, type ClaimErrorCode } from "./errors";
import { ClaimMintError, type ClaimMinter } from "./minter";
import { claimBodySchema, nonceBodySchema } from "./schemas";
import type { TurnstileVerifier } from "./turnstile";
import { claimTypedData, nonceFromBytes32, nonceToBytes32 } from "./typed-data";

/**
 * The logic of `POST /api/pov/nonce` and `POST /api/pov/claim`. Both routes
 * are thin wrappers: everything that decides is here, with its collaborators
 * passed in, so each rejection path is a plain unit test.
 *
 * Every check runs on the server, in an order chosen for cost and for who may
 * trigger it:
 *   - cheap, stateless checks first (body, chain, deadline), so garbage costs
 *     nothing and counts against nobody's allowance;
 *   - the per-IP limit before anything that spends a store write, an RPC call
 *     or a Turnstile call;
 *   - the nonce is consumed before the signature is checked, so one Turnstile
 *     solve buys one signature check, not unlimited ones;
 *   - the wallet's pending lock and the daily allowance only after the
 *     signature proves the visitor controls the wallet, so nobody can lock
 *     another wallet or drain the day's mints on its behalf.
 */

export type PovDeps = {
  /** The registry, with server RPC overrides. */
  chains: () => readonly ServerPovChain[];
  store: AbuseStore;
  chainClient: (chain: ServerPovChain) => PovChainClient;
  turnstile: TurnstileVerifier;
  minter: ClaimMinter;
  /** Milliseconds since the epoch. */
  now: () => number;
};

/** The largest request body read; real bodies are a few hundred bytes. */
const MAX_BODY_BYTES = 32 * 1024;

const JSON_HEADERS = { "cache-control": "no-store" } as const;

function respond(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...JSON_HEADERS, ...headers } });
}

function failure(code: ClaimErrorCode, status?: number, retryAfter?: number): Response {
  const body: ClaimErrorBody =
    retryAfter === undefined ? { error: code } : { error: code, retryAfter };
  return respond(
    status ?? CLAIM_ERROR_STATUS[code],
    body,
    retryAfter === undefined ? {} : { "retry-after": String(retryAfter) },
  );
}

/** A request that is not even a well-formed claim or nonce request. */
function badRequest(): Response {
  return failure("error", 400);
}

/** A dependency (RPC, Turnstile, the relayer) failed: the visitor can try again. */
function upstreamFailure(): Response {
  return failure("error", 502);
}

/** Reads and parses a JSON body, or `undefined` when it is too large or not JSON. */
async function readJsonBody(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES || request.body === null) {
    return undefined;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }

  const text = new TextDecoder().decode(Buffer.concat(chunks));
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The chain, only if the registry has it *and* a contract deployed on it. */
function supportedChain(
  deps: PovDeps,
  chainId: number,
): (ServerPovChain & { contract: `0x${string}` }) | null {
  const chain = deps.chains().find((candidate) => candidate.id === chainId);
  if (chain === undefined || chain.contractAddress === null) {
    return null;
  }
  return { ...chain, contract: chain.contractAddress };
}

function retryAfterSeconds(decision: QuotaDecision, nowMs: number): number {
  return Math.max(1, decision.resetAt - Math.floor(nowMs / 1000));
}

/**
 * What a log line may say about a failure: its class, never its message. Error
 * messages from RPC and HTTP clients carry endpoint URLs, and an endpoint URL
 * can carry a provider key.
 */
function logFailure(route: string, error: unknown): void {
  const name = error instanceof Error ? error.name : "UnknownError";
  console.error(`[pov] ${route} failed: ${name}`);
}

async function ignoreFailure(task: Promise<void>): Promise<void> {
  try {
    await task;
  } catch (error) {
    logFailure("cleanup", error);
  }
}

/**
 * `POST /api/pov/nonce`: a single-use nonce, after the bot check.
 *
 * The nonce is deliberately not bound to the `address` in the body: it is an
 * anti-replay token, and what ties a claim to a wallet and a chain is the
 * EIP-712 signature checked by `handleClaim` (wallet, nonce, deadline, chain
 * id and contract are all signed). `address` is only checked here so a
 * malformed request is refused before it spends an allowance or a Turnstile
 * solve.
 */
export async function handleNonce(request: Request, resolveDeps: () => PovDeps): Promise<Response> {
  try {
    const deps = resolveDeps();
    const parsed = nonceBodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return badRequest();
    }
    const { chainId, turnstileToken } = parsed.data;

    if (supportedChain(deps, chainId) === null) {
      return failure("unsupported_chain");
    }

    const ip = clientIpFrom(request.headers);
    const limit = await deps.store.consumeQuota(
      nonceIpKey(ip),
      CLAIM_ABUSE_LIMITS.noncePerIpPerHour,
      IP_WINDOW_SECONDS,
    );
    if (!limit.allowed) {
      return failure("rate_limited", undefined, retryAfterSeconds(limit, deps.now()));
    }

    let human: boolean;
    try {
      human = await deps.turnstile(turnstileToken, ip);
    } catch (error) {
      logFailure("nonce", error);
      return upstreamFailure();
    }
    if (!human) {
      return failure("bot_check_failed");
    }

    // `expiresAt` is the store's own deadline for the nonce: the deadline the
    // visitor signs can never outlive it.
    const issued = await deps.store.issueNonce(NONCE_TTL_SECONDS);
    return respond(200, { nonce: nonceToBytes32(issued.nonce), deadline: issued.expiresAt });
  } catch (error) {
    logFailure("nonce", error);
    return failure("error");
  }
}

/** `POST /api/pov/claim`: verify the signed claim, then hand the mint to the relayer. */
export async function handleClaim(request: Request, resolveDeps: () => PovDeps): Promise<Response> {
  try {
    const deps = resolveDeps();
    const parsed = claimBodySchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return badRequest();
    }
    const { address: wallet, chainId, nonce, deadline, signature } = parsed.data;

    const chain = supportedChain(deps, chainId);
    if (chain === null) {
      return failure("unsupported_chain");
    }

    const nowMs = deps.now();
    if (deadline <= Math.floor(nowMs / 1000)) {
      return failure("expired");
    }

    const ipLimit = await deps.store.consumeQuota(
      claimIpKey(clientIpFrom(request.headers)),
      CLAIM_ABUSE_LIMITS.perIpPerHour,
      IP_WINDOW_SECONDS,
    );
    if (!ipLimit.allowed) {
      return failure("rate_limited", undefined, retryAfterSeconds(ipLimit, nowMs));
    }

    // A nonce that is unknown, already used or past its lifetime all end the
    // same way: the visitor asks for a fresh nonce and signs again.
    const token = nonceFromBytes32(nonce);
    if (token === null || !(await deps.store.consumeNonce(token))) {
      return failure("expired");
    }

    const client = deps.chainClient(chain);
    let signatureValid: boolean;
    let balance: bigint;
    try {
      signatureValid = await client.verifyClaim({
        wallet,
        signature,
        typedData: claimTypedData({
          chainId: chain.id,
          contract: chain.contract,
          wallet,
          nonce,
          deadline,
        }),
      });
      if (!signatureValid) {
        return failure("invalid_signature");
      }
      balance = await client.balanceOf(chain.contract, wallet);
    } catch (error) {
      logFailure("claim", error);
      return upstreamFailure();
    }
    if (balance > 0n) {
      return failure("already_claimed");
    }

    const pending = await deps.store.acquirePending(wallet, chain.id, PENDING_TTL_SECONDS);
    if (pending === null) {
      return failure("rate_limited", undefined, PENDING_RETRY_SECONDS);
    }

    return await mintClaim(deps, { chainId: chain.id, wallet, pending });
  } catch (error) {
    logFailure("claim", error);
    return failure("error");
  }
}

/**
 * Takes the day's unit, mints, and undoes both takes when the mint does not
 * happen. A successful mint keeps the pending lock until its TTL: the claim is
 * still settling on chain, and the balance check answers `already_claimed` as
 * soon as it lands.
 */
async function mintClaim(
  deps: PovDeps,
  claim: { chainId: number; wallet: `0x${string}`; pending: PendingClaim },
): Promise<Response> {
  const { chainId, wallet, pending } = claim;

  let quota: Awaited<ReturnType<AbuseStore["consumeMintQuota"]>>;
  try {
    quota = await deps.store.consumeMintQuota(chainId, CLAIM_ABUSE_LIMITS.perChainPerDay);
  } catch (error) {
    await ignoreFailure(deps.store.releasePending(pending));
    throw error;
  }
  if (!quota.allowed) {
    await ignoreFailure(deps.store.releasePending(pending));
    return failure("daily_limit");
  }

  try {
    const { txHash } = await deps.minter.mint({ chainId, wallet });
    return respond(200, { txHash });
  } catch (error) {
    await ignoreFailure(deps.store.releaseMintQuota(quota));
    await ignoreFailure(deps.store.releasePending(pending));
    if (error instanceof ClaimMintError) {
      logFailure("mint", error);
      return error.code === "error" ? upstreamFailure() : failure(error.code);
    }
    throw error;
  }
}
