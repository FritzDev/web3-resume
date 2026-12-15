import { describe, expect, it, vi } from "vitest";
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
    expect(abuseStoreFromEnv({}, "development")).toBeInstanceOf(MemoryAbuseStore);
  });

  it("warns when production runs without Upstash, and only then", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    abuseStoreFromEnv({}, "development");
    expect(warn).not.toHaveBeenCalled();

    abuseStoreFromEnv({}, "production");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("Upstash");

    warn.mockRestore();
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
