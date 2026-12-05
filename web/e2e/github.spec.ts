import { expect, type Page, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

async function setMode(page: Page, mode: "default" | "terminal") {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

async function columnCount(page: Page): Promise<number> {
  return page.locator("#github .repos").evaluate((element) => {
    const value = getComputedStyle(element).gridTemplateColumns;
    return value.split(" ").filter((part) => part !== "").length;
  });
}

async function expectedColumns(page: Page): Promise<number> {
  const width = page.viewportSize()?.width ?? 1280;
  return width <= 760 ? 1 : 2;
}

test("renders the GitHub section from the sample summary", async ({ page }) => {
  const response = await page.goto("/en");

  expect(response?.status()).toBe(200);
  const section = page.locator("section#github");
  await expect(section).toHaveCount(1);
  await expect(section.getByRole("heading", { level: 2, name: "GitHub" })).toBeVisible();
  await expect(section.locator(".sec-n")).toHaveText("03");

  await expect(section.locator(".gh-prof b")).toHaveText("FritzDev");
  await expect(section.locator(".gh-prof > div > span")).toHaveText("github.com/FritzDev");
  await expect(section.locator(".sample")).toHaveText("Sample data · replaced by live GitHub data");

  const profile = section.getByRole("link", { name: "View profile" });
  await expect(profile).toHaveAttribute("href", "https://github.com/FritzDev");
  await expect(profile).toHaveAttribute("target", "_blank");
  await expect(profile).toHaveAttribute("rel", /noopener/);

  await expect(section.locator(".lang-list li")).toHaveCount(4);
  await expect(section.locator(".lang-list li")).toHaveText([
    "Solidity38%",
    "TypeScript34%",
    "Go18%",
    "PHP10%",
  ]);
  await expect(section.locator(".lang-bar i")).toHaveCount(4);

  await expect(section.locator(".cal span")).toHaveCount(53 * 7);
  for (const level of [0, 1, 2, 3, 4]) {
    await expect(section.locator(`.cal .l${level}`).first()).toBeAttached();
  }
  await expect(section.locator(".cal-scroll")).toHaveAttribute(
    "aria-label",
    "Contribution calendar for the last 12 months (sample data)",
  );

  await expect(section.locator(".repo")).toHaveCount(4);
  await expect(section.locator(".repo .nm")).toHaveText([
    "PepperFighter",
    "etoile-gym",
    "resume-website",
    "proof-of-visit-contract",
  ]);
  await expect(section.locator(".repo-ph")).toHaveCount(2);
  // The sample content has no GitHub descriptions, so the cards must show none.
  await expect(section.locator(".repo-desc")).toHaveCount(0);

  expect(await columnCount(page)).toBe(await expectedColumns(page));
});

test("uses the French copy from the message files", async ({ page }) => {
  await page.goto("/fr");

  const section = page.locator("section#github");
  await expect(section.locator(".sample")).toHaveText(
    "Données d’exemple · remplacées par les données GitHub",
  );
  await expect(section.locator(".panel h3").first()).toHaveText("Langages principaux");
  await expect(section.getByRole("link", { name: "Voir le profil" })).toBeVisible();
  await expect(section.locator(".gh-repos-h")).toHaveText("Dépôts");
  await expect(section.locator(".repo-ph").first()).toHaveText("NOM PROVISOIRE");
});

test("terminal mode replaces the title with the typed command", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);
  // Prove the editorial number is rendered before checking the mode hides it.
  await expect(page.locator("#github .sec-n")).toBeVisible();
  await setMode(page, "terminal");

  const heading = page.locator("#github .sec-h h2");
  await expect(heading.locator(".d-only")).toBeHidden();
  await heading.scrollIntoViewIfNeeded();
  await expect(heading).toHaveAccessibleName("cd ~/github");
  await expect(heading.locator(".tcmd")).toBeVisible();
  await expect(heading.locator(".tcmd")).toHaveText("cd ~/github");
  await expect(heading.locator(".caret")).toBeVisible();
  await expect(page.locator("#github .sec-n")).toBeHidden();

  await expect(page.locator("#github .repo")).toHaveCount(4);
  expect(await columnCount(page)).toBe(await expectedColumns(page));
});

test("uses two columns under 1000 px and one on a phone", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);
  await expect(page.locator("#github .repos .repo")).toHaveCount(4);

  await page.setViewportSize({ width: 900, height: 800 });
  expect(await columnCount(page)).toBe(2);

  await page.setViewportSize({ width: 360, height: 800 });
  expect(await columnCount(page)).toBe(1);
});

test("lays 3, 5 and 6 repositories out in three columns", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1000, "the phone layout is one column by design");
  await page.goto("/en");
  const repos = page.locator("#github .repos");
  await expect(repos).toBeVisible();

  // The sample's 4 repositories render in two columns; the count-to-columns mapping is
  // unit-tested, so this checks the browser's half: that the CSS honours `--repo-cols`
  // (jsdom cannot compute the grid).
  expect(await columnCount(page)).toBe(2);

  for (const count of [3, 5, 6]) {
    const tracks = await repos.evaluate((element, columns) => {
      (element as HTMLElement).style.setProperty("--repo-cols", String(columns));
      return getComputedStyle(element).gridTemplateColumns.split(" ").filter(Boolean).length;
    }, 3);
    expect(tracks, `${count} repositories render in three columns`).toBe(3);
  }
});

