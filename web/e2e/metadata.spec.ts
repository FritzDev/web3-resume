import { expect, test } from "@playwright/test";
import { E2E_SITE_URL } from "./site";

const COPY = {
  en: {
    title: "François Grignon — Backend & Blockchain Engineer",
    description:
      "Personal resume site of François Grignon, Backend & Blockchain Engineer. Under construction.",
  },
  fr: {
    title: "François Grignon — Ingénieur Backend & Blockchain",
    description:
      "Site CV personnel de François Grignon, ingénieur Backend & Blockchain. En construction.",
  },
} as const;

for (const locale of ["en", "fr"] as const) {
  test(`serves localized title, canonical, hreflang and social cards (${locale})`, async ({
    page,
  }) => {
    await page.goto(`/${locale}`);

    const copy = COPY[locale];
    const canonical = `${E2E_SITE_URL}/${locale}`;

    await expect(page).toHaveTitle(copy.title);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      copy.description,
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", canonical);

    for (const [language, path] of [
      ["en", "/en"],
      ["fr", "/fr"],
      ["x-default", "/en"],
    ] as const) {
      await expect(page.locator(`link[rel="alternate"][hreflang="${language}"]`)).toHaveAttribute(
        "href",
        `${E2E_SITE_URL}${path}`,
      );
    }

    const image = `${E2E_SITE_URL}/og-image.png`;

    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", copy.title);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
      "content",
      copy.description,
    );
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", canonical);
    await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "website");
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", image);
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute(
      "content",
      "1200",
    );
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute(
      "content",
      "630",
    );

    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      "content",
      "summary_large_image",
    );
    await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute("content", copy.title);
    await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute("content", image);

    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", /icon\.svg/);
  });
}

test("keeps the canonical and og:url off routes that are not the home page", async ({ page }) => {
  // The localized 404.
  await page.goto("/fr/inconnu");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page introuvable");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);

  // The development gallery, which exists in the Playwright build.
  await page.goto("/en/dev/pov-states");
  await expect(page.locator(".pov-gallery")).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
});

test("serves sitemap.xml with both locales and their alternates", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("xml");

  const body = await response.text();
  for (const locale of ["en", "fr"]) {
    expect(body).toContain(`<loc>${E2E_SITE_URL}/${locale}</loc>`);
  }
  expect(body).toContain('hreflang="en"');
  expect(body).toContain('hreflang="fr"');
  expect(body).toContain('hreflang="x-default"');
});

test("serves robots.txt pointing at the sitemap", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");

  const body = await response.text();
  expect(body).toMatch(/User-Agent: \*/i);
  expect(body).toContain("Allow: /");
  expect(body).toContain(`Sitemap: ${E2E_SITE_URL}/sitemap.xml`);
  expect(body).toContain(`Host: ${E2E_SITE_URL}`);
});

test("serves the static Open Graph image", async ({ request }) => {
  const response = await request.get("/og-image.png");

  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");
  expect((await response.body()).byteLength).toBeGreaterThan(10_000);
});
