import type { Locale } from "@/i18n/routing";
import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import { type ResumeContent, resumeContentSchema } from "./schema";

/**
 * Structured copy for the resume sections, typed by `resumeContentSchema`.
 * Parsed once per server process; a malformed kit file fails at startup rather
 * than halfway through a render.
 */
const contentByLocale: Record<Locale, ResumeContent> = {
  en: resumeContentSchema.parse(en),
  fr: resumeContentSchema.parse(fr),
};

export function getResumeContent(locale: Locale): ResumeContent {
  return contentByLocale[locale];
}
