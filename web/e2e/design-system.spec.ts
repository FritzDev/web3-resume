import { expect, type Page, test } from "@playwright/test";

const PALETTE = {
  default: {
    background: "rgb(246, 244, 238)",
    text: "rgb(29, 36, 31)",
    accent: "rgb(31, 107, 74)",
  },
  terminal: {
    background: "rgb(10, 15, 12)",
    text: "rgb(227, 242, 232)",
    accent: "rgb(74, 222, 128)",
  },
} as const;

const ACCENTS = "François Éàçèùœ";

async function setMode(page: Page, mode: "default" | "terminal") {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

async function palette(page: Page) {
  return page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const button = getComputedStyle(document.querySelector(".btn") as HTMLElement);
    const title = getComputedStyle(document.querySelector(".hero h1") as HTMLElement);
    const eyebrow = getComputedStyle(document.querySelector(".eyebrow") as HTMLElement);

    return {
      background: body.backgroundColor,
      text: body.color,
      accent: eyebrow.color,
      buttonRadius: button.borderRadius,
      displayFont: title.fontFamily.toLowerCase(),
      bodyFont: body.fontFamily.toLowerCase(),
    };
  });
}

test("default personality uses the editorial palette, fonts and corners", async ({ page }) => {
  await page.goto("/");
  const styles = await palette(page);

  expect(styles.background).toBe(PALETTE.default.background);
  expect(styles.text).toBe(PALETTE.default.text);
  expect(styles.accent).toBe(PALETTE.default.accent);
  expect(styles.buttonRadius).toBe("999px");
  expect(styles.displayFont).toContain("newsreader");
  expect(styles.bodyFont).toContain("inter");
});

test("terminal personality switches palette, fonts and corners", async ({ page }) => {
  await page.goto("/");
  await setMode(page, "terminal");
  const styles = await palette(page);

  expect(styles.background).toBe(PALETTE.terminal.background);
  expect(styles.text).toBe(PALETTE.terminal.text);
  expect(styles.accent).toBe(PALETTE.terminal.accent);
  expect(styles.buttonRadius).toBe("3px");
  expect(styles.displayFont).toContain("jetbrains");
  expect(styles.bodyFont).toContain("jetbrains");

  const scanlines = await page.evaluate(
    () => getComputedStyle(document.body, "::after").backgroundImage,
  );
  expect(scanlines).toContain("repeating-linear-gradient");

  // `.t-name` must win over `.hero h1`: the terminal name is mono bold, not the editorial rule.
  const terminalName = await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector(".hero .t-name") as HTMLElement);
    return { family: style.fontFamily.toLowerCase(), weight: style.fontWeight };
  });
  expect(terminalName.family).toContain("jetbrains");
  expect(terminalName.weight).toBe("700");
});

test("the dev-only personality toggle is absent from a production build", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByTestId("dev-mode-toggle")).toHaveCount(0);
});

test("French accents resolve in the three self-hosted families", async ({ page }) => {
  await page.goto("/");

  const loaded = await page.evaluate(async (accents) => {
    await document.fonts.ready;

    const familyOf = (selector: string) => {
      const family = getComputedStyle(document.querySelector(selector) as HTMLElement).fontFamily;
      return (family.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "");
    };

    const families = {
      display: familyOf(".hero h1"),
      body: familyOf("body"),
      // The terminal layout is in the DOM in default mode and `.t-name` sets --font-mono,
      // so the mono family resolves without switching personality.
      mono: familyOf(".t-name"),
    };

    const counts: Record<string, number> = {};

    for (const [key, family] of Object.entries(families)) {
      counts[key] = (await document.fonts.load(`16px "${family}"`, accents)).length;
    }

    return { families, counts };
  }, ACCENTS);

  // Without the cascade fix `.t-name` lost to `.hero h1` and this read Newsreader.
  expect(loaded.families.mono.toLowerCase()).toContain("jetbrains");

  for (const key of ["display", "body", "mono"]) {
    expect(loaded.families[key as keyof typeof loaded.families]).not.toBe("");
    expect(loaded.counts[key]).toBeGreaterThan(0);
  }
});

test("reduced motion shows the final state without animating", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  const state = await page.evaluate(() => {
    const image = getComputedStyle(
      document.querySelector(".hero-default .photo img") as HTMLElement,
    );
    const caret = getComputedStyle(document.querySelector(".caret") as HTMLElement);

    return {
      imageAnimation: image.animationName,
      imageTransform: image.transform,
      caretAnimation: caret.animationName,
      caretOpacity: caret.opacity,
    };
  });

  expect(state.imageAnimation).toBe("none");
  expect(state.imageTransform).toBe("none");
  expect(state.caretAnimation).toBe("none");
  expect(state.caretOpacity).toBe("1");
});

for (const mode of ["default", "terminal"] as const) {
  test(`the hero actions keep a 44 px touch target (${mode})`, async ({ page }) => {
    await page.goto("/");
    if (mode === "terminal") {
      await setMode(page, mode);
    }

    const links = page.locator(`.hero-${mode} .cta .btn:visible`);
    expect(await links.count()).toBe(2);

    for (let index = 0; index < (await links.count()); index += 1) {
      const box = await links.nth(index).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test(`the hero actions stay inside the hero content box (${mode})`, async ({ page }) => {
    await page.goto("/");
    if (mode === "terminal") {
      await setMode(page, mode);
    }

    const content = await page.evaluate(() => {
      const wrap = document.querySelector(".hero .wrap") as HTMLElement;
      const style = getComputedStyle(wrap);
      const rect = wrap.getBoundingClientRect();
      const left = rect.left + wrap.clientLeft + Number.parseFloat(style.paddingLeft);
      const right =
        rect.left + wrap.clientLeft + wrap.clientWidth - Number.parseFloat(style.paddingRight);

      return { left, right };
    });

    const links = page.locator(`.hero-${mode} .cta .btn:visible`);

    for (let index = 0; index < (await links.count()); index += 1) {
      const box = await links.nth(index).boundingBox();
      expect(box).not.toBeNull();
      // Terminal mono is wider: a nowrap label used to spill into the page padding at 360 px.
      expect(box?.x ?? 0).toBeGreaterThanOrEqual(content.left - 0.5);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(content.right + 0.5);
    }
  });
}

test("the hero title follows the type tokens in both personalities", async ({ page }) => {
  await page.goto("/");

  const titleSize = () =>
    page.evaluate(() =>
      Number.parseFloat(
        getComputedStyle(document.querySelector(".hero h1") as HTMLElement).fontSize,
      ),
    );

  const editorial = await titleSize();
  await setMode(page, "terminal");
  const terminal = await titleSize();

  // --fs-hero is smaller in the terminal token block; a hard-coded clamp would ignore it.
  expect(terminal).toBeLessThan(editorial);
});
