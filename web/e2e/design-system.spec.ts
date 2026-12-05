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
    const card = getComputedStyle(document.querySelector(".placeholder-card") as HTMLElement);
    const title = getComputedStyle(document.querySelector(".placeholder-title") as HTMLElement);
    const eyebrow = getComputedStyle(document.querySelector(".placeholder-eyebrow") as HTMLElement);

    return {
      background: body.backgroundColor,
      text: body.color,
      accent: eyebrow.color,
      cardRadius: card.borderRadius,
      displayFont: title.fontFamily.toLowerCase(),
      bodyFont: body.fontFamily.toLowerCase(),
      monoFont: eyebrow.fontFamily.toLowerCase(),
    };
  });
}

test("default personality uses the editorial palette, fonts and corners", async ({ page }) => {
  await page.goto("/");
  const styles = await palette(page);

  expect(styles.background).toBe(PALETTE.default.background);
  expect(styles.text).toBe(PALETTE.default.text);
  expect(styles.accent).toBe(PALETTE.default.accent);
  expect(styles.cardRadius).toBe("24px");
  expect(styles.displayFont).toContain("newsreader");
  expect(styles.bodyFont).toContain("inter");
  expect(styles.monoFont).toContain("jetbrains");
});

test("terminal personality switches palette, fonts and corners", async ({ page }) => {
  await page.goto("/");
  await setMode(page, "terminal");
  const styles = await palette(page);

  expect(styles.background).toBe(PALETTE.terminal.background);
  expect(styles.text).toBe(PALETTE.terminal.text);
  expect(styles.accent).toBe(PALETTE.terminal.accent);
  expect(styles.cardRadius).toBe("4px");
  expect(styles.displayFont).toContain("jetbrains");
  expect(styles.bodyFont).toContain("jetbrains");
  expect(styles.monoFont).toContain("jetbrains");

  const scanlines = await page.evaluate(
    () => getComputedStyle(document.body, "::after").backgroundImage,
  );
  expect(scanlines).toContain("repeating-linear-gradient");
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
      display: familyOf(".placeholder-title"),
      body: familyOf("body"),
      mono: familyOf(".placeholder-eyebrow"),
    };

    const counts: Record<string, number> = {};

    for (const [key, family] of Object.entries(families)) {
      counts[key] = (await document.fonts.load(`16px "${family}"`, accents)).length;
    }

    return { families, counts };
  }, ACCENTS);

  for (const key of ["display", "body", "mono"]) {
    expect(loaded.families[key as keyof typeof loaded.families]).not.toBe("");
    expect(loaded.counts[key]).toBeGreaterThan(0);
  }
});

test("reduced motion shows the final state without animating", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  const state = await page.evaluate(() => {
    const card = getComputedStyle(document.querySelector(".placeholder-card") as HTMLElement);

    return {
      animation: card.animationName,
      transition: card.transitionDuration,
      opacity: card.opacity,
      transform: card.transform,
    };
  });

  expect(state.animation).toBe("none");
  expect(state.transition).toBe("0s");
  expect(state.opacity).toBe("1");
  expect(state.transform).toBe("none");
});

test("primary action keeps a 44 px touch target", async ({ page }) => {
  await page.goto("/");

  const box = await page.getByRole("link", { name: "Follow the project on GitHub" }).boundingBox();

  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
});

for (const mode of ["default", "terminal"] as const) {
  test(`the primary action stays inside the card content box (${mode})`, async ({ page }) => {
    await page.goto("/");
    await setMode(page, mode);

    const box = await page
      .getByRole("link", { name: "Follow the project on GitHub" })
      .boundingBox();
    const content = await page.evaluate(() => {
      const card = document.querySelector(".placeholder-card") as HTMLElement;
      const style = getComputedStyle(card);
      const rect = card.getBoundingClientRect();
      const left = rect.left + card.clientLeft + Number.parseFloat(style.paddingLeft);
      const right =
        rect.left + card.clientLeft + card.clientWidth - Number.parseFloat(style.paddingRight);

      return { left, right };
    });

    expect(box).not.toBeNull();
    // Terminal mono is wider: a nowrap label used to spill into the card padding at 360 px.
    expect(box?.x ?? 0).toBeGreaterThanOrEqual(content.left - 0.5);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(content.right + 0.5);
  });
}

test("the placeholder title follows the type tokens in both personalities", async ({ page }) => {
  await page.goto("/");

  const titleSize = () =>
    page.evaluate(() =>
      Number.parseFloat(
        getComputedStyle(document.querySelector(".placeholder-title") as HTMLElement).fontSize,
      ),
    );

  const editorial = await titleSize();
  await setMode(page, "terminal");
  const terminal = await titleSize();

  // --fs-h2 is smaller in the terminal token block; a hard-coded clamp would ignore it.
  expect(terminal).toBeLessThan(editorial);
});
