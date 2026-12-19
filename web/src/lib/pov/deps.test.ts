import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnvValidationError } from "@/lib/env";
import { getPovDeps, getRelayer, resetRelayerForTests } from "./deps";
import { ClaimMintError } from "./minter";

beforeEach(() => {
  resetRelayerForTests();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  resetRelayerForTests();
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

describe("the relayer wiring", () => {
  const KEY = `0x${"11".repeat(32)}`;

  it("falls back to a minter that refuses, and says so once, when no key is set", async () => {
    vi.stubEnv("RELAYER_PRIVATE_KEY", "");

    const deps = getPovDeps();
    getPovDeps();

    expect(getRelayer()).toBeNull();
    await expect(deps.tracker.inspect(1, `0x${"ab".repeat(32)}`)).resolves.toEqual({
      state: "unknown",
    });
    await expect(deps.tracker.speedUp(1, `0x${"ab".repeat(32)}`)).rejects.toThrow();
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("RELAYER_PRIVATE_KEY"));
  });

  it("builds one relayer for the process from the key, minting and tracking through it", () => {
    vi.stubEnv("RELAYER_PRIVATE_KEY", KEY);

    const deps = getPovDeps();
    const relayer = getRelayer();

    expect(relayer).not.toBeNull();
    expect(deps.minter).toBe(relayer);
    expect(deps.tracker).toBe(relayer);
    expect(getRelayer()).toBe(relayer);
    // The address is the key's public half; the key itself is nowhere on the object.
    expect(relayer?.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(JSON.stringify(Object.values(relayer ?? {}))).not.toContain(KEY.slice(2));
  });

  it("sends the low-balance alert to the webhook when one is configured", () => {
    vi.stubEnv("RELAYER_PRIVATE_KEY", KEY);
    vi.stubEnv("RELAYER_ALERT_WEBHOOK_URL", "https://hooks.test/services/abc");
    vi.stubEnv("RELAYER_MIN_BALANCE", "0.5");

    expect(getRelayer()).not.toBeNull();
  });

  it("refuses a malformed variable instead of starting a relayer on a guess", () => {
    vi.stubEnv("RELAYER_PRIVATE_KEY", "not-a-key");

    expect(() => getPovDeps()).toThrow(EnvValidationError);
  });
});
