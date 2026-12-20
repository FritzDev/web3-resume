import { afterEach, describe, expect, it, vi } from "vitest";
import { getContactDeps } from "./deps";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getContactDeps", () => {
  it("has no mailer without the three contact variables", () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("CONTACT_FROM_EMAIL", "");
    vi.stubEnv("CONTACT_TO_EMAIL", "");

    expect(getContactDeps().mailer).toBeNull();
  });

  it("has a mailer once they are set", () => {
    vi.stubEnv("RESEND_API_KEY", "re_fake_key_for_tests");
    vi.stubEnv("CONTACT_FROM_EMAIL", "site@example.test");
    vi.stubEnv("CONTACT_TO_EMAIL", "inbox@example.test");

    const deps = getContactDeps();
    expect(typeof deps.mailer).toBe("function");
    expect(deps.now()).toBeGreaterThan(0);
  });
});
