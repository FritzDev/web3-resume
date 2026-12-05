import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Education, type EducationCopy } from "@/components/education";
import { ExperienceSection } from "@/components/experience-section";
import { Expertise, type ExpertiseCopy } from "@/components/expertise";
import { Hero, type HeroCopy } from "@/components/hero";
import { SiteHeader } from "@/components/site-header";
import { getResumeContent } from "@/content";
import type { ResumeContent } from "@/content/schema";
import { isLocale } from "@/i18n/locale-url";

/** Build the terminal heading command from the kit's navigation, never a literal path. */
function sectionCommand(content: ResumeContent, href: string): string {
  const item = content.nav.find((navItem) => navItem.href === href);

  if (item === undefined) {
    throw new Error(`No navigation entry for ${href}`);
  }

  return `cd ~/${item.terminalPath.replace(/^\.\//, "")}`;
}

export default async function HomePage() {
  const locale = await getLocale();
  if (!isLocale(locale)) {
    notFound();
  }
  const [site, hero, ui, experience] = await Promise.all([
    getTranslations("site"),
    getTranslations("site.hero"),
    getTranslations("ui"),
    getTranslations("site.experience"),
  ]);
  const content = getResumeContent(locale);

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

  const expertise: ExpertiseCopy = {
    heading: {
      id: "h-expertise",
      number: "02",
      title: ui("h.sk"),
      command: sectionCommand(content, "#expertise"),
    },
    groups: content.expertise,
  };

  const education: EducationCopy = {
    heading: {
      id: "h-education",
      number: "04",
      title: ui("h.ed"),
      command: sectionCommand(content, "#education"),
    },
    labels: {
      education: ui("eduH"),
      languages: ui("langH"),
      interests: ui("intH"),
    },
    education: content.education,
    languages: content.languages,
    interests: content.interests,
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
        <Expertise {...expertise} />
        <Education {...education} />
      </main>
      <footer className="placeholder-footer">
        <p>{site("name")}</p>
        <p>{site("legal")}</p>
      </footer>
    </>
  );
}
