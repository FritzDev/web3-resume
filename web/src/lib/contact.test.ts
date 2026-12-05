import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTACT_SUBMIT_DELAY_MS,
  ContactSubmitError,
  submitContact,
  validateContact,
} from "./contact";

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

afterEach(() => {
  vi.useRealTimers();
});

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

describe("submitContact", () => {
  it("waits before it resolves", async () => {
    vi.useFakeTimers();
    const promise = submitContact(message);
    let settled = false;
    promise.then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(CONTACT_SUBMIT_DELAY_MS - 1);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await expect(promise).resolves.toBeUndefined();
  });

  it("rejects reserved .invalid addresses so the error state is reachable", async () => {
    vi.useFakeTimers();
    const promise = submitContact({ ...message, email: "visitor@example.invalid" });
    const assertion = expect(promise).rejects.toBeInstanceOf(ContactSubmitError);

    await vi.runAllTimersAsync();
    await assertion;
  });

  it("drops a honeypot submission without an error", async () => {
    vi.useFakeTimers();
    const promise = submitContact({ ...message, honeypot: "https://spam.example" });
    const assertion = expect(promise).resolves.toBeUndefined();

    await vi.runAllTimersAsync();
    await assertion;
  });
});
