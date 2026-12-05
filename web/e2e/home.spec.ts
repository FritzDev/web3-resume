import { expect, test } from "@playwright/test";

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

test("renders the English placeholder with a usable GitHub link", async ({ page }) => {
  const response = await page.goto("/en");

  expect(response?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Portfolio under construction");
  // Whose résumé this is must survive on the page, not only in the <title>.
  await expect(page.locator(".placeholder-eyebrow")).toHaveText("François Grignon");
  await expect(page.locator(".placeholder-role")).toHaveText("Backend & Blockchain Engineer");

  const link = page.getByRole("link", { name: "Follow the project on GitHub" });
  await expect(link).toBeVisible();
  const box = await link.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);

  await expect(page.locator("footer")).toContainText(
    "Portions © 2025 Reown, Inc. All Rights Reserved.",
  );
});

test("uses the palette tokens in both personalities", async ({ page }) => {
  await page.goto("/en");
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  expect(await background()).toBe("rgb(246, 244, 238)");

  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "terminal"));
  expect(await background()).toBe("rgb(10, 15, 12)");

  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "default"));
  expect(await background()).toBe("rgb(246, 244, 238)");
});

test("keeps 4.5:1 text contrast in both personalities", async ({ page }) => {
  await page.goto("/en");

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

      const body = getComputedStyle(document.body);
      const bodyBackground = parse(body.backgroundColor);
      const lead = document.querySelector(".placeholder-lead");
      const button = document.querySelector("a.btn");
      if (!lead || !button) throw new Error("missing placeholder elements");

      return {
        body: ratio(parse(body.color), bodyBackground),
        lead: ratio(parse(getComputedStyle(lead).color), bodyBackground),
        button: ratio(
          parse(getComputedStyle(button).color),
          parse(getComputedStyle(button).backgroundColor),
        ),
      };
    });

  for (const ratio of Object.values(await measure())) {
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  }

  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "terminal"));
  for (const ratio of Object.values(await measure())) {
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  }
});

test("renders no email address or phone number", async ({ page }) => {
  await page.goto("/fr");
  const text = (await page.locator("main, footer").allTextContents()).join(" ");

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

  test("shows the final state without a transition", async ({ page }) => {
    await page.goto("/en");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Portfolio under construction",
    );

    const durations = await page
      .locator("a.btn")
      .evaluate((element) => getComputedStyle(element).transitionDuration);

    for (const duration of durations.split(",")) {
      const milliseconds = duration.trim().endsWith("ms")
        ? Number.parseFloat(duration)
        : Number.parseFloat(duration) * 1000;
      expect(milliseconds).toBeLessThanOrEqual(0.01);
    }
  });
});
