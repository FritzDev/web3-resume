import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent: unknown[] = [];

vi.mock("@/lib/contact-server/deps", async () => {
  const { MemoryAbuseStore } = await import("@/lib/store");
  const store = new MemoryAbuseStore();
  return {
    getContactDeps: () => ({
      store,
      mailer: async (mail: unknown) => {
        sent.push(mail);
      },
      now: Date.now,
    }),
  };
});

beforeEach(() => {
  sent.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the contact route module", () => {
  it("serves the handler on POST and opts out of caching", async () => {
    const route = await import("@/app/api/contact/route");
    expect(route.dynamic).toBe("force-dynamic");

    const response = await route.POST(
      new Request("https://site.test/api/contact", {
        method: "POST",
        body: JSON.stringify({
          name: "Ada Visitor",
          email: "ada@example.test",
          reason: "other",
          message: "Hello",
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
  });

  it("keeps its time budget above the provider's timeout", async () => {
    const route = await import("@/app/api/contact/route");
    const { RESEND_TIMEOUT_MS } = await import("@/lib/contact-server/resend");

    expect(route.maxDuration * 1000).toBeGreaterThan(RESEND_TIMEOUT_MS);
  });

  it("exposes no other method", async () => {
    const route = await import("@/app/api/contact/route");

    expect(Object.keys(route).filter((key) => /^[A-Z]+$/.test(key))).toEqual(["POST"]);
  });
});
