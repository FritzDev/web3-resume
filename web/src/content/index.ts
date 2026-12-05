import type { Locale } from "@/i18n/routing";
import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import { type ResumeContent, resumeContentSchema } from "./schema";

/**
 * Structured copy for the resume sections, typed by `resumeContentSchema`.
 * Parsed on first import, so a malformed kit file fails before the first render
 * that reads it; `content.test.ts` catches it in CI without waiting for a build.
 */
const contentByLocale: Record<Locale, ResumeContent> = {
  en: resumeContentSchema.parse(en),
  fr: resumeContentSchema.parse(fr),
};

export function getResumeContent(locale: Locale): ResumeContent {
  return contentByLocale[locale];
}
