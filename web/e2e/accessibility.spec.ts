import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { EMAIL_PATTERN, findPhoneNumber } from "../src/lib/pii";
import { waitForHydration } from "./helpers";

const MODES = ["default", "terminal"] as const;
const LOCALES = ["en", "fr"] as const;

/**
 * Why axe can report colour contrast as "incomplete" without a verdict, after
 * the decorative pseudo-elements are hidden for the scan. None of these is
 * text hidden from a person: sticky chrome partially covering a header link
 * (`elmPartiallyObscured`), an element axe thinks overlaps its neighbour
 * (`elmPartiallyObscuring`), the aria-hidden arrow glyphs (`nonBmp`), an empty
 * textarea (`emptyValue`), and fixed or decorative boxes axe believes cover
 * the contact form (`bgOverlap`). The colours of the text among them are
 * computed directly by `contrastFailures` below.
 */
const AXE_CONTRAST_LIMITS = new Set([
  "elmPartiallyObscured",
  "elmPartiallyObscuring",
  "nonBmp",
  "emptyValue",
  "bgOverlap",
]);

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

/**
 * Contrast of each selector against the first opaque background, computed here
 * for the elements axe cannot sample (a decorative overlay or sticky chrome in
 * its way). Returns one message per element under 4.5:1.
 */
