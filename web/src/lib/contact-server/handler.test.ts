import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONTACT_LIMITS } from "@/lib/contact";
import { CONTACT_ABUSE_LIMITS, MemoryAbuseStore } from "@/lib/store";
import type { ContactMail } from "./email";
import { type ContactDeps, handleContact } from "./handler";
import { ContactDeliveryError } from "./resend";

const START_MS = Date.UTC(2030, 0, 1, 12, 30, 0);
const IP = "203.0.113.7";

const valid = {
  name: "Ada Visitor",
  email: "ada@example.test",
  reason: "job",
  message: "I would like to talk about the role.",
};

type Harness = {
  deps: ContactDeps;
  sent: ContactMail[];
  advance(seconds: number): void;
  setMailer(mailer: ContactDeps["mailer"]): void;
};

function createHarness(): Harness {
  let nowMs = START_MS;
  const sent: ContactMail[] = [];
  let mailer: ContactDeps["mailer"] = async (mail) => {
    sent.push(mail);
  };
  const store = new MemoryAbuseStore({ now: () => nowMs });
  const deps: ContactDeps = {
    store,
    get mailer() {
      return mailer;
    },
    now: () => nowMs,
  };
  return {
    deps,
    sent,
    advance: (seconds) => {
      nowMs += seconds * 1000;
    },
    setMailer: (value) => {
      mailer = value;
    },
  };
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://site.test/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": IP, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

let harness: Harness;

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  harness = createHarness();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function send(body: unknown, headers?: Record<string, string>) {
  const response = await handleContact(post(body, headers), () => harness.deps);
  return { response, body: (await response.json()) as Record<string, unknown> };
}

describe("handleContact: a valid message", () => {
  it("sends one mail and answers ok", async () => {
    const { response, body } = await send(valid);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({ ok: true });
    expect(harness.sent).toEqual([
      {
        replyTo: "ada@example.test",
        subject: "Resume site: Job opportunity",
        text: expect.stringContaining("I would like to talk about the role."),
      },
    ]);
  });

  it("trims the fields and accepts an empty honeypot", async () => {
    const { response } = await send({
      name: "  Ada  ",
      email: "  ada@example.test  ",
      reason: "other",
      message: "  hello  ",
      honeypot: "   ",
    });

    expect(response.status).toBe(200);
    expect(harness.sent[0]?.replyTo).toBe("ada@example.test");
    expect(harness.sent[0]?.text).toContain("Name: Ada\n");
  });

  it("accepts a message at the limits", async () => {
    const { response } = await send({
      ...valid,
      name: "n".repeat(CONTACT_LIMITS.nameMax),
      message: "m".repeat(CONTACT_LIMITS.messageMax),
    });

    expect(response.status).toBe(200);
  });
});

describe("handleContact: invalid messages", () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ["a missing name", { ...valid, name: undefined }],
    ["a blank name", { ...valid, name: "   " }],
    ["a name over the limit", { ...valid, name: "n".repeat(CONTACT_LIMITS.nameMax + 1) }],
    ["a name that is not text", { ...valid, name: 42 }],
    ["a missing email", { ...valid, email: undefined }],
    ["a malformed email", { ...valid, email: "not-an-email" }],
    ["an email with a line break", { ...valid, email: "ada@example.test\nbcc: a@b.test" }],
    ["an email over the limit", { ...valid, email: `${"a".repeat(250)}@example.test` }],
    ["an unknown reason", { ...valid, reason: "spam" }],
    ["a missing reason", { ...valid, reason: undefined }],
    ["a blank message", { ...valid, message: " \n " }],
    ["a message over the limit", { ...valid, message: "m".repeat(CONTACT_LIMITS.messageMax + 1) }],
    ["an unknown field", { ...valid, extra: "x" }],
    ["a honeypot that is not text", { ...valid, honeypot: 1 }],
  ];

  it.each(cases)("refuses %s and sends nothing", async (_label, payload) => {
    const { response, body } = await send(payload);

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "invalid" });
    expect(harness.sent).toEqual([]);
  });

  it.each([
    ["a body that is not JSON", "{nope"],
    ["a JSON value that is not an object", "[1,2]"],
    ["an empty body", ""],
    ["null", "null"],
  ])("refuses %s", async (_label, raw) => {
    const { response, body } = await send(raw);

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "invalid" });
  });

  it("refuses a body over the size cap, declared or not", async () => {
    const huge = JSON.stringify({ ...valid, message: "m".repeat(64 * 1024) });

    const declared = await send(huge, { "content-length": String(huge.length) });
    const undeclared = await send(huge, { "content-length": "0" });

    expect(declared.response.status).toBe(400);
    expect(undeclared.response.status).toBe(400);
    expect(harness.sent).toEqual([]);
  });

  it("does not count a refused message against the visitor's limit", async () => {
    for (let index = 0; index < CONTACT_ABUSE_LIMITS.perIpPerHour + 2; index += 1) {
      await send({ ...valid, email: "nope" });
    }

    const { response } = await send(valid);
    expect(response.status).toBe(200);
  });

  it("does not echo the visitor's words or the field that failed", async () => {
    const { body } = await send({ ...valid, email: "secret-words@nope" });

    expect(JSON.stringify(body)).not.toContain("secret-words");
    expect(Object.keys(body)).toEqual(["error"]);
  });
});

