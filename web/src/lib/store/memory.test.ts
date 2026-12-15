import { describe, expect, it } from "vitest";
import { MemoryAbuseStore } from "./memory";

describe("MemoryAbuseStore", () => {
  it("runs on the injected clock, so tests can cross an expiry", async () => {
    let now = Date.UTC(2026, 11, 15, 12, 30, 0);
    const store = new MemoryAbuseStore({ now: () => now });

    const { nonce, expiresAt } = await store.issueNonce(600);
    now = (expiresAt + 1) * 1000;

    expect(await store.consumeNonce(nonce)).toBe(false);
  });

  it("keeps stores independent when their clocks differ", async () => {
    const early = new MemoryAbuseStore({ now: () => Date.UTC(2026, 11, 15, 12, 30, 0) });
    const late = new MemoryAbuseStore({ now: () => Date.UTC(2026, 11, 16, 12, 30, 0) });

    await early.consumeMintQuota(88882, 1);

    // Another store instance counts for itself — as each serverless instance
    // would, which is exactly why production uses the shared store.
    expect((await late.consumeMintQuota(88882, 1)).allowed).toBe(true);
    expect((await early.consumeMintQuota(88882, 1)).allowed).toBe(false);
  });
});
