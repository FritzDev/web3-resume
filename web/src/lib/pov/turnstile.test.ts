import { describe, expect, it, vi } from "vitest";
import { createTurnstileVerifier, TurnstileUnavailableError } from "./turnstile";

const SECRET = "test-turnstile-secret-not-real";

function fetchReturning(response: Response | Error) {
  return vi.fn<typeof fetch>(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
}

describe("createTurnstileVerifier", () => {
  it("posts the secret, the token and the IP to siteverify and accepts a success", async () => {
    const fetchImpl = fetchReturning(Response.json({ success: true }));

    const human = await createTurnstileVerifier(SECRET, fetchImpl)("widget-token", "203.0.113.7");

    expect(human).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(init?.method).toBe("POST");
    const body = init?.body as URLSearchParams;
    expect(body.get("secret")).toBe(SECRET);
    expect(body.get("response")).toBe("widget-token");
    expect(body.get("remoteip")).toBe("203.0.113.7");
  });

  it("leaves the IP out when the platform did not report one", async () => {
    const fetchImpl = fetchReturning(Response.json({ success: true }));

    await createTurnstileVerifier(SECRET, fetchImpl)("widget-token", null);

    const sent = fetchImpl.mock.calls[0]?.[1]?.body as URLSearchParams | undefined;
    expect(sent?.has("remoteip")).toBe(false);
  });

  it.each([
    ["an explicit failure", { success: false, "error-codes": ["invalid-input-response"] }],
    ["a truthy non-boolean", { success: "true" }],
    ["no success field", {}],
    ["a non-object", "ok"],
    ["null", null],
  ])("refuses %s", async (_name, payload) => {
    const fetchImpl = fetchReturning(Response.json(payload));

    expect(await createTurnstileVerifier(SECRET, fetchImpl)("widget-token", null)).toBe(false);
  });

  it.each([
    ["the network failing", new Error("getaddrinfo ENOTFOUND")],
    ["a server error", new Response("oops", { status: 500 })],
    ["a body that is not JSON", new Response("<html>", { status: 200 })],
  ])("reports %s as unavailable, without echoing the secret", async (_name, response) => {
    const verify = createTurnstileVerifier(SECRET, fetchReturning(response));

    const error = await verify("widget-token", null).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(TurnstileUnavailableError);
    expect(String((error as Error).message)).not.toContain(SECRET);
  });
});
