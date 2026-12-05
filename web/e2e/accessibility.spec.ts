import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

const MODES = ["default", "terminal"] as const;
const LOCALES = ["en", "fr"] as const;
const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

const SECTION_IDS = [
  "experience",
  "expertise",
  "github",
  "education",
  "proof-of-visit",
  "contact",
] as const;

/** Content that must be readable in each personality, one example per block. */
const SECTION_CONTENT = {
  default: [
    ["#top", ".hero-default h1"],
    ["#top", ".hero-default .photo img"],
    ["#experience", ".xp-role h4"],
    ["#experience", ".bul li"],
    ["#expertise", ".skill h3"],
    ["#expertise", ".tags li"],
    ["#github", ".gh-top .btn"],
    ["#github", ".panel h3"],
    ["#github", ".repo"],
    ["#education", ".trio h3"],
    ["#education", ".plain li"],
    ["#proof-of-visit", ".pov-facts li"],
    ["#proof-of-visit", ".claim"],
    ["#contact", ".form"],
    ["#contact", "label"],
  ],
  terminal: [
    ["#top", ".t-name"],
    ["#top", ".t-photo img"],
    ["#experience", ".xp-role h4"],
    ["#experience", ".bul li"],
    ["#expertise", ".skill h3"],
    ["#expertise", ".tags li"],
    ["#github", ".gh-top .btn"],
    ["#github", ".panel h3"],
    ["#github", ".repo"],
    ["#education", ".trio h3"],
    ["#education", ".plain li"],
    ["#proof-of-visit", ".pov-facts li"],
    ["#proof-of-visit", ".claim"],
    ["#contact", ".form"],
    ["#contact", "label"],
    ...["#experience", "#expertise", "#github", "#education", "#proof-of-visit", "#contact"].map(
      (section) => [section, ".sec-h .tcmd"],
    ),
  ],
} as const;

const TYPED_COMMANDS = [
  "#experience",
  "#expertise",
  "#github",
  "#education",
  "#proof-of-visit",
  "#contact",
] as const;

async function setMode(page: Page, mode: (typeof MODES)[number]) {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

/** Focused element facts, read from the page after a key press. */
async function focused(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element) {
      return null;
    }

    return {
      tag: element.tagName,
      id: element.id,
      name: element.getAttribute("name"),
      href: element.getAttribute("href"),
      text: (element.textContent ?? "").trim(),
      inHeader: element.closest("header") !== null,
      section: element.closest("section")?.id ?? null,
    };
  });
}

/**
 * Let the personality transition finish, then walk the page so every
 * scroll-driven reveal reaches its final state. Axe then audits settled content
 * instead of a heading caught halfway through its wipe.
 */
async function settleAnimations(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.getAnimations().filter((animation) => {
            const iterations = animation.effect?.getTiming().iterations;
            return (
              animation.timeline instanceof DocumentTimeline &&
              animation.playState === "running" &&
              // The terminal carets blink forever; only wait for finite transitions.
              iterations !== Number.POSITIVE_INFINITY
            );
          }).length,
      ),
    )
    .toBe(0);

  await page.evaluate(async () => {
    const step = window.innerHeight * 0.7;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
}

/** Press Tab until the focus lands on the given element (or fail the test). */
async function tabTo(page: Page, selector: string, limit = 30) {
  for (let press = 0; press < limit; press += 1) {
    await page.keyboard.press("Tab");
    if (
      await page.evaluate(
        (target) => document.activeElement === document.querySelector(target),
        selector,
      )
    ) {
      return;
    }
  }

  throw new Error(`Tab never reached ${selector}`);
}

test.describe("accessibility scan", () => {
  for (const locale of LOCALES) {
    for (const mode of MODES) {
      test(`${locale} ${mode} has no serious or critical axe violations`, async ({ page }) => {
        await page.goto(`/${locale}`);
        await waitForHydration(page);
        if (mode === "terminal") {
          await setMode(page, mode);
        }
        await settleAnimations(page);

        const results = await new AxeBuilder({ page }).analyze();
        const serious = results.violations
          .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
          .map(
            (violation) =>
              `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
          );

        expect(serious, `axe violations in ${locale}/${mode}`).toEqual([]);
      });
    }
  }

  test("renders no email address or phone number", async ({ page }) => {
    for (const locale of LOCALES) {
      await page.goto(`/${locale}`);
      // Next serializes the message payload into <script> tags; those are not
      // rendered text, and the input placeholder is an attribute, not text.
      const text = await page.evaluate(() => {
        const body = document.body.cloneNode(true) as HTMLElement;
        for (const script of body.querySelectorAll("script, style, noscript")) {
          script.remove();
        }
        return body.textContent ?? "";
      });

      expect(text, locale).not.toMatch(EMAIL_PATTERN);
      expect(text, locale).not.toMatch(PHONE_PATTERN);
    }
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  for (const locale of LOCALES) {
    for (const mode of MODES) {
      test(`shows every section's final content (${locale}, ${mode})`, async ({ page }) => {
        await page.goto(`/${locale}`);
        await waitForHydration(page);
        if (mode === "terminal") {
          await setMode(page, mode);
        }

        // Every scroll-driven animation is off, so the browser has no animation
        // or transition left to run in either personality.
        await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);

        for (const id of ["top", ...SECTION_IDS]) {
          await expect(page.locator(`main #${id}`), id).toBeVisible();
        }

        for (const [section, selector] of SECTION_CONTENT[mode]) {
          await expect(
            page.locator(`${section} ${selector}`).first(),
            `${section} ${selector}`,
          ).toBeVisible();
        }

        // Type-cmd starts at max-width: 0; the final state shows the whole command.
        if (mode === "terminal") {
          for (const section of TYPED_COMMANDS) {
            const command = page.locator(`${section} .sec-h .tcmd`);
            await expect(command, section).toBeVisible();
            await expect(command, section).toHaveText(/^(?:cd ~\/|\.\/contact)/);
            expect(
              await command.evaluate((element) => getComputedStyle(element).maxWidth),
              section,
            ).toBe("none");
          }

          // The travelling dot is hidden rather than frozen mid-rail.
          expect(
            await page.evaluate(
              () => getComputedStyle(document.querySelector(".xp-now") as HTMLElement).display,
            ),
          ).toBe("none");
        }
      });
    }
  }
});

for (const mode of MODES) {
  test(`every interactive control keeps a 44 px hit target (${mode})`, async ({ page }) => {
    await page.goto("/en");
    await waitForHydration(page);
    if (mode === "terminal") {
      await setMode(page, mode);
    }

    // Phone: the menu sheet holds more controls; measure them too.
    const menuButton = page.getByRole("button", { name: "Menu" });
    if (await menuButton.isVisible()) {
      await menuButton.click();
    }

    const small = await page.evaluate(() => {
      const controls = Array.from(
        document.querySelectorAll<HTMLElement>(
          'a[href], button, input:not([type="radio"]):not([type="hidden"]), textarea, select',
        ),
      );

      return controls
        .filter((control) => {
          const style = getComputedStyle(control);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            control.getClientRects().length === 0 ||
            control.closest('[aria-hidden="true"]') !== null
          ) {
            return false;
          }

          const rect = control.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
        })
        .map((control) => {
          const rect = control.getBoundingClientRect();
          return `${control.tagName.toLowerCase()} "${(control.textContent ?? "").trim().slice(0, 24)}" ${Math.round(rect.width)}×${Math.round(rect.height)}`;
        });
    });

    expect(small).toEqual([]);
  });
}

