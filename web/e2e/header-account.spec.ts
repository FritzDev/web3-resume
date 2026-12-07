import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

/** The development story's fake wallet, also used by its component. */
const ADDRESS = "0x7a3F0000000000000000000000000000000091cB";
const SHORT_ADDRESS = "0x7a3F…91cB";
const STORY = "/en/dev/header-states";

/** The Playwright server's mock connector account; see `lib/wallet/testing.ts`. */
const MOCK_ADDRESS = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const MOCK_SHORT_ADDRESS = "0xf39F…2266";

async function openStory(page: Page) {
  await page.goto(STORY);
  await waitForHydration(page);
}

/**
 * Connects the mocked wagmi connector the Playwright server installs, through
 * the real wallet provider rather than the development story's fake context.
 * Wait for the lazy wallet chunk, as the runtime replaces anything written
 * before it mounts.
 */
async function connectMockWallet(page: Page) {
  await page.goto("/en");
  await waitForHydration(page);
  await page.waitForFunction(() => window.__povE2E !== undefined, null, { timeout: 15_000 });
  await page.evaluate(async () => {
    await window.__povE2E?.connect();
  });
  await expect(page.locator("html")).toHaveAttribute("data-mode", "terminal");
}

function chip(page: Page) {
  return page.getByRole("button", { name: /Account menu/ });
}

function accountMenu(page: Page) {
  return page.getByRole("dialog", { name: "Account menu" });
}

async function setMode(page: Page, mode: "default" | "terminal") {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

test("the connected header shows the network and short address instead of Connect", async ({
  page,
}) => {
  await openStory(page);

  await expect(page.locator(".hdr .chip")).toBeVisible();
  await expect(chip(page)).toContainText(SHORT_ADDRESS);
  await expect(page.locator(".hdr .connect .btn")).toHaveCount(0);
  await expect(page.locator(".hdr .connect-note")).toHaveCount(0);

  await chip(page).click();
  const menu = accountMenu(page);

  await expect(menu).toBeVisible();
  await expect(menu.getByText("status", { exact: true })).toBeVisible();
  await expect(menu.getByText("connected", { exact: true })).toBeVisible();
  await expect(menu.getByText("address", { exact: true })).toBeVisible();
  await expect(menu.getByText(SHORT_ADDRESS)).toBeVisible();
  await expect(menu.getByText("network", { exact: true })).toBeVisible();
  await expect(menu.getByText("Chiliz Chain")).toBeVisible();
  await expect(menu.getByText("access", { exact: true })).toBeVisible();
  await expect(menu.getByText("read-only", { exact: true })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Copy address" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Disconnect" })).toBeVisible();
});

