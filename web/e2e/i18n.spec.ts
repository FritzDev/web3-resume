import { expect, test } from "@playwright/test";

test.describe("French browser", () => {
  test.use({ locale: "fr-FR" });

  test("redirects / to the visitor's preferred language", async ({ page }) => {
    const response = await page.goto("/");

    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe("/fr");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  });
});

test.describe("German browser", () => {
  test.use({ locale: "de-DE" });

  test("falls back to English for a language the site does not offer", async ({ page }) => {
    await page.goto("/");

    expect(new URL(page.url()).pathname).toBe("/en");
  });
});

test("sets no locale cookie, as the privacy note promises", async ({ page, context }) => {
  await page.goto("/");
  await page.goto("/fr");
  await page.goto("/en");

  expect(await context.cookies()).toEqual([]);
});

test("serves the English hero and experience at /en", async ({ page }) => {
  const response = await page.goto("/en");

  expect(response?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("François Grignon");
  await expect(page.locator(".eyebrow")).toHaveText("Backend & Blockchain Engineer");
  await expect(page.locator(".pitch")).toContainText("7+ years of experience");
  await expect(page.getByRole("heading", { level: 2, name: "Experience" })).toBeVisible();
  await expect(page.locator("#experience .bul li").first()).toContainText("Chiliz Chain client");
});

test("serves the French hero and experience at /fr", async ({ page }) => {
  const response = await page.goto("/fr");

  expect(response?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("François Grignon");
  await expect(page.locator(".eyebrow")).toHaveText("Ingénieur Backend & Blockchain");
  await expect(page.locator(".pitch")).toContainText("7+ ans d’expérience");
  await expect(page.getByRole("heading", { level: 2, name: "Expérience" })).toBeVisible();
  await expect(page.locator("#experience .xp-role h4").first()).toHaveText(
    "Ingénieur Blockchain, équipe Core Protocol",
  );
  await expect(page.locator("footer")).toContainText(
    "Portions © 2025 Reown, Inc. All Rights Reserved.",
  );
});

test("sends an unknown locale to the 404 page", async ({ page }) => {
  const response = await page.goto("/de");

  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
});

test("renders the translated 404 for an unknown path inside a locale", async ({ page }) => {
  const response = await page.goto("/fr/inconnu");

  expect(response?.status()).toBe(404);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page introuvable");
  await expect(page.getByRole("link", { name: "Retour à l’accueil" })).toHaveAttribute(
    "href",
    "/fr",
  );
});

test("treats a dotted path as a page, not a static file", async ({ page }) => {
  // The middleware used to skip every path with a dot, so /foo.bar reached the framework's
  // unlocalized 404 shell instead of the localized page.
  const response = await page.goto("/foo.bar");

  expect(new URL(page.url()).pathname).toBe("/en/foo.bar");
  expect(response?.status()).toBe(404);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
});
