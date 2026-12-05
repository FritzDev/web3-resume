import { expect, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

test("renders the English hero and experience, and keeps the Reown notice in the footer", async ({
  page,
}) => {
  const response = await page.goto("/en");

  expect(response?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("François Grignon");
  await expect(page.locator(".eyebrow")).toHaveText("Backend & Blockchain Engineer");
  await expect(page.locator(".pitch")).toContainText("7+ years of experience");

  const contact = page.locator(".hero .cta").getByRole("link", { name: "Contact me" });
  await expect(contact).toBeVisible();
  const box = await contact.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);

  const section = page.locator("section#experience");
  await expect(section.getByRole("heading", { level: 2, name: "Experience" })).toBeVisible();
  await expect(section.locator(".xp-co")).toHaveCount(3);
  await expect(section.locator(".xp-co h3").first()).toHaveText("Chiliz");
  await expect(section.locator(".xp-role h4").first()).toHaveText(
    "Blockchain Engineer, Core Protocol team",
  );
  await expect(section.locator(".bul li").first()).toContainText("Chiliz Chain client");

  await expect(page.locator("footer")).toContainText(
    "Portions © 2025 Reown, Inc. All Rights Reserved.",
  );
});

test("uses the palette tokens in both personalities", async ({ page }) => {
  await page.goto("/en");
  await waitForHydration(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  // ModeProvider owns `data-mode`: assert once it has settled on the value the
  // test just wrote, instead of racing the hydration commit.
  const expectBackground = (value: string) =>
    expect.poll(background, { message: `body background ${value}` }).toBe(value);

  await expectBackground("rgb(246, 244, 238)");

  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "terminal"));
  await expectBackground("rgb(10, 15, 12)");

  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "default"));
  await expectBackground("rgb(246, 244, 238)");
});

test("keeps 4.5:1 text contrast in both personalities", async ({ page }) => {
  await page.goto("/en");

  // Each personality shows its own copy, so measure the elements it actually renders:
  // the editorial hero and section number, or the terminal hero and a company name.
  const measure = (mode: "default" | "terminal") =>
    page.evaluate((mode) => {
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

      const body = getComputedStyle(document.body);
      const bodyBackground = parse(body.backgroundColor);
      const pitchSelector = mode === "default" ? ".pitch" : ".t-pitch";
      const buttonSelector = mode === "default" ? ".hero-default a.btn" : ".hero-terminal a.btn";
      const accentSelector = mode === "default" ? ".sec-n" : ".xp-co h3";
      const pitch = document.querySelector(pitchSelector);
      const button = document.querySelector(buttonSelector);
      const muted = document.querySelector(".xp-meta");
      const accent = document.querySelector(accentSelector);
      if (!pitch || !button || !muted || !accent) throw new Error("missing page elements");

      return {
        body: ratio(parse(body.color), bodyBackground),
        pitch: ratio(parse(getComputedStyle(pitch).color), bodyBackground),
        button: ratio(
          parse(getComputedStyle(button).color),
          parse(getComputedStyle(button).backgroundColor),
        ),
        muted: ratio(parse(getComputedStyle(muted).color), bodyBackground),
        accent: ratio(parse(getComputedStyle(accent).color), bodyBackground),
      };
    }, mode);

  await expect(page.locator(".pitch")).toBeVisible();
  await expect(page.locator("#experience .sec-n")).toBeVisible();
  for (const ratio of Object.values(await measure("default"))) {
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  }

  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "terminal"));
  await expect(page.locator(".t-pitch")).toBeVisible();
  await expect(page.locator(".xp-co h3").first()).toBeVisible();
  for (const ratio of Object.values(await measure("terminal"))) {
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  }
});

test("renders no email address or phone number", async ({ page }) => {
  await page.goto("/fr");
  const text = (await page.locator("header, main, footer").allTextContents()).join(" ");

  expect(text).not.toMatch(EMAIL_PATTERN);
  expect(text).not.toMatch(PHONE_PATTERN);
});

for (const locale of ["en", "fr"]) {
  test(`fits a narrow viewport without horizontal scrolling (${locale})`, async ({ page }) => {
    await page.goto(`/${locale}`);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );

    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the hero's final state without a transition", async ({ page }) => {
    await page.goto("/en");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("François Grignon");

    const durations = await page
      .locator("a.btn")
      .first()
      .evaluate((element) => getComputedStyle(element).transitionDuration);

    for (const duration of durations.split(",")) {
      const milliseconds = duration.trim().endsWith("ms")
        ? Number.parseFloat(duration)
        : Number.parseFloat(duration) * 1000;
      expect(milliseconds).toBeLessThanOrEqual(0.01);
    }
  });

  test("shows the experience's final state without animating", async ({ page }) => {
    await page.goto("/en");

    await expect(page.locator("section#experience .xp-co h3").first()).toHaveText("Chiliz");

    const state = await page.evaluate(() => {
      const role = getComputedStyle(document.querySelector(".xp-role") as HTMLElement);
      const heading = getComputedStyle(document.querySelector(".sec-h h2 .d-only") as HTMLElement);
      const head = getComputedStyle(document.querySelector(".xp-now") as HTMLElement);
      const rail = getComputedStyle(document.querySelector(".xp") as HTMLElement, "::after");

      return {
        roleAnimation: role.animationName,
        headingAnimation: heading.animationName,
        headDisplay: head.display,
        railAnimation: rail.animationName,
        roleOpacity: role.opacity,
        headingTransform: heading.transform,
      };
    });

    expect(state.roleAnimation).toBe("none");
    expect(state.headingAnimation).toBe("none");
    expect(state.railAnimation).toBe("none");
    expect(state.headDisplay).toBe("none");
    expect(state.roleOpacity).toBe("1");
    expect(state.headingTransform).toBe("none");
  });
});
