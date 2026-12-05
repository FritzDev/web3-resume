import { describe, expect, it } from "vitest";
import { buildHomeMetadata, buildLayoutMetadata, buildRobots, buildSitemap, OG_IMAGE } from "./seo";

const siteUrl = new URL("https://resume.test");

const input = {
  siteUrl,
  title: "Sentinel title",
  description: "Sentinel description",
  siteName: "Sentinel site",
} as const;

describe("buildLayoutMetadata", () => {
  it("sets the shared title, description and social card defaults", () => {
    const metadata = buildLayoutMetadata({ ...input, locale: "fr" });

    expect(metadata.metadataBase?.toString()).toBe("https://resume.test/");
    expect(metadata.title).toBe(input.title);
    expect(metadata.description).toBe(input.description);
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      title: input.title,
      description: input.description,
      locale: "fr_FR",
      alternateLocale: ["en_US"],
    });
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image", title: input.title });
  });

  it("claims no canonical URL, so a 404 or a dev page is not the home page", () => {
    const metadata = buildLayoutMetadata({ ...input, locale: "en" });

    expect(metadata.alternates).toBeUndefined();
    expect(metadata.openGraph).not.toHaveProperty("url");
  });
});

describe("buildHomeMetadata", () => {
  it("points the canonical and hreflang links at the locale's home page", () => {
    const metadata = buildHomeMetadata({ ...input, locale: "fr" });

    expect(metadata.metadataBase?.toString()).toBe("https://resume.test/");
    expect(metadata.title).toBe(input.title);
    expect(metadata.description).toBe(input.description);
    expect(metadata.alternates?.canonical).toBe("https://resume.test/fr");
    expect(metadata.alternates?.languages).toEqual({
      en: "https://resume.test/en",
      fr: "https://resume.test/fr",
      "x-default": "https://resume.test/en",
    });
  });

  it("gives every locale an Open Graph card and a Twitter card", () => {
    for (const [locale, tag, alternate] of [
      ["en", "en_US", ["fr_FR"]],
      ["fr", "fr_FR", ["en_US"]],
    ] as const) {
      const metadata = buildHomeMetadata({ ...input, locale });
      const image = `https://resume.test${OG_IMAGE.path}`;

      expect(metadata.openGraph).toMatchObject({
        type: "website",
        siteName: input.siteName,
        title: input.title,
        description: input.description,
        url: `https://resume.test/${locale}`,
        locale: tag,
        alternateLocale: alternate,
        images: [
          {
            url: image,
            width: OG_IMAGE.width,
            height: OG_IMAGE.height,
            alt: input.title,
          },
        ],
      });

      expect(metadata.twitter).toMatchObject({
        card: "summary_large_image",
        title: input.title,
        description: input.description,
        images: [image],
      });
    }
  });
});

describe("buildSitemap", () => {
  it("lists both locales with the other language as an alternate", () => {
    const languages = {
      en: "https://resume.test/en",
      fr: "https://resume.test/fr",
      "x-default": "https://resume.test/en",
    };

    expect(buildSitemap(siteUrl)).toEqual([
      {
        url: "https://resume.test/en",
        changeFrequency: "monthly",
        priority: 1,
        alternates: { languages },
      },
      {
        url: "https://resume.test/fr",
        changeFrequency: "monthly",
        priority: 0.8,
        alternates: { languages },
      },
    ]);
  });
});

describe("buildRobots", () => {
  it("allows the page and points at the sitemap", () => {
    expect(buildRobots(siteUrl)).toEqual({
      rules: [{ userAgent: "*", allow: "/" }],
      sitemap: "https://resume.test/sitemap.xml",
      host: "https://resume.test",
    });
  });
});
