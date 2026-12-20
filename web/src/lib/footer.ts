import type { FooterCopy } from "@/components/site-footer";
import { getMessagesForLocale } from "@/i18n/messages";
import type { Locale } from "@/i18n/routing";
import { documentPath } from "@/lib/documents";

/**
 * The footer's copy for a locale, shared by the home page and the document
 * pages so the three never disagree about the note or the links.
 */
export function buildFooterCopy(locale: Locale): FooterCopy {
  const { site, ui } = getMessagesForLocale(locale);

  return {
    name: site.name,
    role: ui.title,
    location: site.location,
    linkedin: site.hero.linkedin,
    newTab: ui.newTab,
    privacyHeading: ui.privH,
    privacy: site.footer.privacy,
    linksLabel: site.footer.linksLabel,
    privacyLink: { label: site.footer.privacyLink, href: documentPath(locale, "privacy") },
    legalLink: { label: site.footer.legalLink, href: documentPath(locale, "legalNotice") },
    copyright: site.copyright,
    legal: site.legal,
  };
}
