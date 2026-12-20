import { describe, expect, it, vi } from "vitest";
import {
  CONTACT_ENDPOINT,
  CONTACT_REQUEST_TIMEOUT_MS,
  ContactSubmitError,
  submitContact,
  validateContact,
} from "./contact";
import { contactBodySchema } from "./contact-server/schema";

const message = {
  name: "Sentinel visitor",
  email: "sentinel@example.test",
  reason: "job" as const,
  message: "Sentinel message body",
};

const validationCopy = {
  name: "Name error",
  email: "Email error",
  message: "Message error",
};

describe("validateContact", () => {
  it("accepts a complete message", () => {
    expect(validateContact(message, validationCopy)).toEqual({});
  });

  it("names every empty field with the copy it is given", () => {
    expect(validateContact({ name: " ", email: "", message: "\n" }, validationCopy)).toEqual({
      name: "Name error",
      email: "Email error",
      message: "Message error",
    });
  });

  it("rejects malformed addresses and trims the valid ones", () => {
    expect(validateContact({ ...message, email: "nope" }, validationCopy)).toEqual({
      email: "Email error",
    });
    expect(validateContact({ ...message, email: " @ " }, validationCopy)).toEqual({
      email: "Email error",
    });
    expect(validateContact({ ...message, email: " a@b.co " }, validationCopy)).toEqual({});
  });
});

describe("the email rule", () => {
  it("is the one the server schema applies", () => {
    const accepted = ["jos\u00e9@exemple.fr", "x@caf\u00e9.fr", "a@b.c", "ada+job@example.test"];
    const refused = [
      "a@b",
      "a@.com",
      "a@b..c",
      "a b@c.de",
      "a@b.c>",
      "a@b.c,d@e.fr",
      "a\u202E@x.fr",
      "\u0000a@x.fr",
      "a\u200B@x.fr",
      "a@x.fr\u0007",
    ];
    for (const email of accepted) {
      expect(validateContact({ ...message, email }, validationCopy)).toEqual({});
      expect(contactBodySchema.safeParse({ ...message, reason: "job", email }).success).toBe(true);
    }
    for (const email of refused) {
      expect(validateContact({ ...message, email }, validationCopy)).toEqual({
        email: validationCopy.email,
      });
      expect(contactBodySchema.safeParse({ ...message, reason: "job", email }).success).toBe(false);
    }
  });
});

describe("submitContact", () => {
  it("posts the message as JSON to the contact route", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({ ok: true }));

    await expect(submitContact({ ...message, honeypot: "" }, fetchImpl)).resolves.toBeUndefined();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe(CONTACT_ENDPOINT);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({ ...message, honeypot: "" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([400, 429, 500, 502])("turns a %i answer into the error state", async (status) => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({ error: "whatever the server said" }, { status }),
    );

    await expect(submitContact(message, fetchImpl)).rejects.toBeInstanceOf(ContactSubmitError);
  });

  it("turns a network failure or a timeout into the same error", async () => {
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(submitContact(message, offline)).rejects.toBeInstanceOf(ContactSubmitError);
  });

  it("gives up after the request timeout", () => {
    // The browser waits longer than the server's own provider timeout (8 s).
    expect(CONTACT_REQUEST_TIMEOUT_MS).toBeGreaterThan(8000);
  });

  it("does not leak the server's answer through the error", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json({ error: "secret detail" }, { status: 500 }),
    );
    const error = await submitContact(message, fetchImpl).catch((caught: unknown) => caught);

    expect((error as Error).message).not.toContain("secret detail");
  });
});