test("the account menu is keyboard operable and closes on Escape", async ({ page }) => {
  await openStory(page);
  const trigger = chip(page);

  await trigger.focus();
  await page.keyboard.press("Enter");
  const menu = accountMenu(page);
  await expect(menu).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");

  await page.keyboard.press("Tab");
  await expect(menu.getByRole("button", { name: "Copy address" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("Copy address writes the full address and confirms it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openStory(page);
  await chip(page).click();

  const copy = accountMenu(page).getByRole("button", { name: "Copy address" });
  await copy.click();

  await expect(accountMenu(page).getByRole("button", { name: "Address copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ADDRESS);
});

test("the panel stays open when the visitor presses on its text", async ({ page }) => {
  await openStory(page);
  await chip(page).click();
  const menu = accountMenu(page);

  // Pressing the address row blurs the chip to the body (a null relatedTarget in
  // Chromium); that must not count as focus leaving the panel, or the visitor
  // cannot select the address after a failed copy.
  await menu.getByText(SHORT_ADDRESS).click();

  await expect(menu).toBeVisible();
});

test("Disconnect returns the header to the connect pair", async ({ page }) => {
  await openStory(page);
  await chip(page).click();
  await accountMenu(page).getByRole("button", { name: "Disconnect" }).click();

  await expect(page.locator(".hdr .chip")).toHaveCount(0);
  await expect(page.locator(".hdr .connect .btn").filter({ visible: true })).toBeVisible();

  // On a phone the sheet must offer the connect flow again too. The menu button
  // is also visible on a tablet, where the header bar still shows the pair and
  // the sheet's phone-only connect block stays hidden, so gate on the width.
  const width = page.viewportSize()?.width ?? 1280;
  if (width <= 760) {
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(
      page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: "Connect wallet" }),
    ).toBeVisible();
  }
});

test("the French account menu comes from the message files", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/fr/dev/header-states");
  await waitForHydration(page);

  await page.getByRole("button", { name: /Menu du compte/ }).click();
  const menu = page.getByRole("dialog", { name: "Menu du compte" });

  await expect(menu.getByText("statut", { exact: true })).toBeVisible();
  await expect(menu.getByText("connecté", { exact: true })).toBeVisible();
  await expect(menu.getByText("réseau", { exact: true })).toBeVisible();
  await expect(menu.getByText("lecture seule", { exact: true })).toBeVisible();
  await menu.getByRole("button", { name: "Copier l’adresse" }).click();
  await expect(menu.getByRole("button", { name: "Adresse copiée" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
});

test("the connected header and account panel fit every breakpoint in both personalities", async ({
  page,
}) => {
  await openStory(page);
  const widths = [360, 380, 760, 761, 1000, 1240, 1241, 1280, 1301];

  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });

    for (const mode of ["default", "terminal"] as const) {
      await setMode(page, mode);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${width}px ${mode}`).toBeLessThanOrEqual(0);

      const chipBox = await chip(page).boundingBox();
      expect(chipBox, `${width}px ${mode} chip`).not.toBeNull();
      expect((chipBox?.x ?? 0) >= 0).toBe(true);
      expect((chipBox?.x ?? 0) + (chipBox?.width ?? 0) <= width).toBe(true);

      await chip(page).click();
      const panelBox = await accountMenu(page).boundingBox();
      expect(panelBox, `${width}px ${mode} panel`).not.toBeNull();
      expect((panelBox?.x ?? 0) >= 0).toBe(true);
      expect((panelBox?.x ?? 0) + (panelBox?.width ?? 0) <= width).toBe(true);
      await page.keyboard.press("Escape");
    }
  }
});

test("every account control keeps a 44 px touch target", async ({ page }) => {
  await openStory(page);
  await chip(page).click();
  // The pop animation scales the panel in; measure the settled layout.
  await expect
    .poll(() =>
      accountMenu(page).evaluate((element) =>
        element.getAnimations().every((animation) => animation.playState === "finished"),
      ),
    )
    .toBe(true);

  const heights = await page
    .locator(".hdr .chip:visible, .acct button:visible")
    .evaluateAll((controls) => controls.map((control) => control.getBoundingClientRect().height));

  expect(heights.length).toBe(3);
  for (const height of heights) {
    expect(height).toBeGreaterThanOrEqual(44);
  }
});

test("the connected header and account panel have no serious axe violations", async ({ page }) => {
  await openStory(page);

  for (const mode of ["default", "terminal"] as const) {
    await setMode(page, mode);
    await chip(page).click();
    await expect(accountMenu(page)).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations
      .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
      .map(
        (violation) =>
          `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
      );

    expect(serious, `axe violations in ${mode}`).toEqual([]);
    await page.keyboard.press("Escape");
  }
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the account panel does not animate", async ({ page }) => {
    await openStory(page);
    await chip(page).click();

    const animation = await accountMenu(page).evaluate((element) => {
      const style = getComputedStyle(element);
      return { name: style.animationName, duration: style.animationDuration };
    });

    expect(animation.name).toBe("none");
    expect(animation.duration).toBe("0s");
    await expect(accountMenu(page)).toBeVisible();
  });
});

/**
 * The development story above proves the components; this block drives the real
 * wagmi connection so the header receives the account through the provider and
 * a disconnect goes back through `WalletModeSync`.
 */
test.describe("a connected wallet through the real provider", () => {
  // The boot sequence and the panel animation are covered elsewhere; this is
  // about the account state, so skip both and assert the final state.
  test.use({ reducedMotion: "reduce" });

  test("the header shows the network, short address and an account menu", async ({ page }) => {
    await connectMockWallet(page);

    const trigger = chip(page);
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    await expect(trigger).toContainText(MOCK_SHORT_ADDRESS);
    await expect(page.locator(".hdr .connect .btn")).toHaveCount(0);

    await trigger.click();
    const menu = accountMenu(page);
    await expect(menu).toBeVisible();
    await expect(menu.getByText("network", { exact: true })).toBeVisible();
    // The chip drops the network name at the narrowest widths; the menu always
    // names the configured chain.
    await expect(menu.getByText("Chiliz Chain")).toBeVisible();
    await expect(menu.getByText(MOCK_SHORT_ADDRESS)).toBeVisible();
    await expect(menu.getByText("read-only", { exact: true })).toBeVisible();
  });

  test("the phone sheet shows the account and a disconnect restores the default page", async ({
    page,
  }) => {
    await connectMockWallet(page);
    const width = page.viewportSize()?.width ?? 1280;

    if (width <= 760) {
      // The phone sheet carries the same details as the desktop popover.
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "Menu" });
      await expect(sheet.getByText(MOCK_SHORT_ADDRESS)).toBeVisible();
      await expect(sheet.getByText("Chiliz Chain")).toBeVisible();
      await expect(sheet.getByText("read-only", { exact: true })).toBeVisible();

      await sheet.getByRole("button", { name: "Disconnect" }).click();
      await expect(page.locator("html")).toHaveAttribute("data-mode", "default");
      await expect(page.locator(".hdr .chip")).toHaveCount(0);

      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await expect(
        page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: "Connect wallet" }),
      ).toBeVisible();
      return;
    }

    await chip(page).click();
    await accountMenu(page).getByRole("button", { name: "Disconnect" }).click();

    await expect(page.locator("html")).toHaveAttribute("data-mode", "default");
    await expect(page.locator(".hdr .chip")).toHaveCount(0);
    await expect(page.locator(".hdr .connect .btn").filter({ visible: true })).toBeVisible();
  });

  test("Copy address copies the connected wallet's full address", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await connectMockWallet(page);
    await chip(page).click();

    await accountMenu(page).getByRole("button", { name: "Copy address" }).click();

    await expect(accountMenu(page).getByRole("button", { name: "Address copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(MOCK_ADDRESS);
  });
});
