import type { Metadata, MetadataRoute } from "next";
import { type Locale, routing } from "@/i18n/routing";

/** The static social card in `web/public`, drawn from the design kit's palette. */
export const OG_IMAGE = {
  path: "/og-image.png",
  width: 1200,
  height: 630,
} as const;

/** Open Graph wants a language_TERRITORY tag, not the route's bare locale. */
const OG_LOCALE: Record<Locale, string> = {
  en: "en_US",
  fr: "fr_FR",
};

export type PageMetadataInput = {
  locale: Locale;
  /** Public origin of the site, from `SITE_URL`. */
  siteUrl: URL;
  title: string;
  description: string;
  siteName: string;
};

function pathUrl(siteUrl: URL, path: string): string {
  return new URL(path, siteUrl.origin).toString();
}

/** Every locale's URL for the home page, plus the default one for unmatched visitors. */
function languageAlternates(siteUrl: URL): Record<string, string> {
  const languages = Object.fromEntries(
    routing.locales.map((locale) => [locale, pathUrl(siteUrl, `/${locale}`)]),
  );

  return {
    ...languages,
    "x-default": pathUrl(siteUrl, `/${routing.defaultLocale}`),
  };
}

/**
 * Title, description, Open Graph and Twitter tags shared by every route under
 * the locale layout. No canonical or `og:url` here: those belong to the page
 * that owns the content, or the 404 and the dev gallery would claim to be the
 * home page.
 */
export function buildLayoutMetadata({
  locale,
  siteUrl,
  title,
  description,
  siteName,
}: PageMetadataInput): Metadata {
  const image = pathUrl(siteUrl, OG_IMAGE.path);
  const alternateLocale = routing.locales
    .filter((other) => other !== locale)
    .map((other) => OG_LOCALE[other]);

  return {
    metadataBase: siteUrl,
    title,
    description,
    openGraph: {
      type: "website",
      siteName,
      title,
      description,
      locale: OG_LOCALE[locale],
      alternateLocale,
      images: [
        {
          url: image,
          width: OG_IMAGE.width,
          height: OG_IMAGE.height,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

/**
 * The home page: the layout's shared tags plus its canonical URL and the
 * hreflang alternates. `siteUrl` is absolute so the tags are complete before
 * Next adds `metadataBase`.
 */
export function buildHomeMetadata(input: PageMetadataInput): Metadata {
  const canonical = pathUrl(input.siteUrl, `/${input.locale}`);
  const layout = buildLayoutMetadata(input);

  return {
    ...layout,
    alternates: {
      canonical,
      languages: languageAlternates(input.siteUrl),
    },
    openGraph: layout.openGraph === null ? undefined : { ...layout.openGraph, url: canonical },
  };
}

/** One home-page entry per locale, each listing the other language as an alternate. */
export function buildSitemap(siteUrl: URL): MetadataRoute.Sitemap {
  const languages = languageAlternates(siteUrl);

  return routing.locales.map((locale) => ({
    url: pathUrl(siteUrl, `/${locale}`),
    changeFrequency: "monthly",
    priority: locale === routing.defaultLocale ? 1 : 0.8,
    alternates: { languages },
  }));
}

/** Robots allows the public page and points crawlers at the localized sitemap. */
export function buildRobots(siteUrl: URL): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/" }],
    sitemap: pathUrl(siteUrl, "/sitemap.xml"),
    host: siteUrl.origin,
  };
}
