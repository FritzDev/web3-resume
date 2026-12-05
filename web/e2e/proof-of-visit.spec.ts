import { expect, type Page, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

const STATES = [
  "disconnected",
  "wrong",
  "ready",
  "signing",
  "rejected",
  "minting",
  "claimed",
  "already",
  "rate",
  "daily",
  "error",
] as const;

async function setMode(page: Page, mode: "default" | "terminal") {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

async function contrastState(page: Page) {
  return page.evaluate(() => {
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
    const ratio = (foreground: string, background: string): number => {
      const [lighter, darker] = [luminance(parse(foreground)), luminance(parse(background))].sort(
        (a, b) => b - a,
      ) as [number, number];
      return (lighter + 0.05) / (darker + 0.05);
    };

    const card = document.querySelector(".claim") as HTMLElement;
    const muted = document.querySelector(".claim-h span") as HTMLElement;
    const button = document.querySelector(".claim .btn-primary") as HTMLElement;
    const notice = document.querySelector(".claim .notice") as HTMLElement;
    if (!card || !muted || !button || !notice) throw new Error("missing claim card elements");

    return {
      muted: ratio(getComputedStyle(muted).color, getComputedStyle(card).backgroundColor),
      notice: ratio(getComputedStyle(notice).color, getComputedStyle(notice).backgroundColor),
      button: ratio(getComputedStyle(button).color, getComputedStyle(button).backgroundColor),
    };
  });
}

test("renders the Proof of Visit section in the disconnected state", async ({ page }) => {
  const response = await page.goto("/en");
  expect(response?.status()).toBe(200);

  const section = page.locator("section#proof-of-visit");
  await expect(section).toHaveCount(1);
  await expect(section.locator("#h-pov")).toHaveAccessibleName("Proof of Visit");
  await expect(section.locator(".sec-n")).toHaveText("05");
  await expect(section.locator(".pov-facts li")).toHaveCount(4);
  await expect(section.locator(".pov-facts li").first()).toContainText("Free");
  await expect(section.locator(".pov-art img")).toBeVisible();

  const card = section.locator(".claim");
  await expect(card).toHaveAttribute("aria-live", "polite");
  await expect(card).toHaveAttribute("data-state", "disconnected");
  await expect(card).toContainText("Connect a wallet to claim");
  await expect(card).toContainText("You choose Chiliz Chain or Base after that.");
  // The selector only appears once a wallet is connected.
  await expect(card.locator(".seg")).toHaveCount(0);

  const button = card.getByRole("button", { name: "Connect wallet" });
  const box = await button.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
});

test("serves the French claim card from the message files", async ({ page }) => {
  await page.goto("/fr");

  const card = page.locator("section#proof-of-visit .claim");
  await expect(card).toContainText("Connectez un wallet pour réclamer");
  await expect(card.getByRole("button", { name: "Connecter un wallet" })).toBeVisible();
});

test("keeps the claim card legible in both personalities", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);

  const card = page.locator("section#proof-of-visit .claim");
  const background = () => card.evaluate((element) => getComputedStyle(element).backgroundColor);

  await expect(card).toBeVisible();
  const button = card.locator(".btn-primary");
  const buttonBackground = () =>
    button.evaluate((element) => getComputedStyle(element).backgroundColor);

  await expect.poll(buttonBackground).toBe("rgb(31, 107, 74)");
  for (const ratio of Object.values(await contrastState(page))) {
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  }

  await setMode(page, "terminal");
  await card.scrollIntoViewIfNeeded();
  await expect.poll(background).toBe("rgb(15, 23, 18)");
  // The button transitions its colours; wait for the terminal pair before measuring (L8).
  await expect.poll(buttonBackground).toBe("rgb(74, 222, 128)");
  await expect
    .poll(() => button.evaluate((element) => getComputedStyle(element).color))
    .toBe("rgb(7, 19, 11)");
  await expect(card).toHaveCSS("font-family", /JetBrains Mono/i);
  for (const ratio of Object.values(await contrastState(page))) {
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  }
});

