import type { ServerPovChain } from "@/lib/chains/registry";
import {
  type AbuseStore,
  CLAIM_ABUSE_LIMITS,
  claimIpKey,
  clientIpFrom,
  IP_WINDOW_SECONDS,
  MINT_RECORD_TTL_SECONDS,
  type MintQuota,
  type MintRecord,
  NONCE_TTL_SECONDS,
  nonceIpKey,
  PENDING_RETRY_SECONDS,
  PENDING_TTL_SECONDS,
  type PendingClaim,
  type QuotaDecision,
  statusIpKey,
} from "@/lib/store";
import type { PovChainClient } from "./chain-client";
import { CLAIM_ERROR_STATUS, type ClaimErrorBody, type ClaimErrorCode } from "./errors";
import { ClaimMintError, type ClaimMinter, type MintTracker } from "./minter";
import { claimBodySchema, nonceBodySchema, statusQuerySchema } from "./schemas";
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
  /** Reads the mints the relayer sent back from the chain, for the status endpoint. */
  tracker: MintTracker;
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
 * happen. A mint that was sent keeps both while it settles, and records them
 * under its hash: the status endpoint frees the pending lock when the
 * transaction reaches a final state, and gives the unit back if it reverted
 * (the lock's own TTL covers a record that was never written).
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
    await rememberMint(deps, { chainId, txHash, pending, quota });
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

/**
 * Keeps what the status endpoint needs to settle the mint. The transaction is
 * already sent, so a store failure here must not turn the visitor's claim into
 * an error: the lock falls back to its TTL and the unit stays counted.
 */
async function rememberMint(
  deps: PovDeps,
  sent: { chainId: number; txHash: `0x${string}`; pending: PendingClaim; quota: MintQuota },
): Promise<void> {
  const txHash = sent.txHash.toLowerCase();
  try {
    await deps.store.saveMintRecord(
      sent.chainId,
      txHash,
      {
        pending: sent.pending,
        // The handle only: the take's decision (remaining, reset) is not part of it.
        quota: { chainId: sent.quota.chainId, day: sent.quota.day, token: sent.quota.token },
        hashes: [txHash],
        sentAt: deps.now(),
      },
      MINT_RECORD_TTL_SECONDS,
    );
  } catch (error) {
    logFailure("record", error);
  }
}

/** A transaction that stays in the pool this long, unmined, is replaced at a higher fee. */
export const STUCK_AFTER_MS = 90_000;
/** Replacements tried for one mint: after these, the transaction waits for its lock to expire. */
export const MAX_REPLACEMENTS = 2;
/**
 * How long a transaction no node knows may still be on its way (a load-balanced
 * RPC can lag behind the one that took the send) before it counts as dropped.
 */
export const DROPPED_AFTER_MS = 120_000;

type Settled = { status: "confirmed"; tokenId: bigint } | { status: "failed" };

/**
 * `GET /api/pov/status?chainId&txHash`: where a mint the relayer sent stands.
 *
 * `confirmed` carries the token id from the `Transfer` log, `failed` covers a
 * revert and a transaction the chain dropped, `pending` is everything else.
 * The first read of a final state settles the mint: the wallet's pending lock
 * is freed, and a mint that did not happen gives back its unit of the day's
 * allowance. Only hashes of transactions the relayer sent to the contract are
 * described; any other hash is a 404, so the endpoint cannot be used to read
 * arbitrary transactions.
 */
export async function handleStatus(
  request: Request,
  resolveDeps: () => PovDeps,
): Promise<Response> {
  try {
    const deps = resolveDeps();
    const url = new URL(request.url);
    const parsed = statusQuerySchema.safeParse({
      chainId: url.searchParams.get("chainId"),
      txHash: url.searchParams.get("txHash"),
    });
    if (!parsed.success) {
      return badRequest();
    }
    const { chainId, txHash } = parsed.data;

    if (supportedChain(deps, chainId) === null) {
      return failure("unsupported_chain");
    }

    const nowMs = deps.now();
    const limit = await deps.store.consumeQuota(
      statusIpKey(clientIpFrom(request.headers)),
      CLAIM_ABUSE_LIMITS.statusPerIpPerHour,
      IP_WINDOW_SECONDS,
    );
    if (!limit.allowed) {
      return failure("rate_limited", undefined, retryAfterSeconds(limit, nowMs));
    }

    const record = await deps.store.loadMintRecord(chainId, txHash);
    const hashes = (record?.hashes ?? [txHash]) as `0x${string}`[];
    let states: Awaited<ReturnType<MintTracker["inspect"]>>[];
    try {
      states = await Promise.all(hashes.map((hash) => deps.tracker.inspect(chainId, hash)));
    } catch (error) {
      logFailure("status", error);
      return upstreamFailure();
    }

    // The record is keyed by the hash the claim returned, so every answer keeps
    // that hash: a client that polls with what it was given always finds its
    // record. Only a confirmation names the hash that was mined, which may be
    // a replacement; nothing is polled after it.
    const confirmedAt = states.findIndex((state) => state.state === "confirmed");
    const confirmed = states[confirmedAt];
    if (confirmed?.state === "confirmed") {
      await settleMint(deps, chainId, txHash, { status: "confirmed", tokenId: confirmed.tokenId });
      return respond(200, {
        status: "confirmed",
        txHash: hashes[confirmedAt] ?? txHash,
        tokenId: confirmed.tokenId.toString(),
      });
    }
    if (states.some((state) => state.state === "pending")) {
      if (record !== null) {
        await replaceIfStuck(deps, chainId, txHash, record);
      }
      return respond(200, { status: "pending", txHash });
    }
    // Only a record proves the hash is a mint this server sent: without one, a
    // hash that is not mined and not pooled — or is another account's — is not
    // this endpoint's to talk about.
    if (record === null) {
      if (states.every((state) => state.state === "reverted")) {
        return respond(200, { status: "failed", txHash });
      }
      return failure("error", 404);
    }
    const dropped = states.every((state) => state.state === "unknown");
    if (dropped && nowMs - record.sentAt < DROPPED_AFTER_MS) {
      return respond(200, { status: "pending", txHash });
    }
    await settleMint(deps, chainId, txHash, { status: "failed" });
    return respond(200, { status: "failed", txHash });
  } catch (error) {
    logFailure("status", error);
    return failure("error");
  }
}

/** Frees what a settled mint held; exactly one concurrent poll gets the record. */
async function settleMint(
  deps: PovDeps,
  chainId: number,
  txHash: string,
  outcome: Settled,
): Promise<void> {
  let record: MintRecord | null;
  try {
    record = await deps.store.takeMintRecord(chainId, txHash);
  } catch (error) {
    // The next poll tries again; the lock's TTL is the backstop.
    logFailure("settle", error);
    return;
  }
  if (record === null) {
    return;
  }
  if (outcome.status === "failed") {
    await ignoreFailure(deps.store.releaseMintQuota(record.quota));
  }
  await ignoreFailure(deps.store.releasePending(record.pending));
}

function isStuck(record: MintRecord, nowMs: number): boolean {
  return record.hashes.length <= MAX_REPLACEMENTS && nowMs - record.sentAt >= STUCK_AFTER_MS;
}

/**
 * Sends a stuck transaction again at a higher fee, once its time is up. One
 * poll does it: the others find the lock taken and carry on.
 */
async function replaceIfStuck(
  deps: PovDeps,
  chainId: number,
  txHash: string,
  record: MintRecord,
): Promise<void> {
  if (!isStuck(record, deps.now())) {
    return;
  }
  let lock: Awaited<ReturnType<AbuseStore["acquireLock"]>> = null;
  try {
    lock = await deps.store.acquireLock(`replace:${chainId}:${txHash.slice(2)}`, 30);
    if (lock === null) {
      return;
    }
    // The record read before the lock may be stale: a poll that held the lock
    // just before has replaced the transaction, or a settling poll took the
    // record. Decide again on what the store holds now, and save only that.
    const fresh = await deps.store.loadMintRecord(chainId, txHash);
    if (fresh === null || !isStuck(fresh, deps.now())) {
      return;
    }
    const latest = fresh.hashes[fresh.hashes.length - 1] as `0x${string}`;
    const replacement = (await deps.tracker.speedUp(chainId, latest)).toLowerCase();
    await deps.store.saveMintRecord(
      chainId,
      txHash,
      { ...fresh, hashes: [...fresh.hashes, replacement], sentAt: deps.now() },
      MINT_RECORD_TTL_SECONDS,
    );
  } catch (error) {
    // The original transaction may still be mined: the visitor keeps waiting.
    logFailure("replace", error);
  } finally {
    if (lock !== null) {
      await ignoreFailure(deps.store.releaseLock(lock));
    }
  }
}
