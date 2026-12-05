import { expect, type Page, test } from "@playwright/test";

async function setMode(page: Page, mode: "default" | "terminal") {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

/** Resolve the first opaque background behind an element. */
async function contrastOf(page: Page, selector: string) {
  return page.evaluate((target) => {
    const parse = (color: string): [number, number, number] => {
      const parts = color.match(/[\d.]+/g);
      if (!parts || parts.length < 3) throw new Error(`Cannot parse ${color}`);
      return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
    };
    const luminance = ([red, green, blue]: [number, number, number]): number => {
      const channel = (value: number) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
    };
    const ratio = (foreground: [number, number, number], background: [number, number, number]) => {
      const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
        (a, b) => b - a,
      ) as [number, number];
      return (lighter + 0.05) / (darker + 0.05);
    };

    const element = document.querySelector(target);
    if (!element) throw new Error(`missing ${target}`);

    const foreground = getComputedStyle(element).color;
    let node: Element | null = element;
    let background = "rgba(0, 0, 0, 0)";

    while (node) {
      const color = getComputedStyle(node).backgroundColor;
      if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") {
        background = color;
        break;
      }
      node = node.parentElement;
    }

    return ratio(parse(foreground), parse(background));
  }, selector);
}

test.describe("default sections", () => {
  test("shows the expertise cards and tags from the message files", async ({ page }) => {
    await page.goto("/en");

    const expertise = page.locator("#expertise");
    await expect(expertise).toBeVisible();
    await expect(expertise.locator(".sec-n")).toHaveText("02");
    await expect(expertise.locator(".sec-h h2 .d-only")).toHaveText("Technical expertise");
    await expect(expertise.locator(".sec-h h2 .t-only")).toBeHidden();

    await expect(expertise.locator(".skill")).toHaveCount(3);
    await expect(expertise.locator(".skill h3")).toHaveText([
      "Blockchain & Web3",
      "Backend & Architecture",
      "DevOps & Cloud",
    ]);
    await expect(expertise.locator(".tags li").first()).toHaveText("Go");
    await expect(expertise.getByText("PoSA consensus")).toBeVisible();
    await expect(expertise.getByText("Smart contract security")).toBeVisible();
  });

  test("shows education, languages and interests as three labelled columns", async ({ page }) => {
    await page.goto("/en");

    const education = page.locator("#education");
    await expect(education).toBeVisible();
    await expect(education.locator(".sec-n")).toHaveText("04");
    await expect(education.locator(".sec-h h2 .d-only")).toHaveText(
      "Education, languages & interests",
    );
    await expect(education.locator(".sec-h h2 .t-only")).toBeHidden();

    await expect(education.locator(".trio h3")).toHaveText(["Education", "Languages", "Interests"]);
    await expect(education.locator(".trio > div").first().locator(".plain li")).toHaveCount(2);
    await expect(
      education.getByText("Bachelor’s degree, Computer Science & Networks"),
    ).toBeVisible();
    await expect(education.getByText("Lycée Privé Saint Joseph · 2015–2016")).toBeVisible();
    await expect(
      education.getByText("Mountain biking, climbing, badminton, airsoft"),
    ).toBeVisible();
  });
});

test.describe("terminal sections", () => {
  test("types the section commands and hides the editorial headings", async ({ page }) => {
    await page.goto("/en");
    await setMode(page, "terminal");

    const expertise = page.locator("#expertise");
    await expertise.scrollIntoViewIfNeeded();
    await expect(expertise.locator(".sec-n")).toBeHidden();
    await expect(expertise.locator(".sec-h h2 .d-only")).toBeHidden();
    await expect(expertise.locator(".sec-h h2 .tcmd")).toBeVisible();
    await expect(expertise.locator(".sec-h h2 .tcmd")).toHaveText("cd ~/expertise");
    await expect(expertise.locator(".sec-h h2 .ps")).toHaveText("$");

    const education = page.locator("#education");
    await education.scrollIntoViewIfNeeded();
    await expect(education.locator(".sec-h h2 .tcmd")).toBeVisible();
    await expect(education.locator(".sec-h h2 .tcmd")).toHaveText("cd ~/education");

    await expect(expertise.locator(".tags li").first()).toBeVisible();
    await expect(education.locator(".plain li").first()).toBeVisible();
  });
});

test("serves the French sections and terminal paths from the French messages", async ({ page }) => {
  await page.goto("/fr");

  await expect(page.locator("#expertise .sec-h h2 .d-only")).toHaveText("Compétences techniques");
  await expect(page.locator("#education .sec-h h2 .d-only")).toHaveText(
    "Formation, langues & centres d’intérêt",
  );
  await expect(page.locator("#education .trio h3")).toHaveText([
    "Formation",
    "Langues",
    "Centres d’intérêt",
  ]);
  await expect(page.getByText("sécurité des smart contracts")).toBeVisible();
  await expect(page.getByText("Impression 3D, code, nouvelles technologies")).toBeVisible();

  await setMode(page, "terminal");

  await expect(page.locator("#expertise .sec-h h2 .tcmd")).toHaveText("cd ~/competences");
  await expect(page.locator("#education .sec-h h2 .tcmd")).toHaveText("cd ~/formation");
});

