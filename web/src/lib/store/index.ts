import { Redis } from "@upstash/redis";
import { type EnvIssue, EnvValidationError, envSchema } from "@/lib/env";
import { MemoryAbuseStore } from "./memory";
import type { AbuseStore } from "./types";
import { UpstashAbuseStore } from "./upstash";

export {
  CLAIM_ABUSE_LIMITS,
  NONCE_TTL_SECONDS,
  PENDING_TTL_SECONDS,
} from "./config";
export { claimIpKey, clientIpFrom } from "./ip";
export { MemoryAbuseStore, type MemoryAbuseStoreOptions } from "./memory";
export type { AbuseStore, IssuedNonce, PendingClaim, QuotaDecision } from "./types";
export {
  RELEASE_PENDING_SCRIPT,
  UpstashAbuseStore,
  type UpstashAbuseStoreOptions,
} from "./upstash";

/**
 * The store for the environment, read like `getSiteUrl` reads its variable:
 * only the two Upstash names are parsed, so a malformed unrelated variable
 * cannot stop a claim route from enforcing its limits.
 *
 * Both variables set: Upstash, whose counters are shared by every serverless
 * instance. Neither: the in-memory store of local dev and tests — a
 * production deployment is warned, because its limits would hold per instance
 * only. One without the other is refused: half a credential must fail loudly,
 * not silently fall back to the store with no shared state.
 */
export function abuseStoreFromEnv(
  source: Record<string, string | undefined> = process.env,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): AbuseStore {
  const issues: EnvIssue[] = [];
  const url = readUpstashVariable(source, "UPSTASH_REDIS_REST_URL", issues);
  const token = readUpstashVariable(source, "UPSTASH_REDIS_REST_TOKEN", issues);
  if (issues.length > 0) {
    throw new EnvValidationError(issues);
  }

  if (url !== undefined && token !== undefined) {
    return new UpstashAbuseStore(new Redis({ url, token }));
  }
  if (url !== undefined || token !== undefined) {
    throw new EnvValidationError([
      {
        variable: "UPSTASH_REDIS_REST_URL",
        reason: "and UPSTASH_REDIS_REST_TOKEN must be set together",
      },
    ]);
  }

  if (nodeEnv === "production") {
    console.warn(
      "[store] No Upstash Redis configured: using the in-memory store, whose rate limits hold per server instance only.",
    );
  }
  return new MemoryAbuseStore();
}

/** Parses one Upstash variable on its own, collecting the issue it owes. */
function readUpstashVariable(
  source: Record<string, string | undefined>,
  name: "UPSTASH_REDIS_REST_URL" | "UPSTASH_REDIS_REST_TOKEN",
  issues: EnvIssue[],
): string | undefined {
  const parsed = envSchema.shape[name].safeParse(source[name]);
  if (!parsed.success) {
    issues.push({ variable: name, reason: parsed.error.issues[0]?.message ?? "is invalid" });
    return undefined;
  }
  return parsed.data;
}

let cached: AbuseStore | undefined;

/**
 * The store the routes use, created once per process so a warm serverless
 * instance reuses its Redis connection. The first call decides: later
 * environment changes on the same instance are not re-read, like every other
 * module-level client.
 */
export function getAbuseStore(
  source: Record<string, string | undefined> = process.env,
): AbuseStore {
  cached ??= abuseStoreFromEnv(source);
  return cached;
}
