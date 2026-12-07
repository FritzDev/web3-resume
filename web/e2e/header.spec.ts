import { expect, type Page, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

const SECTION_IDS = [
  "experience",
  "expertise",
  "github",
  "education",
  "proof-of-visit",
  "contact",
] as const;

async function sectionNavigation(page: Page) {
  const menu = page.getByRole("button", { name: "Menu" });

  if (await menu.isVisible()) {
    if ((await menu.getAttribute("aria-expanded")) !== "true") {
      await menu.click();
    }
  }

  return page.getByRole("navigation", { name: "Sections" });
}

async function switchLanguage(page: Page, code: "EN" | "FR") {
  const desktopToggle = page.locator(".hdr .lang.only-desk");

  if (await desktopToggle.isVisible()) {
    await desktopToggle.getByRole("button", { name: code }).click();
    return;
  }

  await page.getByRole("button", { name: "Menu" }).click();
  await page
    .getByRole("dialog", { name: "Menu" })
    .getByRole("group", { name: "Language" })
    .getByRole("button", { name: code })
    .click();
}

async function isPhone(page: Page) {
  return (page.viewportSize()?.width ?? 0) <= 760;
}

/**
 * Add stand-ins for the sections this milestone has not built yet, with the real
 * ids and heights. They must sit in navigation order like the real sections do:
 * appending them would put `#github` after a built `#education`, and the header
 * then highlights the wrong link for the reading line.
 */
async function addPlaceholderSections(
  page: Page,
  ids: readonly string[],
  heights: readonly string[],
) {
  await page.evaluate(
    ({ ids, heights }) => {
      const main = document.querySelector("main");
      if (!main) {
        throw new Error("missing main");
      }

      ids.forEach((id, index) => {
        if (document.getElementById(id)) {
          return;
        }

        const section = document.createElement("section");
        section.id = id;
        section.style.height = heights[index] ?? "70vh";
        section.textContent = id;

        const next = ids
          .slice(index + 1)
          .map((later) => document.getElementById(later))
          .find((element) => element !== null);

        main.insertBefore(section, next ?? null);
      });
    },
    { ids, heights },
  );
}

test("header links to the six stable section ids", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);
  const nav = await sectionNavigation(page);

  await expect(page.locator("#top")).toHaveCount(1);
  await expect(page.locator(".brand")).toHaveAttribute("href", "#top");
  await expect(nav.getByRole("link")).toHaveCount(6);
  expect(
    await nav
      .getByRole("link")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
  ).toEqual(SECTION_IDS.map((id) => `#${id}`));
});

test("language toggle keeps the section being read", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);
  const nav = await sectionNavigation(page);

  // Sections arrive milestone by milestone; stand in only for the ones that
  // are not on the page yet, with the real ids, so the toggle follows the
  // reading position.
  await addPlaceholderSections(
    page,
    SECTION_IDS,
    SECTION_IDS.map(() => "70vh"),
  );

  await nav.getByRole("link", { name: "Contact", exact: true }).click();
  expect(new URL(page.url()).hash).toBe("#contact");
  // Wait for the reading line to move before switching languages.
  await expect(page.locator('.nav a[href="#contact"]')).toHaveAttribute("aria-current", "location");

  await switchLanguage(page, "FR");

  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  const url = new URL(page.url());
  expect(url.pathname).toBe("/fr");
  expect(url.hash).toBe("#contact");
});

test("French copy comes from the message files", async ({ page }) => {
  await page.goto("/fr");
  await waitForHydration(page);
  const nav = await sectionNavigation(page);

  await expect(
    page
      .locator(".hdr")
      .getByRole("button", { name: "Connecter un wallet" })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Lecture seule : lit uniquement votre adresse").filter({ visible: true }),
  ).toBeVisible();
  await expect(nav.getByRole("link").first()).toHaveAccessibleName("Expérience");
});

test("active section follows the reading line", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  // The sections still missing from the page get stand-ins with the real ids
  // and heights, so this header test can scroll the actual layout.
  await addPlaceholderSections(
    page,
    SECTION_IDS,
    SECTION_IDS.map(() => "70vh"),
  );

  await page.evaluate(() => {
    const github = document.getElementById("github");
    if (github) {
      window.scrollTo(0, github.getBoundingClientRect().top + window.scrollY);
    }
  });
  await expect(page.locator('.nav a[href="#github"]')).toHaveAttribute("aria-current", "location");

  await page.evaluate(() => {
    const contact = document.getElementById("contact");
    if (contact) {
      window.scrollTo(0, contact.getBoundingClientRect().top + window.scrollY);
    }
  });
  await expect(page.locator('.nav a[href="#contact"]')).toHaveAttribute("aria-current", "location");
  expect(await page.locator('.nav a[href="#github"]').getAttribute("aria-current")).toBeNull();
});

