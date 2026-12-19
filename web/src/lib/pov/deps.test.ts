import { afterEach, describe, expect, it, vi } from "vitest";
import { EnvValidationError } from "@/lib/env";
import { getPovDeps } from "./deps";
import { ClaimMintError } from "./minter";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getPovDeps", () => {
  it("skips the bot check where no secret is set, outside production", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.stubEnv("NODE_ENV", "development");

    expect(await getPovDeps().turnstile("any-token", null)).toBe(true);
  });

  it("refuses to build in production without the Turnstile secret", () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.stubEnv("NODE_ENV", "production");

    expect(() => getPovDeps()).toThrow(EnvValidationError);
  });

  it("checks tokens with Cloudflare when a secret is set", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "fake-secret");
    const fetchMock = vi.fn(async () => Response.json({ success: false }));
    vi.stubGlobal("fetch", fetchMock);
    // `createTurnstileVerifier` captured `fetch` at call time through its default.
    const deps = getPovDeps();

    expect(await deps.turnstile("any-token", null)).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("wires the registry, the store and a minter that refuses until the relayer exists", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.stubEnv("NODE_ENV", "development");
    const deps = getPovDeps();

    expect(Array.isArray(deps.chains())).toBe(true);
    expect(deps.now()).toBeGreaterThan(0);
    await expect(deps.minter.mint({ chainId: 1, wallet: "0x0" })).rejects.toBeInstanceOf(
      ClaimMintError,
    );
  });
});
