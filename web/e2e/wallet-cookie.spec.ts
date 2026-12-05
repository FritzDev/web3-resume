import { expect, test } from "@playwright/test";

test("a persisted connection renders terminal without a hydration warning", async ({
  page,
  context,
}) => {
  const cookie = JSON.stringify({
    state: { connections: { __type: "Map", value: [] }, chainId: 88888, current: "injected" },
    version: 3,
  });
  await context.addCookies([
    { name: "wagmi.store", value: cookie, domain: "127.0.0.1", path: "/" },
  ]);

  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  const response = await page.goto("/en");
  expect(response?.status()).toBe(200);
  // The terminal personality is in the server HTML and survives hydration. A
  // fake connection cannot actually reconnect, so it may fall back afterwards;
  // that is a disconnect, not a hydration flash.
  await expect(page.locator("html")).toHaveAttribute("data-mode", "terminal");
  await page.waitForTimeout(1000);

  expect(errors.filter((text) => /hydrat/i.test(text))).toEqual([]);
});

test("never serializes unrelated cookies into the page", async ({ request }) => {
  const store = JSON.stringify({
    state: { connections: { __type: "Map", value: [] }, chainId: 88888, current: "injected" },
    version: 3,
  });

  const response = await request.get("/en", {
    headers: { cookie: `__Host-session=top-secret-value; theme=dark; wagmi.store=${store}` },
  });

  expect(response.status()).toBe(200);
  const html = await response.text();
  // The wagmi state still drives the server-rendered personality...
  expect(html).toContain('data-mode="terminal"');
  // ...but the raw header, HttpOnly cookies included, never reaches the client props.
  expect(html).not.toContain("top-secret-value");
  expect(html).not.toContain("theme=dark");
});