test("a short last section keeps the link the visitor followed", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  // Short last sections cannot reach the reading line: clicking one leaves the
  // page near its bottom with both the target and Contact on screen. The footer
  // sits after Contact, so scroll to the end as a reader reaching the page bottom.
  await addPlaceholderSections(
    page,
    SECTION_IDS,
    SECTION_IDS.map((_, index) => (index >= SECTION_IDS.length - 2 ? "18vh" : "60vh")),
  );

  // The contact section is real now and its form makes it tall. Shrink it in
  // this header case so the page still ends with two short sections: that is
  // the geometry this test is about, not the form's height.
  await page.evaluate(() => {
    const last = document.getElementById("contact");
    if (last) {
      last.style.height = "18vh";
      last.style.overflow = "hidden";
    }

    // The footer is one column on a phone and its copy can fill the whole
    // viewport. Left at full height it pushes the followed section above the
    // screen at the page bottom, where the scrollspy then (rightly) shows the
    // last section. Keep the footer short so the geometry under test holds.
    const footer = document.querySelector("footer");
    if (footer instanceof HTMLElement) {
      footer.style.height = "12vh";
      footer.style.overflow = "hidden";
    }
  });

  const nav = await sectionNavigation(page);
  await nav.getByRole("link", { name: "Proof of Visit", exact: true }).click();

  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });

  expect(new URL(page.url()).hash).toBe("#proof-of-visit");
  await expect(page.locator('.nav a[href="#proof-of-visit"]')).toHaveAttribute(
    "aria-current",
    "location",
  );
  await expect(page.locator('.nav a[href="#contact"]')).not.toHaveAttribute(
    "aria-current",
    "location",
  );
});

test("phone menu traps focus, closes on Escape and restores focus", async ({ page }) => {
  test.skip(!(await isPhone(page)), "phone layout only");

  await page.goto("/en");
  await waitForHydration(page);
  const menuButton = page.getByRole("button", { name: "Menu" });
  await menuButton.click();

  const dialog = page.getByRole("dialog", { name: "Menu" });
  const firstLink = dialog.locator(".sheet-nav a").first();
  const lastControl = dialog.getByRole("button", { name: "Connect wallet" });

  await expect(dialog).toBeVisible();
  await expect(firstLink).toBeFocused();

  await page.keyboard.press("Shift+Tab");
  await expect(lastControl).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(firstLink).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(menuButton).toBeFocused();
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
});

test("the tablet layout keeps one language toggle with the sheet open", async ({ page }) => {
  // Between the phone and desktop breakpoints the menu button and the header
  // toggle are both live; the sheet must not repeat the toggle there.
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/en");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Menu" }).click();

  await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
  await expect(page.locator(".hdr .lang.only-desk")).toBeVisible();
  await expect(page.locator(".sheet-row")).toBeHidden();
  await expect(page.getByRole("group", { name: "Language" })).toHaveCount(1);
});

test("the phone sheet scrolls in phone landscape", async ({ page }) => {
  test.skip(!(await isPhone(page)), "phone layout only");

  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto("/en");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Menu" }).click();

  const connect = page
    .getByRole("dialog", { name: "Menu" })
    .getByRole("button", { name: "Connect wallet" });
  await connect.scrollIntoViewIfNeeded();

  const box = await connect.boundingBox();
  expect(box).not.toBeNull();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(375);
});

test("header switches to the terminal personality from data-mode alone", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  await expect(page.locator(".brand .d-only")).toBeVisible();
  await expect(page.locator(".brand .t-only")).toBeHidden();

  await page.locator("html").evaluate((element) => {
    element.setAttribute("data-mode", "terminal");
  });

  await expect(page.locator(".brand .t-only")).toBeVisible();
  await expect(page.locator(".brand .t-only")).toHaveText("fg@resume:~$");
  await expect(page.locator(".brand .d-only")).toBeHidden();
  await expect(page.locator(".brand .ps")).toHaveCSS("color", "rgb(74, 222, 128)");
});

