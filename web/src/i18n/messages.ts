import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import siteEn from "../../messages/site/en.json";
import siteFr from "../../messages/site/fr.json";
import type { Locale } from "./routing";

/**
 * The kit's content (`messages/<locale>.json`) plus site-only copy
 * (`messages/site/<locale>.json`). Kept together so the request config and the
 * layout cannot disagree about what a locale translates to.
 */
const messagesByLocale = {
  en: { ...en, site: siteEn },
  fr: { ...fr, site: siteFr },
} satisfies Record<Locale, unknown>;

export function getMessagesForLocale(locale: Locale) {
  return messagesByLocale[locale];
}