test("the skip link moves focus to the main content", async ({ page }) => {
  // The link is server-rendered and works before hydration; waiting for the
  // header here would move the sequential-focus start into the menu sheet.
  await page.goto("/en");

  await page.keyboard.press("Tab");
  const skipLink = page.locator(".skip-link");
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeVisible();

  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
  expect(new URL(page.url()).hash).toBe("#main");
});

test("the keyboard reaches the header and every section link", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  // waitForHydration opens and closes the phone sheet, which leaves the browser's
  // sequential-focus start inside the header; walk back to the brand from there.
  await tabTo(page, ".brand");
  await expect(page.locator(".brand")).toBeFocused();

  const menuButton = page.getByRole("button", { name: "Menu" });
  const hrefs: string[] = [];

  if (await menuButton.isVisible()) {
    // Phone: the section links live in the menu sheet the button opens.
    await tabTo(page, ".menu-btn");
    await expect(menuButton).toBeFocused();
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog", { name: "Menu" });
    await expect(dialog).toBeVisible();

    const links = dialog.locator(".sheet-nav a");
    for (let index = 0; index < (await links.count()); index += 1) {
      if (index > 0) {
        await page.keyboard.press("Tab");
      }
      await expect(links.nth(index)).toBeFocused();
      hrefs.push((await links.nth(index).getAttribute("href")) ?? "");
    }

    // Enter follows the focused link; the sheet closes behind it.
    await page.keyboard.press("Enter");
  } else {
    // Desktop: the six section links follow the brand in the header.
    for (let index = 0; index < SECTION_IDS.length; index += 1) {
      await page.keyboard.press("Tab");
      const current = await focused(page);
      if (current?.inHeader !== true || current.tag !== "A") {
        throw new Error(`Tab ${index + 1} left the header: ${JSON.stringify(current)}`);
      }
      await expect(page.locator(".hdr .nav a").nth(index)).toBeFocused();
      hrefs.push((await page.locator(".hdr .nav a").nth(index).getAttribute("href")) ?? "");
    }

    await page.keyboard.press("Enter");
  }

  // One keyboard-reachable link per section, in page order.
  const sectionHrefs = await page.evaluate(() =>
    Array.from(document.querySelectorAll("main section[id]"))
      .map((section) => `#${section.id}`)
      .filter((href) => href !== "#top"),
  );
  expect(hrefs).toEqual(sectionHrefs);

  expect(new URL(page.url()).hash).toBe("#contact");
  await expect(page.locator("#contact")).toBeVisible();
});

test("the keyboard reaches and operates the whole contact form", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  await tabTo(page, 'input[name="name"]');

  const name = page.locator('input[name="name"]');
  const email = page.locator('input[name="email"]');
  const message = page.locator('textarea[name="message"]');
  const send = page.locator('.form button[type="submit"]');

  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleName("Name");
  await expect(email).toHaveAccessibleName("Email");
  await expect(message).toHaveAccessibleName("Message");
  await expect(send).toHaveAccessibleName("Send message");

  await page.keyboard.press("Tab");
  await expect(email).toBeFocused();
  await page.keyboard.press("Tab");

  const radios = page.locator('input[name="reason"]');
  await expect(radios).toHaveCount(3);
  await expect(radios.first()).toBeFocused();
  await expect(radios.first()).toHaveAccessibleName("Job opportunity");
  await page.keyboard.press("ArrowRight");
  await expect(radios.nth(1)).toBeFocused();
  await expect(radios.nth(1)).toBeChecked();

  await page.keyboard.press("Tab");
  await expect(message).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(send).toBeFocused();

  // Nothing in the walk-through needed a mouse.
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BUTTON");
});
