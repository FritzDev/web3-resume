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
