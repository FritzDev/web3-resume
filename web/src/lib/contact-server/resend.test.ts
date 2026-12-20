import { describe, expect, it, vi } from "vitest";
import { ContactDeliveryError, createResendMailer, RESEND_TIMEOUT_MS } from "./resend";

const config = {
  apiKey: "re_fake_key_for_tests",
  from: "site@example.test",
  to: "inbox@example.test",
};

const mail = {
  replyTo: "ada@example.test",
  subject: "Resume site: Other",
  text: "Hello",
};

describe("createResendMailer", () => {
  it("posts the mail to Resend with the key as a bearer token", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ id: "abc" }));

    await createResendMailer(config, fetchImpl)(mail);

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer re_fake_key_for_tests");
    expect(headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({
      from: "site@example.test",
      to: ["inbox@example.test"],
      reply_to: "ada@example.test",
      subject: "Resume site: Other",
      text: "Hello",
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("waits less than the route's budget", () => {
    expect(RESEND_TIMEOUT_MS).toBeLessThan(15_000);
  });

  it("fails with a bare error when the provider answers with a failure", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () => new Response("rejected: inbox@example.test is not verified", { status: 422 }),
    );

    const error = await createResendMailer(
      config,
      fetchImpl,
    )(mail).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ContactDeliveryError);
    expect((error as Error).message).not.toContain("inbox@example.test");
  });

  it("fails the same way when the provider cannot be reached", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed: https://api.resend.com/emails");
    });

    const error = await createResendMailer(
      config,
      fetchImpl,
    )(mail).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ContactDeliveryError);
    expect((error as Error).message).not.toContain("resend.com");
  });
});