describe("handleContact: the honeypot", () => {
  it("answers ok, sends nothing and does not use the visitor's allowance", async () => {
    for (let index = 0; index < CONTACT_ABUSE_LIMITS.perIpPerHour + 3; index += 1) {
      const { response, body } = await send({ ...valid, honeypot: "https://spam.example" });
      expect(response.status).toBe(200);
      expect(body).toEqual({ ok: true });
    }

    expect(harness.sent).toEqual([]);
    expect((await send(valid)).response.status).toBe(200);
  });

  it("drops a filled honeypot even when the other fields are invalid", async () => {
    const { response, body } = await send({ honeypot: "x", name: 3 });

    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(harness.sent).toEqual([]);
  });
});

describe("handleContact: the rate limit", () => {
  async function exhaust(ip = IP) {
    for (let index = 0; index < CONTACT_ABUSE_LIMITS.perIpPerHour; index += 1) {
      expect((await send(valid, { "x-real-ip": ip })).response.status).toBe(200);
    }
  }

  it("refuses the message after the hourly allowance, with the time to wait", async () => {
    await exhaust();

    const { response, body } = await send(valid);

    expect(response.status).toBe(429);
    expect(body).toEqual({ error: "rate_limited", retryAfter: 30 * 60 });
    expect(response.headers.get("retry-after")).toBe(String(30 * 60));
    expect(harness.sent).toHaveLength(CONTACT_ABUSE_LIMITS.perIpPerHour);
  });

  it("answers again when the window has passed", async () => {
    await exhaust();
    harness.advance(30 * 60);

    expect((await send(valid)).response.status).toBe(200);
  });

  it("counts each network on its own", async () => {
    await exhaust();

    expect((await send(valid, { "x-real-ip": "198.51.100.9" })).response.status).toBe(200);
  });

  it("counts an IPv6 /64 as one network", async () => {
    await exhaust("2001:db8:1234:5678::1");

    const { response } = await send(valid, { "x-real-ip": "2001:db8:1234:5678:aaaa::2" });
    expect(response.status).toBe(429);
  });

  it("puts a request without a platform-set IP in the shared bucket", async () => {
    vi.stubEnv("VERCEL", "");
    await exhaust("198.51.100.1");

    // Off Vercel the header is the visitor's own claim: it opens no new bucket.
    const { response } = await send(valid, { "x-real-ip": "198.51.100.2" });
    expect(response.status).toBe(429);
  });
});

describe("handleContact: the email provider", () => {
  it("answers a bare error when the provider fails, without its detail", async () => {
    harness.setMailer(async () => {
      throw new ContactDeliveryError();
    });

    const { response, body } = await send(valid);

    expect(response.status).toBe(502);
    expect(body).toEqual({ error: "error" });
    expect(console.error).toHaveBeenCalledWith("[contact] delivery failed: ContactDeliveryError");
  });

  it("logs the class of an unexpected failure, never its message", async () => {
    harness.setMailer(async () => {
      throw new Error("re_secret_key leaked in a message to inbox@example.test");
    });

    const { response, body } = await send(valid);

    expect(response.status).toBe(502);
    expect(body).toEqual({ error: "error" });
    const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(logged).toContain("Error");
    expect(logged).not.toContain("re_secret_key");
    expect(logged).not.toContain("inbox@example.test");
    expect(logged).not.toContain(valid.message);
  });

  it("answers the same error when the provider is not configured", async () => {
    harness.setMailer(null);

    const { response, body } = await send(valid);

    expect(response.status).toBe(500);
    expect(body).toEqual({ error: "error" });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("not configured"));
  });

  it("does not spend the allowance when the provider is not configured", async () => {
    harness.setMailer(null);
    for (let index = 0; index < CONTACT_ABUSE_LIMITS.perIpPerHour + 1; index += 1) {
      expect((await send(valid)).response.status).toBe(500);
    }
  });

  it("accepts the addresses the form accepts, accented ones included", async () => {
    for (const email of ["jos\u00e9@exemple.fr", "x@caf\u00e9.fr", "ada+job@example.test"]) {
      expect((await send({ ...valid, email })).response.status).toBe(200);
    }
    expect(harness.sent.map((mail) => mail.replyTo)).toContain("jos\u00e9@exemple.fr");
  });

  it("logs a failure outside the provider as a route failure", async () => {
    const response = await handleContact(post(valid), () => {
      throw new Error("bad config");
    });

    expect(response.status).toBe(500);
    expect(console.error).toHaveBeenCalledWith("[contact] route failed: Error");
  });

  it("answers a bare error when the dependencies cannot be built", async () => {
    const response = await handleContact(post(valid), () => {
      throw new Error("RESEND_API_KEY=re_secret_key is malformed");
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "error" });
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).not.toContain("re_secret_key");
  });
});
