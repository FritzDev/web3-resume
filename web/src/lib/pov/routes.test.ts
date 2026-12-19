import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHarness, post, signedClaim, type TestHarness } from "./testing";

let harness: TestHarness;

vi.mock("./deps", () => ({ getPovDeps: () => harness.deps }));

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  harness = createHarness();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the route modules", () => {
  it("serves the nonce handler on POST and opts out of caching", async () => {
    const route = await import("@/app/api/pov/nonce/route");
    expect(route.dynamic).toBe("force-dynamic");

    const response = await route.POST(
      post("nonce", {
        address: "0x00000000000000000000000000000000000b0b00",
        chainId: 31001,
        turnstileToken: "token",
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      nonce: expect.stringMatching(/^0x[0-9a-f]{64}$/),
      deadline: harness.nowSeconds() + 600,
    });
  });

  it("serves the claim handler on POST and opts out of caching", async () => {
    const route = await import("@/app/api/pov/claim/route");
    expect(route.dynamic).toBe("force-dynamic");

    const claim = await signedClaim(harness);
    const response = await route.POST(post("claim", claim.body));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ txHash: expect.stringMatching(/^0x[0-9a-f]{64}$/) });
  });

  it("exposes no other method", async () => {
    const nonce = await import("@/app/api/pov/nonce/route");
    const claim = await import("@/app/api/pov/claim/route");

    expect(Object.keys(nonce).filter((key) => /^[A-Z]+$/.test(key))).toEqual(["POST"]);
    expect(Object.keys(claim).filter((key) => /^[A-Z]+$/.test(key))).toEqual(["POST"]);
  });
});