test("every header control keeps a 44 px touch target", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);
  const menu = page.getByRole("button", { name: "Menu" });
  if (await menu.isVisible()) {
    await menu.click();
  }

  const heights = await page
    .locator("header a:visible, header button:visible")
    .evaluateAll((controls) => controls.map((control) => control.getBoundingClientRect().height));

  expect(heights.length).toBeGreaterThan(0);
  for (const height of heights) {
    expect(height).toBeGreaterThanOrEqual(44);
  }
});

test("header fits a 360 px phone in both personalities", async ({ page }) => {
  test.skip(!(await isPhone(page)), "phone layout only");

  for (const mode of ["default", "terminal"] as const) {
    await page.goto(`/fr`);
    await waitForHydration(page);
    await page.locator("html").evaluate((element, value) => {
      element.setAttribute("data-mode", value);
    }, mode);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${mode} mode`).toBeLessThanOrEqual(0);
  }
});

test.describe("header contrast", () => {
  // A person switching personality sees the header's colours transition, so a
  // colour read right after `data-mode` changes can be mid-way (the primary
  // button passes through 1.7:1 and landed on 3.58:1 on a loaded runner).
  // Contrast is a property of the settled state: remove the transition and
  // measure the final colours of both personalities.
  test.use({ reducedMotion: "reduce" });

  test("header text keeps 4.5:1 contrast in both personalities", async ({ page }) => {
    await page.goto("/en");
    await waitForHydration(page);

    const ratios = () =>
      page.evaluate(() => {
        const parse = (color: string): [number, number, number] | null => {
          const parts = color.match(/[\d.]+/g);
          if (!parts || parts.length < 3) return null;
          return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
        };
        const luminance = ([red, green, blue]: [number, number, number]): number => {
          const channel = (value: number) => {
            const scaled = value / 255;
            return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
        };
        const contrast = (
          foreground: [number, number, number],
          background: [number, number, number],
        ) => {
          const [light, dark] = [luminance(foreground), luminance(background)].sort(
            (a, b) => b - a,
          ) as [number, number];
          return (light + 0.05) / (dark + 0.05);
        };

        const bodyBackground = parse(getComputedStyle(document.body).backgroundColor);
        if (!bodyBackground) throw new Error("cannot parse body background");

        const controls = Array.from(
          document.querySelectorAll<HTMLElement>("header a, header p, header button"),
        ).filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && element.textContent?.trim() !== "";
        });

        return controls.map((element) => {
          const own = parse(getComputedStyle(element).backgroundColor);
          const ownAlpha = getComputedStyle(element).backgroundColor.match(/[\d.]+/g);
          const background =
            own && ownAlpha && Number(ownAlpha[3] ?? "1") > 0.5 ? own : bodyBackground;
          const foreground = parse(getComputedStyle(element).color);
          if (!foreground) throw new Error(`cannot parse colour of ${element.className}`);
          return { name: element.textContent, ratio: contrast(foreground, background) };
        });
      });

    for (const { name, ratio } of await ratios()) {
      expect(ratio, name ?? "header text").toBeGreaterThanOrEqual(4.5);
    }

    await page.locator("html").evaluate((element) => {
      element.setAttribute("data-mode", "terminal");
    });

    for (const { name, ratio } of await ratios()) {
      expect(ratio, name ?? "header text").toBeGreaterThanOrEqual(4.5);
    }
  });
});

test("reduced motion removes header animations and transitions", async ({ page }) => {
  test.skip(!(await isPhone(page)), "the animated sheet is the phone menu");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/en");
  await waitForHydration(page);
  await page.getByRole("button", { name: "Menu" }).click();

  const motion = await page.evaluate(() => {
    const sheet = document.querySelector(".sheet") as HTMLElement;
    const link = document.querySelector(".sheet-nav a") as HTMLElement;
    return {
      sheetAnimation: getComputedStyle(sheet).animationName,
      sheetDuration: getComputedStyle(sheet).animationDuration,
      linkTransition: getComputedStyle(link).transitionDuration,
    };
  });

  expect(motion.sheetAnimation).toBe("none");
  expect(motion.sheetDuration).toBe("0s");
  expect(motion.linkTransition).toBe("0s");
});
