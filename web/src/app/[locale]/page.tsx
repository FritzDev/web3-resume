import { getLocale, getTranslations } from "next-intl/server";
import { Education, type EducationCopy } from "@/components/education";
import { ExperienceSection } from "@/components/experience-section";
import { Expertise, type ExpertiseCopy } from "@/components/expertise";
import { type GitHubCopy, GitHubSection } from "@/components/github-section";
import { Hero, type HeroCopy } from "@/components/hero";
import { ProofOfVisitSection } from "@/components/proof-of-visit-section";
import { SiteHeader } from "@/components/site-header";
import { getResumeContent } from "@/content";
import { buildSampleGitHubSummary } from "@/content/github-sample";
import type { ResumeContent } from "@/content/schema";
import { isLocale } from "@/i18n/locale-url";
import { routing } from "@/i18n/routing";
import { DEFAULT_POV_CHAIN_ID, POV_CHAINS } from "@/lib/chains";

/**
 * The heading number and terminal command for a section, both derived from the
 * kit's navigation so the page never keeps a second copy of them.
 */
function sectionNav(content: ResumeContent, href: string): { number: string; command: string } {
  const index = content.nav.findIndex((navItem) => navItem.href === href);
  const item = content.nav[index];

  if (item === undefined) {
    throw new Error(`No navigation entry for ${href}`);
  }

  return {
    number: String(index + 1).padStart(2, "0"),
    command: `cd ~/${item.terminalPath.replace(/^\.\//, "")}`,
  };
}

export default async function HomePage() {
  const locale = await getLocale();
  const [site, hero, ui, githubSection, proof] = await Promise.all([
    getTranslations("site"),
    getTranslations("site.hero"),
    getTranslations("ui"),
    getTranslations("site.github"),
    getTranslations("site.proofOfVisit"),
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

  const experienceNav = sectionNav(content, "#experience");
  const proofNav = sectionNav(content, "#proof-of-visit");

  const expertise: ExpertiseCopy = {
    heading: {
      id: "h-expertise",
      ...sectionNav(content, "#expertise"),
      title: ui("h.sk"),
    },
    groups: content.expertise,
  };

  const githubNav = sectionNav(content, "#github");

  const githubCopy: GitHubCopy = {
    number: githubNav.number,
    title: githubSection("title"),
    command: githubNav.command,
    sampleData: ui("sampleData"),
    viewProfile: ui("viewProfile"),
    newTab: ui("newTab"),
    mainLanguages: ui("mainLangs"),
    contributions: ui("contrib"),
    calendarAlt: ui("calAlt"),
    less: ui("less"),
    more: ui("more"),
    repositories: ui("repos"),
    placeholderName: ui("phRepo"),
    open: ui("open"),
  };

  const education: EducationCopy = {
    heading: {
      id: "h-education",
      ...sectionNav(content, "#education"),
      title: ui("h.ed"),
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
          number={experienceNav.number}
          title={ui("h.xp")}
          command={experienceNav.command}
        />
        <Expertise {...expertise} />
        <GitHubSection summary={buildSampleGitHubSummary(content.github)} {...githubCopy} />
        <Education {...education} />
        <ProofOfVisitSection
          facts={content.proofOfVisitFacts}
          number={proofNav.number}
          title={proof("title")}
          command={proofNav.command}
          lede={ui("povLede")}
          artNote={ui("povArtNote")}
          chains={POV_CHAINS}
          defaultChainId={DEFAULT_POV_CHAIN_ID}
        />
      </main>
      <footer className="placeholder-footer">
        <p>{site("name")}</p>
        <p>{site("legal")}</p>
      </footer>
    </>
  );
}