async function contrastFailures(page: Page, selectors: string[]) {
  return page.evaluate((targets) => {
    type Rgb = [number, number, number];

    const parse = (color: string): Rgb | null => {
      const parts = color.match(/[\d.]+/g);
      if (!parts || parts.length < 3) {
        return null;
      }
      // color(srgb ...) reports channels in 0..1, rgb()/rgba() in 0..255.
      const scale = color.startsWith("color(") ? 255 : 1;
      return [
        Number(parts[0] ?? 0) * scale,
        Number(parts[1] ?? 0) * scale,
        Number(parts[2] ?? 0) * scale,
      ];
    };
    const luminance = ([red, green, blue]: Rgb): number => {
      const channel = (value: number) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
    };
    const ratio = (foreground: Rgb, background: Rgb) => {
      const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
        (a, b) => b - a,
      ) as [number, number];
      return (lighter + 0.05) / (darker + 0.05);
    };

    const failures: string[] = [];

    for (const selector of targets) {
      const element = document.querySelector(selector);
      if (!(element instanceof HTMLElement)) {
        continue;
      }

      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") {
        continue;
      }

      const foreground = parse(style.color);
      let node: Element | null = element;
      let background: Rgb | null = null;
      while (node && !background) {
        const color = getComputedStyle(node).backgroundColor;
        if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") {
          background = parse(color);
        }
        node = node.parentElement;
      }

      if (!foreground || !background) {
        failures.push(`${selector}: cannot resolve the colours`);
        continue;
      }

      const value = ratio(foreground, background);
      if (value < 4.5) {
        failures.push(`${selector}: ${value.toFixed(2)}:1`);
      }
    }

    return failures;
  }, selectors);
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

        // axe cannot sample contrast through a pseudo-element (the terminal
        // scanline overlay, the experience rail, the bullet markers) and
        // reports the text as "incomplete" instead. Hide the decorative
        // pseudo-elements for the scan so it measures the real colours; the
        // targeted contrast test in sections.spec.ts covers the settled text.
        await page.addStyleTag({ content: "*::before, *::after { content: none !important; }" });

        const results = await new AxeBuilder({ page }).analyze();
        const serious = results.violations
          .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
          .map(
            (violation) =>
              `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
          );

        expect(serious, `axe violations in ${locale}/${mode}`).toEqual([]);

        // With the pseudo-elements out of the way, contrast axe still cannot
        // decide must be one of the known sampling limits above, not a new gap.
        const contrastGaps = results.incomplete
          .filter((entry) => entry.id === "color-contrast")
          .flatMap((entry) => entry.nodes);

        const reasonOf = (node: (typeof contrastGaps)[number]) =>
          String((node.any[0]?.data as { messageKey?: string } | undefined)?.messageKey ?? "");

        const unverified = contrastGaps
          .filter((node) => !AXE_CONTRAST_LIMITS.has(reasonOf(node)))
          .map(
            (node) =>
              `${node.target.join(" ")}: ${node.any.map((check) => check.message).join("; ")}`,
          );

        expect(unverified, `axe could not verify contrast in ${locale}/${mode}`).toEqual([]);

        // The limits above are only acceptable if the colours are checked
        // directly: no silent pass for text axe could not sample.
        const measured = contrastGaps
          .filter((node) => !["nonBmp", "emptyValue"].includes(reasonOf(node)))
          .map(
            (node) =>
              node.target.filter((part): part is string => typeof part === "string").at(-1) ?? "",
          )
          .filter(Boolean);
        const lowContrast = await contrastFailures(page, measured);

        expect(lowContrast, `low contrast in ${locale}/${mode}`).toEqual([]);
      });
    }
  }

  test("renders no email address or phone number", async ({ page }) => {
    for (const path of [
      "/en",
      "/fr",
      "/en/privacy",
      "/fr/privacy",
      "/en/legal",
      "/fr/legal",
      "/en/no-such-page",
    ]) {
      await page.goto(path);

      // Visible text, checked separately from the head and JSON-LD so a
      // mailto:/tel: link or a structured-data address cannot hide there.
      const content = await page.evaluate(() => {
        // Next serializes the message payload into <script> tags; those are not
        // rendered text, and the input placeholder is an attribute, not text.
        const body = document.body.cloneNode(true) as HTMLElement;
        for (const script of body.querySelectorAll("script, style, noscript")) {
          script.remove();
        }

        const metadata = [
          document.title,
          ...Array.from(
            document.querySelectorAll("meta[content]"),
            (meta) => meta.getAttribute("content") ?? "",
          ),
          ...Array.from(
            document.querySelectorAll('script[type="application/ld+json"]'),
            (script) => script.textContent ?? "",
          ),
        ].join("\n");

        return {
          text: body.textContent ?? "",
          metadata,
          links: Array.from(
            document.querySelectorAll(
              'a[href^="mailto:"], a[href^="tel:"], link[href^="mailto:"], link[href^="tel:"]',
            ),
            (element) => element.getAttribute("href") ?? "",
          ),
        };
      });

      expect(content.links, `${path} contact links`).toEqual([]);
      expect(content.text, path).not.toMatch(EMAIL_PATTERN);
      expect(content.metadata, `${path} metadata`).not.toMatch(EMAIL_PATTERN);
      expect(findPhoneNumber(content.text), path).toBeNull();
      expect(findPhoneNumber(content.metadata), `${path} metadata`).toBeNull();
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

    // The skip link is off-screen unless it holds focus; measure it in its
    // focused state, the way a keyboard visitor meets it.
    await page.locator(".skip-link").focus();

    const small = await page.evaluate(() => {
      const controls = Array.from(
        document.querySelectorAll<HTMLElement>(
          // A radio's label is the visible target, since the input itself is a
          // hidden 1 px box.
          'a[href], button, [role="button"], summary, input:not([type="radio"]):not([type="hidden"]), textarea, select, .reason label',
        ),
      );

      return controls
        .filter((control) => {
          const style = getComputedStyle(control);
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            control.getClientRects().length === 0 ||
            // The only exception: the honeypot is deliberately hidden from
            // people and assistive technology. Any other hidden control would
            // be a real unfocusable target and is measured here.
            control.matches(".honeypot input")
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

for (const path of ["/en", "/en/dev/pov-states"]) {
  test(`the skip link moves focus to the main content (${path})`, async ({ page }) => {
    // The link is server-rendered and works before hydration; waiting for the
    // header here would move the sequential-focus start into the menu sheet.
    await page.goto(path);

    await page.keyboard.press("Tab");
    const skipLink = page.locator(".skip-link");
    await expect(skipLink).toBeFocused();
    // toBeVisible() accepts a translated-off element; the link must be on screen.
    await expect(skipLink).toBeInViewport();

    await page.keyboard.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
    expect(new URL(page.url()).hash).toBe("#main");

    // A page-sized main is not a control: no focus ring around the whole page.
    const outline = await page.locator("#main").evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: style.outlineWidth };
    });
    expect(outline.style).toBe("none");
  });
}

test("the skip link is visible when focused programmatically", async ({ page }) => {
  await page.goto("/en");

  // A pointer interaction first: a programmatic focus then does not match
  // :focus-visible, which is exactly the state the :focus rule has to cover.
  await page.mouse.click(5, 400);

  const skipLink = page.locator(".skip-link");
  await skipLink.focus();
  expect(await skipLink.evaluate((element) => element.matches(":focus-visible"))).toBe(false);
  await expect(skipLink).toBeInViewport();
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

  // The budget follows the page: every control added above the form would
  // otherwise eat into a fixed limit and fail this test from a new feature.
  const beforeForm = await page.evaluate(() => {
    const target = document.querySelector('input[name="name"]');
    const focusables = Array.from(
      document.querySelectorAll(
        'a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])',
      ),
    );
    return Math.max(focusables.indexOf(target as Element), 0);
  });
  await tabTo(page, 'input[name="name"]', beforeForm + 1);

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
