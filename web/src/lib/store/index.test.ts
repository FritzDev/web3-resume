import { describe, expect, it } from "vitest";
import { EnvValidationError } from "@/lib/env";
import { abuseStoreFromEnv } from "./index";
import { MemoryAbuseStore } from "./memory";
import { UpstashAbuseStore } from "./upstash";

/** Generated-looking, obviously fake values, never a real credential. */
const REDIS_URL = "https://redis.example.test";
const REDIS_TOKEN = "test-token";

describe("abuseStoreFromEnv", () => {
  it("falls back to the in-memory store when no Upstash variable is set", () => {
    expect(abuseStoreFromEnv({})).toBeInstanceOf(MemoryAbuseStore);
  });

  it("keeps a local production build (`pnpm start`, the e2e run) on the memory store", () => {
    expect(abuseStoreFromEnv({ NODE_ENV: "production" })).toBeInstanceOf(MemoryAbuseStore);
  });

  it("refuses a Vercel production deployment without Upstash, instead of warning", () => {
    try {
      abuseStoreFromEnv({ VERCEL_ENV: "production" });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const rejection = error as EnvValidationError;
      expect(rejection.issues.map((issue) => issue.variable)).toContain("UPSTASH_REDIS_REST_URL");
      return;
    }
    throw new Error("expected a production deployment without Upstash to be refused");
  });

  it("uses the Upstash store when both variables are set", () => {
    expect(
      abuseStoreFromEnv({
        UPSTASH_REDIS_REST_URL: REDIS_URL,
        UPSTASH_REDIS_REST_TOKEN: REDIS_TOKEN,
      }),
    ).toBeInstanceOf(UpstashAbuseStore);
  });

  it("refuses one Upstash variable without the other", () => {
    for (const halfConfigured of [
      { UPSTASH_REDIS_REST_URL: REDIS_URL },
      { UPSTASH_REDIS_REST_TOKEN: REDIS_TOKEN },
    ]) {
      try {
        abuseStoreFromEnv(halfConfigured);
      } catch (error) {
        expect(error).toBeInstanceOf(EnvValidationError);
        const rejection = error as EnvValidationError;
        expect(rejection.issues.map((issue) => issue.variable)).toContain("UPSTASH_REDIS_REST_URL");
        continue;
      }
      throw new Error("expected a half-configured Upstash environment to be refused");
    }
  });

  it("refuses a malformed Upstash variable without echoing its value", () => {
    for (const malformed of ["zzz", "ftp://redis.example.test"]) {
      try {
        abuseStoreFromEnv({
          UPSTASH_REDIS_REST_URL: malformed,
          UPSTASH_REDIS_REST_TOKEN: REDIS_TOKEN,
        });
      } catch (error) {
        expect(error).toBeInstanceOf(EnvValidationError);
        const rejection = error as EnvValidationError;
        expect(rejection.issues.map((issue) => issue.variable)).toContain("UPSTASH_REDIS_REST_URL");
        expect(rejection.message).not.toContain(malformed);
        expect(JSON.stringify(rejection.issues)).not.toContain(malformed);
        continue;
      }
      throw new Error(`expected ${malformed} to be refused`);
    }
  });

  it("treats whitespace-only values as unset", () => {
    expect(
      abuseStoreFromEnv({
        UPSTASH_REDIS_REST_URL: "   ",
        UPSTASH_REDIS_REST_TOKEN: "  ",
      }),
    ).toBeInstanceOf(MemoryAbuseStore);
  });
});