test("the terminal personality swaps the heading for the typed command", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);
  await setMode(page, "terminal");

  const heading = page.locator("#proof-of-visit .sec-h h2");
  await heading.scrollIntoViewIfNeeded();
  await expect(heading).toHaveAccessibleName("cd ~/proof-of-visit");
  await expect(heading.locator(".tcmd")).toBeVisible();
  await expect(heading.locator(".d-only")).toBeHidden();
});

test("the development gallery shows every state and keeps 44 px chain buttons", async ({
  page,
}) => {
  const response = await page.goto("/en/dev/pov-states");
  expect(response?.status()).toBe(200);

  await expect(page.locator(".pov-gallery-cell")).toHaveCount(STATES.length);
  for (const state of STATES) {
    await expect(page.locator(`.claim[data-state="${state}"]`), state).toHaveCount(1);
  }

  // The selector belongs to seven states; `disconnected`, `signing`, `minting`
  // and `claimed` have no chain choice.
  await expect(page.locator(".claim .seg")).toHaveCount(7);

  const heights = await page
    .locator(".claim .seg button")
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));
  expect(heights.length).toBe(14);
  for (const height of heights) {
    expect(height).toBeGreaterThanOrEqual(44);
  }

  // Each chain keeps its own brand chip, from the chain data not the component.
  const badges = await page
    .locator('.claim[data-state="ready"] .chain-ico')
    .evaluateAll((icons) => icons.map((icon) => getComputedStyle(icon).backgroundColor));
  expect(badges).toEqual(["rgb(205, 1, 36)", "rgb(0, 82, 255)"]);

  // Every card control, inline explorer links included, keeps a 44 px target.
  // Disabled rate/daily buttons are not interactive, so they are left out.
  const controlHeights = await page
    .locator(".claim a, .claim button:not([disabled])")
    .evaluateAll((controls) => controls.map((control) => control.getBoundingClientRect().height));
  expect(controlHeights.length).toBeGreaterThan(heights.length);
  for (const height of controlHeights) {
    expect(height).toBeGreaterThanOrEqual(44);
  }

  // Every alert is reachable in the gallery and keeps its role.
  await expect(page.locator(".claim [role='alert']")).toHaveCount(5);
});

test("the claim card stays inside the content box", async ({ page }) => {
  await page.goto("/en");

  const content = await page.evaluate(() => {
    const wrap = document.querySelector("#proof-of-visit .wrap") as HTMLElement;
    const style = getComputedStyle(wrap);
    const rect = wrap.getBoundingClientRect();
    return {
      left: rect.left + wrap.clientLeft + Number.parseFloat(style.paddingLeft),
      right: rect.left + wrap.clientLeft + wrap.clientWidth - Number.parseFloat(style.paddingRight),
    };
  });
  const box = await page.locator("#proof-of-visit .claim").boundingBox();

  expect(box).not.toBeNull();
  expect(box?.x ?? 0).toBeGreaterThanOrEqual(content.left - 0.5);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(content.right + 0.5);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the artwork and card in their final state without animating", async ({ page }) => {
    await page.goto("/en");

    const state = await page.evaluate(() => {
      const art = getComputedStyle(document.querySelector(".pov-art img") as HTMLElement);
      const card = getComputedStyle(document.querySelector(".claim") as HTMLElement);
      const fact = getComputedStyle(document.querySelector(".pov-facts li") as HTMLElement);

      return {
        artAnimation: art.animationName,
        artTransform: art.transform,
        cardAnimation: card.animationName,
        cardOpacity: card.opacity,
        factAnimation: fact.animationName,
        factTransform: fact.transform,
      };
    });

    expect(state.artAnimation).toBe("none");
    expect(state.artTransform).toBe("none");
    expect(state.cardAnimation).toBe("none");
    expect(state.cardOpacity).toBe("1");
    expect(state.factAnimation).toBe("none");
    expect(state.factTransform).toBe("none");
  });
});
