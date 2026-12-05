import { expect, type Page, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

declare global {
  interface Window {
    __bootSeen?: boolean;
  }
}

/**
 * Connects the mocked wagmi connector the Playwright server installs. The
 * hydration wait matters: the runtime replaces anything written before it
 * mounts, and `connect` has to go through it.
 */
async function connectWallet(page: Page) {
  await waitForHydration(page);

  // The wallet runtime is a lazy chunk: its bridge appears after the header
  // hydrates, so wait for the runtime itself before calling into it.
  await page.waitForFunction(() => window.__povE2E !== undefined, null, { timeout: 15_000 });
  await page.evaluate(async () => {
    await window.__povE2E?.connect();
  });
}

async function disconnectWallet(page: Page) {
  await page.evaluate(async () => {
    await window.__povE2E?.disconnect();
  });
}

/** Records whether a boot overlay ever reached the DOM, not only its final state. */
async function watchForBoot(page: Page) {
  await page.evaluate(() => {
    window.__bootSeen = document.querySelector(".boot") !== null;
    const observer = new MutationObserver(() => {
      if (document.querySelector(".boot") !== null) {
        window.__bootSeen = true;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

test.describe("terminal mode after a wallet connection", () => {
  test("connect boots, then shows the terminal hero", async ({ page }) => {
    await page.goto("/en");
    await connectWallet(page);

    await expect(page.locator("html")).toHaveAttribute("data-mode", "terminal");

    const boot = page.locator(".boot");
    await expect(boot).toBeVisible();
    await expect(boot).toContainText("SWITCHING TO TERMINAL MODE");
    await expect(boot).toContainText("wallet handshake");

    // Boot leaves after 1.15 s and starts the hero entry.
    await expect(boot).toHaveCount(0, { timeout: 3000 });
    await expect(page.locator("html")).toHaveAttribute("data-intro", "play", { timeout: 1000 });
    await expect(page.locator(".hero-terminal .t-name")).toContainText("François Grignon");
    await expect(page.locator("html")).not.toHaveAttribute("data-intro", "play", {
      timeout: 3000,
    });
  });

  test("takes the boot copy from the French messages", async ({ page }) => {
    await page.goto("/fr");
    await connectWallet(page);

    const boot = page.locator(".boot");
    await expect(boot).toContainText("PASSAGE EN MODE TERMINAL");
    await expect(boot).toContainText("poignée de main wallet");
    await expect(boot.getByRole("button", { name: /passer/i })).toBeVisible();
  });

  test("skip jumps to the final terminal state at once", async ({ page }) => {
    await page.goto("/en");
    await connectWallet(page);

    await expect(page.locator(".boot")).toBeVisible();
    await page.locator(".boot").getByRole("button", { name: /skip/i }).click();

    await expect(page.locator(".boot")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-mode", "terminal");
    expect(await page.locator("html").getAttribute("data-intro")).toBeNull();
  });

  test("skips with the keyboard, which starts on the Skip button", async ({ page }) => {
    await page.goto("/en");
    await connectWallet(page);

    const boot = page.locator(".boot");
    await expect(boot).toBeVisible();
    // The overlay covers the page: focus moves into it, so Tab cannot walk
    // through content the visitor cannot see and Enter skips at once.
    await expect(boot.getByRole("button", { name: /skip/i })).toBeFocused();
    await expect(page.locator(".site")).toHaveAttribute("inert", "");

    await page.keyboard.press("Enter");

    await expect(boot).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-mode", "terminal");
    await expect(page.locator(".site")).not.toHaveAttribute("inert", "");
    expect(await page.locator("html").getAttribute("data-intro")).toBeNull();
  });

  test("a reload keeps terminal without booting", async ({ page }) => {
    await page.goto("/en");
    await connectWallet(page);
    await expect(page.locator(".boot")).toHaveCount(0, { timeout: 3000 });
    await expect(page.locator("html")).toHaveAttribute("data-mode", "terminal");

    const response = await page.reload();
    expect(response?.status()).toBe(200);
    // The personality must be in the server HTML, before any script runs.
    expect(await response?.text()).toContain('data-mode="terminal"');
    await expect(page.locator("html")).toHaveAttribute("data-mode", "terminal");
    await page.waitForTimeout(400);
    await expect(page.locator(".boot")).toHaveCount(0);
    expect(await page.locator("html").getAttribute("data-intro")).toBeNull();
  });

  test("disconnect restores the editorial personality", async ({ page }) => {
    await page.goto("/en");
    await connectWallet(page);
    await expect(page.locator(".boot")).toHaveCount(0, { timeout: 3000 });
    await expect(page.locator("html")).toHaveAttribute("data-mode", "terminal");

    await disconnectWallet(page);

    await expect(page.locator("html")).toHaveAttribute("data-mode", "default");
    await expect(page.locator(".boot")).toHaveCount(0);
    await expect(page.locator(".hero-default")).toBeVisible();
    await expect(page.locator(".claim")).toHaveAttribute("data-state", "disconnected");
  });
});

test.describe("terminal mode under reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("connect shows the final state without a boot sequence", async ({ page }) => {
    await page.goto("/en");
    await watchForBoot(page);
    await connectWallet(page);

    await expect(page.locator("html")).toHaveAttribute("data-mode", "terminal");
    await expect(page.locator(".hero-terminal")).toBeVisible();
    await page.waitForTimeout(300);

    expect(await page.evaluate(() => window.__bootSeen)).toBe(false);
    expect(await page.locator("html").getAttribute("data-intro")).toBeNull();
  });
});
