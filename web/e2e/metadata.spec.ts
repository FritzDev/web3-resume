import { expect, test } from "@playwright/test";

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
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonical).not.toBeNull();
    const origin = new URL(canonical as string).origin;
    expect(origin).toMatch(/^https?:\/\//);

    await expect(page).toHaveTitle(copy.title);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      copy.description,
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `${origin}/${locale}`,
    );

    for (const [language, path] of [
      ["en", "/en"],
      ["fr", "/fr"],
      ["x-default", "/en"],
    ] as const) {
      await expect(page.locator(`link[rel="alternate"][hreflang="${language}"]`)).toHaveAttribute(
        "href",
        `${origin}${path}`,
      );
    }

    const image = `${origin}/og-image.png`;

    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", copy.title);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
      "content",
      copy.description,
    );
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      "content",
      `${origin}/${locale}`,
    );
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

test("serves sitemap.xml with both locales and their alternates", async ({ request, page }) => {
  await page.goto("/en");
  const origin = new URL(
    (await page.locator('link[rel="canonical"]').getAttribute("href")) as string,
  ).origin;

  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("xml");

  const body = await response.text();
  for (const locale of ["en", "fr"]) {
    expect(body).toContain(`<loc>${origin}/${locale}</loc>`);
  }
  expect(body).toContain('hreflang="en"');
  expect(body).toContain('hreflang="fr"');
  expect(body).toContain('hreflang="x-default"');
});

test("serves robots.txt pointing at the sitemap", async ({ request, page }) => {
  await page.goto("/en");
  const origin = new URL(
    (await page.locator('link[rel="canonical"]').getAttribute("href")) as string,
  ).origin;

  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");

  const body = await response.text();
  expect(body).toMatch(/User-Agent: \*/i);
  expect(body).toContain("Allow: /");
  expect(body).toContain(`Sitemap: ${origin}/sitemap.xml`);
  expect(body).toContain(`Host: ${origin}`);
});

test("serves the static Open Graph image", async ({ request }) => {
  const response = await request.get("/og-image.png");

  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");
  expect((await response.body()).byteLength).toBeGreaterThan(10_000);
});
