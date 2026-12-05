import { hasLocale } from "next-intl";
import { type Locale, routing } from "./routing";

export function isLocale(value: unknown): value is Locale {
  return hasLocale(routing.locales, value);
}

/**
 * Point a path at another locale, keeping the rest of it. `/en/experience`
 * becomes `/fr/experience`; a path without a locale (`/`, `/proof-of-visit`)
 * gains one.
 */
export function localizePathname(pathname: string, locale: Locale): string {
  const withLeadingSlash = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const segments = withLeadingSlash.split("/").filter(Boolean);

  if (isLocale(segments[0])) {
    segments.shift();
  }

  const rest = segments.length > 0 ? `/${segments.join("/")}` : "";
  return `/${locale}${rest}`;
}

/**
 * The URL the language toggle should link to: the same page in the other
 * supported locale. The toggle UI itself arrives with the header.
 */
export function getLanguageSwitch(
  pathname: string,
  currentLocale: Locale,
): { locale: Locale; href: string } {
  const otherLocale = routing.locales.find((locale) => locale !== currentLocale);
  if (!otherLocale) {
    throw new Error(`No other locale is configured besides "${currentLocale}".`);
  }

  return { locale: otherLocale, href: localizePathname(pathname, otherLocale) };
}
