import { expect, type Page, test } from "@playwright/test";

async function setMode(page: Page, mode: "default" | "terminal") {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

test("renders every experience entry as a timeline", async ({ page }) => {
  await page.goto("/en");

  const section = page.locator("section#experience");
  await expect(section).toHaveCount(1);
  await expect(section.locator(".xp-co")).toHaveCount(3);
  await expect(section.locator(".xp-role")).toHaveCount(5);
  await expect(section.locator(".bul li")).toHaveCount(13);

  await expect(section.locator(".xp-co h3")).toHaveText(["Chiliz", "Smile", "Mavoco"]);
  await expect(section.locator(".sec-n")).toHaveText("01");
  // Smile and Mavoco have no role date of their own; only Chiliz's three roles do.
  await expect(section.locator(".xp-period")).toHaveCount(3);
});

test("terminal mode replaces the title with the typing command", async ({ page }) => {
  await page.goto("/en");
  await setMode(page, "terminal");

  const heading = page.locator("#experience .sec-h h2");
  await expect(heading.locator(".d-only")).toBeHidden();
  // The command types itself on a view timeline (SPEC §7), so it has no width until the
  // heading is on screen; the hero above the section keeps it off screen at page load.
  await heading.scrollIntoViewIfNeeded();
  await expect(heading).toHaveAccessibleName("cd ~/experience");
  await expect(heading.locator(".tcmd")).toBeVisible();
  await expect(heading.locator(".tcmd")).toHaveText("cd ~/experience");
  await expect(heading.locator(".caret")).toBeVisible();
  await expect(heading.locator(".sec-n")).toBeHidden();

  await expect(page.locator("#experience .xp-co h3").first()).toHaveCSS(
    "color",
    "rgb(74, 222, 128)",
  );

  const supportsTimelines = await page.evaluate(() => CSS.supports("animation-timeline: view()"));
  if (supportsTimelines) {
    const timing = await heading
      .locator(".tcmd")
      .evaluate((element) => getComputedStyle(element).animationTimingFunction);
    expect(timing).toContain("steps");
  }
});

test("the rail, role dots and sticky names use scroll-driven CSS when supported", async ({
  page,
}) => {
  await page.goto("/en");

  const supportsTimelines = await page.evaluate(() => CSS.supports("animation-timeline: view()"));
  test.skip(!supportsTimelines, "this browser has no CSS scroll-driven animations");

  const state = await page.evaluate(() => {
    const rail = getComputedStyle(document.querySelector(".xp") as HTMLElement, "::after");
    const head = getComputedStyle(document.querySelector(".xp-now") as HTMLElement);
    const dot = getComputedStyle(document.querySelector(".xp-role") as HTMLElement, "::before");
    const company = getComputedStyle(
      document.querySelector(".xp-co > div:first-child") as HTMLElement,
    );

    return {
      railAnimation: rail.animationName,
      railTimeline: rail.getPropertyValue("animation-timeline"),
      headAnimation: head.animationName,
      dotAnimation: dot.animationName,
      companyPosition: company.position,
    };
  });

  expect(state.railAnimation).toBe("rail-fill");
  expect(state.railTimeline).toContain("--xp");
  expect(state.headAnimation).toBe("rail-head");
  expect(state.dotAnimation).toBe("dot-on");
  expect(state.companyPosition).toBe("sticky");
});

test("serves the French experience from the message files", async ({ page }) => {
  await page.goto("/fr");

  await expect(page.getByRole("heading", { level: 2, name: "Expérience" })).toBeVisible();
  await expect(page.locator("#experience .xp-co h3").first()).toHaveText("Chiliz");
  await expect(page.locator("#experience .xp-meta").first()).toContainText("100 % télétravail");
  await expect(page.locator("#experience .xp-role h4").first()).toHaveText(
    "Ingénieur Blockchain, équipe Core Protocol",
  );

  await setMode(page, "terminal");
  await expect(page.locator("#experience .tcmd")).toHaveText("cd ~/experience");
});
