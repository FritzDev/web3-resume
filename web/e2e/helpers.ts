import { expect, type Page } from "@playwright/test";

/**
 * Wait until the header's client component answers clicks. Next renders the
 * page on the server, so its markup exists before React hydrates; anything a
 * test writes into the React tree (stand-in sections) or onto <html>
 * (`data-mode`, which ModeProvider owns) before that is reverted by the
 * hydration commit. Opening the menu through the DOM proves the handlers are
 * attached, including where CSS hides the menu button.
 */
export async function waitForHydration(page: Page) {
  const menuButton = page.locator(".menu-btn");

  await expect
    .poll(
      async () => {
        await menuButton.evaluate((button: HTMLButtonElement) => button.click());
        return page.locator(".sheet").count();
      },
      { message: "the header never became interactive" },
    )
    .toBeGreaterThan(0);

  await menuButton.evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator(".sheet")).toHaveCount(0);
}

declare global {
  interface Window {
    __povE2E?: {
      signing?: "approve" | "reject" | "hang";
      connect: () => Promise<void>;
      disconnect: () => Promise<void>;
    };
  }
}

/**
 * Connects the mocked wagmi connector the Playwright server installs. The
 * hydration wait matters: the runtime replaces anything written before it
 * mounts, and `connect` has to go through it.
 */
export async function connectWallet(page: Page) {
  await waitForHydration(page);
  await page.waitForFunction(() => window.__povE2E !== undefined, null, { timeout: 15_000 });
  await page.evaluate(async () => {
    await window.__povE2E?.connect();
  });
}