for (const mode of ["default", "terminal"] as const) {
  test(`wraps the long French labels at 360 px (${mode})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/fr");
    if (mode === "terminal") {
      await setMode(page, mode);
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    const boxes = await page.evaluate(() => {
      const selectors = [
        "#expertise .sec-h h2",
        "#expertise .skill",
        "#expertise .tags li",
        "#education .sec-h h2",
        "#education .trio > div",
        "#education .plain b",
        "#education .plain span",
      ];

      return selectors.flatMap((selector) =>
        Array.from(document.querySelectorAll(selector))
          .filter((element) => (element as HTMLElement).offsetParent !== null)
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return { selector, left: rect.left, right: rect.right };
          }),
      );
    });

    for (const box of boxes) {
      expect(box.left, box.selector).toBeGreaterThanOrEqual(-0.5);
      expect(box.right, box.selector).toBeLessThanOrEqual(360.5);
    }
  });
}

for (const mode of ["default", "terminal"] as const) {
  test(`keeps the section text at 4.5:1 contrast (${mode})`, async ({ page }) => {
    await page.goto("/en");
    if (mode === "terminal") {
      await setMode(page, mode);
    }

    for (const selector of [
      "#expertise .skill h3",
      "#expertise .tags li",
      "#education .trio h3",
      "#education .plain b",
      "#education .plain span",
    ]) {
      expect(await contrastOf(page, selector), selector).toBeGreaterThanOrEqual(4.5);
    }
  });
}

test("applies the scroll effects where scroll timelines are supported", async ({ page }) => {
  await page.goto("/en");

  const supported = await page.evaluate(() => CSS.supports("animation-timeline", "view()"));
  test.skip(!supported, "This browser does not support scroll-driven animations");

  const editorial = await page.evaluate(() => {
    const names = (selector: string) =>
      getComputedStyle(document.querySelector(selector) as HTMLElement).animationName;

    return {
      heading: names("#expertise .sec-h .d-only"),
      skill: names("#expertise .skill"),
      tag: names("#expertise .tags li"),
      trio: names("#education .trio > div"),
      plain: names("#education .plain li"),
    };
  });

  expect(editorial).toEqual({
    heading: "wipe",
    skill: "rise-in",
    tag: "rise-in",
    trio: "rise-in",
    plain: "rise-in",
  });

  await setMode(page, "terminal");

  const terminal = await page.evaluate(() => {
    const names = (selector: string) =>
      getComputedStyle(document.querySelector(selector) as HTMLElement).animationName;

    return {
      command: names("#expertise .sec-h h2 .tcmd"),
      skill: names("#expertise .skill"),
      tag: names("#expertise .tags li"),
      trio: names("#education .trio > div"),
      plain: names("#education .plain li"),
    };
  });

  expect(terminal).toEqual({
    command: "type-cmd",
    skill: "print-out",
    tag: "print-out",
    trio: "print-out",
    plain: "print-out",
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the final sections without animation", async ({ page }) => {
    await page.goto("/en");

    const measure = () =>
      page.evaluate(() => {
        const names = (selector: string) =>
          getComputedStyle(document.querySelector(selector) as HTMLElement).animationName;

        return {
          heading: names("#expertise .sec-h .d-only"),
          command: names("#expertise .sec-h h2 .tcmd"),
          skill: names("#expertise .skill"),
          tag: names("#expertise .tags li"),
          trio: names("#education .trio > div"),
          plain: names("#education .plain li"),
          commandWidth: getComputedStyle(
            document.querySelector("#expertise .sec-h h2 .tcmd") as HTMLElement,
          ).maxWidth,
        };
      });

    const editorial = await measure();
    for (const animation of [
      editorial.heading,
      editorial.command,
      editorial.skill,
      editorial.tag,
      editorial.trio,
      editorial.plain,
    ]) {
      expect(animation).toBe("none");
    }

    await setMode(page, "terminal");
    const terminal = await measure();

    for (const animation of [
      terminal.heading,
      terminal.command,
      terminal.skill,
      terminal.tag,
      terminal.trio,
      terminal.plain,
    ]) {
      expect(animation).toBe("none");
    }

    // Type-cmd starts at max-width 0; with reduced motion the whole command is readable.
    expect(terminal.commandWidth).toBe("none");
    await expect(page.locator("#expertise .sec-h h2 .tcmd")).toHaveText("cd ~/expertise");
  });
});
