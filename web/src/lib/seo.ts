import type { Metadata, MetadataRoute } from "next";
import { type Locale, routing } from "@/i18n/routing";
import { DOCUMENT_PATHS, type DocumentKind } from "@/lib/documents";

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

/**
 * Every locale's URL for a page (the home page when `path` is empty), plus the
 * default one for unmatched visitors.
 */
function languageAlternates(siteUrl: URL, path = ""): Record<string, string> {
  const languages = Object.fromEntries(
    routing.locales.map((locale) => [locale, pathUrl(siteUrl, `/${locale}${path}`)]),
  );

  return {
    ...languages,
    "x-default": pathUrl(siteUrl, `/${routing.defaultLocale}${path}`),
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
  return buildPageMetadata(input, "");
}

/** The privacy policy or the legal notice: its own title, canonical URL and alternates. */
export function buildDocumentMetadata(input: PageMetadataInput & { kind: DocumentKind }): Metadata {
  return buildPageMetadata(input, DOCUMENT_PATHS[input.kind]);
}

function buildPageMetadata(input: PageMetadataInput, path: string): Metadata {
  const canonical = pathUrl(input.siteUrl, `/${input.locale}${path}`);
  const layout = buildLayoutMetadata(input);

  return {
    ...layout,
    alternates: {
      canonical,
      languages: languageAlternates(input.siteUrl, path),
    },
    openGraph: layout.openGraph === null ? undefined : { ...layout.openGraph, url: canonical },
  };
}

/**
 * The home page and the two document pages, one entry per locale, each listing
 * the other language as an alternate.
 */
export function buildSitemap(siteUrl: URL): MetadataRoute.Sitemap {
  const pages = [
    { path: "", changeFrequency: "monthly" as const, priority: { main: 1, other: 0.8 } },
    ...Object.values(DOCUMENT_PATHS).map((path) => ({
      path: path as string,
      changeFrequency: "yearly" as const,
      priority: { main: 0.3, other: 0.3 },
    })),
  ];

  return pages.flatMap(({ path, changeFrequency, priority }) => {
    const languages = languageAlternates(siteUrl, path);

    return routing.locales.map((locale) => ({
      url: pathUrl(siteUrl, `/${locale}${path}`),
      changeFrequency,
      priority: locale === routing.defaultLocale ? priority.main : priority.other,
      alternates: { languages },
    }));
  });
}

/** Robots allows the public page and points crawlers at the localized sitemap. */
export function buildRobots(siteUrl: URL): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/" }],
    sitemap: pathUrl(siteUrl, "/sitemap.xml"),
    host: siteUrl.origin,
  };
}