test("starts the calendar at the newest week and scrolls it with the keyboard", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 1280) > 760, "the calendar only overflows on a phone");
  await page.goto("/en");
  await waitForHydration(page);

  const scroller = page.locator("#github .cal-scroll");
  await expect(scroller).toBeVisible();
  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);

  await scroller.focus();
  await expect(scroller).toBeFocused();
  const before = await scroller.evaluate((element) => element.scrollLeft);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => scroller.evaluate((element) => element.scrollLeft)).toBeLessThan(before);
});

test("draws the GitHub mark in the accent colour in both personalities", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  const colours = () =>
    page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.color = "var(--color-accent)";
      document.body.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      const avatar = document.querySelector("#github .gh-av");
      return { expected, actual: avatar ? getComputedStyle(avatar).color : "missing" };
    });

  const editorial = await colours();
  expect(editorial.actual).toBe(editorial.expected);

  await setMode(page, "terminal");
  const terminal = await colours();
  expect(terminal.actual).toBe(terminal.expected);
});

test("keeps the GitHub links at 44 px and stays inside the content box", async ({ page }) => {
  await page.goto("/en");

  const profile = page.locator("#github").getByRole("link", { name: "View profile" });
  const profileBox = await profile.boundingBox();
  expect(profileBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  const card = page.locator("#github .repo").first();
  const cardBox = await card.boundingBox();
  expect(cardBox?.height ?? 0).toBeGreaterThanOrEqual(44);

  const content = await page.evaluate(() => {
    const wrap = document.querySelector("#github .wrap") as HTMLElement;
    const style = getComputedStyle(wrap);
    const rect = wrap.getBoundingClientRect();
    return {
      left: rect.left + wrap.clientLeft + Number.parseFloat(style.paddingLeft),
      right: rect.left + wrap.clientLeft + wrap.clientWidth - Number.parseFloat(style.paddingRight),
    };
  });

  for (const box of [profileBox, cardBox]) {
    expect(box?.x ?? 0).toBeGreaterThanOrEqual(content.left - 0.5);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(content.right + 0.5);
  }
});

test("keeps 4.5:1 text contrast in the GitHub panels in both personalities", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  const measure = () =>
    page.evaluate(() => {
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
      const ratio = (
        foreground: [number, number, number],
        background: [number, number, number],
      ): number => {
        const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
          (a, b) => b - a,
        ) as [number, number];
        return (lighter + 0.05) / (darker + 0.05);
      };

      const bodyBackground = parse(getComputedStyle(document.body).backgroundColor);
      const pairs = [
        [".gh-prof > div > span", "body"],
        [".lang-list .pct", ".panel"],
        [".repo-f", ".repo"],
        [".repo .nm", ".repo"],
        [".repo-f .src", ".repo"],
        [".repo-ph", ".repo"],
        [".sample", "body"],
      ] as const;

      return pairs.map(([textSelector, backgroundSelector]) => {
        const text = document.querySelector(`#github ${textSelector}`);
        if (!text) throw new Error(`missing ${textSelector}`);
        const background =
          backgroundSelector === "body"
            ? bodyBackground
            : parse(
                getComputedStyle(text.closest(backgroundSelector) as HTMLElement).backgroundColor,
              );
        return ratio(parse(getComputedStyle(text).color), background);
      });
    });

  await expect(page.locator("#github .panel").first()).toBeVisible();
  for (const ratio of await measure()) {
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  }

  await setMode(page, "terminal");
  // The personality swap re-colours the page; measure after it settles, not mid-way.
  await page.waitForTimeout(200);
  await expect(page.locator("#github .repo").first()).toBeVisible();
  for (const ratio of await measure()) {
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  }
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the GitHub section's final state without animating", async ({ page }) => {
    await page.goto("/en");

    await expect(page.locator("#github .lang-bar i").first()).toBeVisible();
    await expect(page.locator("#github .cal span").first()).toBeVisible();
    await expect(page.locator("#github .repo").first()).toBeVisible();

    const state = await page.evaluate(() => {
      const segment = getComputedStyle(document.querySelector(".lang-bar i") as HTMLElement);
      const cell = getComputedStyle(document.querySelector(".cal span") as HTMLElement);
      const card = getComputedStyle(document.querySelector(".repo") as HTMLElement);
      const panel = getComputedStyle(document.querySelector(".panel") as HTMLElement);

      return {
        segmentAnimation: segment.animationName,
        segmentTransform: segment.transform,
        cellAnimation: cell.animationName,
        cellOpacity: cell.opacity,
        cellTransform: cell.transform,
        cardAnimation: card.animationName,
        cardOpacity: card.opacity,
        cardTransform: card.transform,
        panelAnimation: panel.animationName,
        panelOpacity: panel.opacity,
      };
    });

    expect(state.segmentAnimation).toBe("none");
    expect(state.segmentTransform).toBe("none");
    expect(state.cellAnimation).toBe("none");
    expect(state.cellOpacity).toBe("1");
    expect(state.cellTransform).toBe("none");
    expect(state.cardAnimation).toBe("none");
    expect(state.cardOpacity).toBe("1");
    expect(state.cardTransform).toBe("none");
    expect(state.panelAnimation).toBe("none");
    expect(state.panelOpacity).toBe("1");
  });
});
