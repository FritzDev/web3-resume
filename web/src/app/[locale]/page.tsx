import { getLocale, getTranslations } from "next-intl/server";
import { ExperienceSection } from "@/components/experience-section";
import { Hero, type HeroCopy } from "@/components/hero";
import { SiteHeader } from "@/components/site-header";
import { getResumeContent } from "@/content";
import { isLocale } from "@/i18n/locale-url";
import { routing } from "@/i18n/routing";

export default async function HomePage() {
  const locale = await getLocale();
  const [site, hero, ui, experience] = await Promise.all([
    getTranslations("site"),
    getTranslations("site.hero"),
    getTranslations("ui"),
    getTranslations("site.experience"),
  ]);
  const content = getResumeContent(isLocale(locale) ? locale : routing.defaultLocale);

  const copy: HeroCopy = {
    name: site("name"),
    role: ui("title"),
    pitch: ui("pitch"),
    location: site("location"),
    locationLabel: ui("locationLabel"),
    contact: ui("contact"),
    newTab: ui("newTab"),
    linkedin: hero("linkedin"),
    photoAlt: ui("photoAlt"),
    photoAltPx: ui("photoAltPx"),
    comment: ui("comment"),
    commands: {
      whoami: hero("commands.whoami"),
      role: hero("commands.role"),
      about: hero("commands.about"),
      location: hero("commands.location"),
    },
    portrait: {
      file: hero("portrait.file"),
      size: hero("portrait.size"),
    },
  };

  return (
    <>
      <SiteHeader nav={content.nav} />
      <main>
        <Hero copy={copy} />
        <ExperienceSection
          companies={content.experience}
          number={experience("number")}
          title={ui("h.xp")}
          command={experience("command")}
        />
      </main>
      <footer className="placeholder-footer">
        <p>{site("name")}</p>
        <p>{site("legal")}</p>
      </footer>
    </>
  );
}
