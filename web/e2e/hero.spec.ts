import { expect, type Page, test } from "@playwright/test";

const LINKEDIN_URL = "https://www.linkedin.com/in/fgrignon";
const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

async function setMode(page: Page, mode: "default" | "terminal") {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

test.describe("default hero", () => {
  test("shows the name, role, pitch and location", async ({ page }) => {
    await page.goto("/en");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("François Grignon");
    await expect(page.locator(".eyebrow")).toHaveText("Backend & Blockchain Engineer");
    await expect(page.locator(".pitch")).toContainText("7+ years of experience");
    await expect(page.locator(".meta")).toContainText("France");

    await expect(page.locator(".hero-default")).toBeVisible();
    await expect(page.locator(".hero-terminal")).toBeHidden();
  });

  test("serves the sharp portrait with explicit dimensions and alt text", async ({ page }) => {
    await page.goto("/en");

    const image = page.locator(".hero-default .photo img");
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("alt", "Portrait of François Grignon");
    await expect(image).toHaveAttribute("src", /portrait-placeholder\.png/);

    const size = await image.evaluate((element) => ({
      width: element.getAttribute("width"),
      height: element.getAttribute("height"),
    }));
    expect(size).toEqual({ width: "800", height: "1000" });
  });

  test("points Contact at #contact and LinkedIn opens in a new tab", async ({ page }) => {
    await page.goto("/en");

    await expect(
      page.locator(".hero-default .cta").getByRole("link", { name: "Contact me" }),
    ).toHaveAttribute("href", "#contact");

    const linkedin = page
      .locator(".hero-default .cta")
      .getByRole("link", { name: "LinkedIn (opens in a new tab)" });

    await expect(linkedin).toHaveAttribute("href", LINKEDIN_URL);
    await expect(linkedin).toHaveAttribute("target", "_blank");
    await expect(linkedin).toHaveAttribute("rel", /noopener/);
    await expect(linkedin).toHaveAttribute("rel", /noreferrer/);
  });
});

test.describe("terminal hero", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/en");
    await setMode(page, "terminal");
  });

  test("shows the same content as shell commands and output", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("François Grignon");

    await expect(page.locator(".cmd")).toHaveText([
      "$whoami",
      "$cat role.txt",
      "$cat about.md",
      "$echo $LOCATION",
    ]);
    await expect(page.locator(".t-role")).toHaveText("Backend & Blockchain Engineer");
    await expect(page.locator(".t-pitch")).toContainText("7+ years of experience");
    await expect(page.locator(".term > .reveal .out").last()).toHaveText("France");
    await expect(page.locator(".t-comment")).toContainText(
      "wallet connected · read-only · nothing to sign here",
    );

    await expect(page.locator(".hero-terminal")).toBeVisible();
    await expect(page.locator(".hero-default")).toBeHidden();
  });

  test("stacks the three portrait layers, decorative ones hidden from AT", async ({ page }) => {
    const pixel = page.locator(".t-img .l-px");
    await expect(pixel).toBeVisible();
    await expect(pixel).toHaveAttribute("alt", "Pixel-art portrait of François Grignon");
    await expect(pixel).toHaveAttribute("src", /portrait-px40\.png/);

    await expect(page.locator(".t-img .l-mid")).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator(".t-img .l-mid")).toHaveAttribute("alt", "");
    await expect(page.locator(".t-img .l-sharp")).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator(".t-img .l-sharp")).toHaveAttribute("alt", "");
    await expect(page.locator(".t-bar")).toHaveAttribute("aria-hidden", "true");

    // The layers stay static in this issue; the entry animation belongs to the terminal issue.
    const animations = await page
      .locator(".t-img img")
      .evaluateAll((images) => images.map((image) => getComputedStyle(image).animationName));
    for (const animation of animations) {
      expect(animation).toBe("none");
    }
  });

  test("keeps Contact and LinkedIn as real links", async ({ page }) => {
    await expect(
      page.locator(".hero-terminal .cta").getByRole("link", { name: "Contact me" }),
    ).toHaveAttribute("href", "#contact");

    const linkedin = page
      .locator(".hero-terminal .cta")
      .getByRole("link", { name: "LinkedIn (opens in a new tab)" });

    await expect(linkedin).toHaveAttribute("href", LINKEDIN_URL);
    await expect(linkedin).toHaveAttribute("target", "_blank");
  });
});

test.describe("hero actions", () => {
  for (const mode of ["default", "terminal"] as const) {
    test(`keep a 44 px touch target in ${mode}`, async ({ page }) => {
      await page.goto("/en");
      if (mode === "terminal") {
        await setMode(page, "terminal");
      }

      const links = page.locator(`.hero-${mode} .cta .btn:visible`);
      const count = await links.count();
      expect(count).toBe(2);

      for (let index = 0; index < count; index += 1) {
        const box = await links.nth(index).boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
    });
  }

  test("renders no email address or phone number", async ({ page }) => {
    await page.goto("/fr");
    const text = (await page.locator("main, footer").allTextContents()).join(" ");

    expect(text).not.toMatch(EMAIL_PATTERN);
    expect(text).not.toMatch(PHONE_PATTERN);
  });
});

test("serves the French hero from the French message files", async ({ page }) => {
  await page.goto("/fr");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("François Grignon");
  await expect(page.locator(".eyebrow")).toHaveText("Ingénieur Backend & Blockchain");
  await expect(page.locator(".pitch")).toContainText("7+ ans d’expérience");
  await expect(page.locator(".meta")).toContainText("France");

  await setMode(page, "terminal");
  await expect(page.locator(".cmd")).toHaveText([
    "$whoami",
    "$cat role.txt",
    "$cat a-propos.md",
    "$echo $LOCATION",
  ]);
  await expect(
    page.locator(".hero-terminal .cta").getByRole("link", { name: "LinkedIn (nouvel onglet)" }),
  ).toHaveAttribute("target", "_blank");
});

test("parallaxes the sharp portrait only where scroll timelines are supported", async ({
  page,
}) => {
  await page.goto("/en");

  const supported = await page.evaluate(() => CSS.supports("animation-timeline", "scroll()"));
  test.skip(!supported, "This browser does not support scroll-driven animations");

  const animation = await page
    .locator(".hero-default .photo img")
    .evaluate((element) => getComputedStyle(element).animationName);

  expect(animation).toBe("parallax");
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the final hero without animation", async ({ page }) => {
    await page.goto("/en");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("François Grignon");

    const state = await page.evaluate(() => {
      const image = document.querySelector(".hero-default .photo img") as HTMLElement;
      const caret = document.querySelector(".caret") as HTMLElement;
      const imageStyle = getComputedStyle(image);

      return {
        imageAnimation: imageStyle.animationName,
        imageTransform: imageStyle.transform,
        caretAnimation: getComputedStyle(caret).animationName,
      };
    });

    expect(state.imageAnimation).toBe("none");
    expect(state.imageTransform).toBe("none");
    expect(state.caretAnimation).toBe("none");
  });
});
