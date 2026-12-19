import { afterEach, describe, expect, it, vi } from "vitest";
import { createWebhookAlerter, logOnlyAlerter } from "./alert";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the webhook alerter", () => {
  it("posts the message as JSON in the fields Slack and Discord read", async () => {
    const send = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      Response.json({ ok: true }),
    );

    await createWebhookAlerter(
      "https://hooks.test/services/abc",
      send as typeof fetch,
    )("Relayer is low");

    expect(send).toHaveBeenCalledOnce();
    const [url, init] = send.mock.calls[0] ?? [];
    expect(url).toBe("https://hooks.test/services/abc");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      text: "Relayer is low",
      content: "Relayer is low",
    });
    // A hanging webhook is cut off, and a redirect is never followed.
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.redirect).toBe("error");
  });

  it("fails on a non-2xx answer, without echoing the URL", async () => {
    const send = vi.fn(async () => new Response("no", { status: 410 }));

    const alert = createWebhookAlerter("https://hooks.test/services/abc", send as typeof fetch);

    const failure = alert("x");

    await expect(failure).rejects.toThrow(/^The alert webhook answered 410$/);
  });
});

describe("the log-only alerter", () => {
  it("writes the message to the error log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await logOnlyAlerter("Relayer is low");

    expect(log).toHaveBeenCalledWith("[pov] ALERT Relayer is low");
  });
});
