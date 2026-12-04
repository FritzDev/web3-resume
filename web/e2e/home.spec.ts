import { expect, test } from "@playwright/test";

test("says the site is under construction", async ({ page }) => {
  const response = await page.goto("/");

  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Portfolio under construction");
  await expect(page.getByRole("link", { name: "Follow the project on GitHub" })).toBeVisible();
  await expect(page.locator("footer")).toContainText(
    "Portions © 2025 Reown, Inc. All Rights Reserved.",
  );
});

test("fits a 360 px wide viewport without horizontal scrolling", async ({ page }) => {
  await page.goto("/");

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );

  expect(overflow).toBeLessThanOrEqual(0);
});
