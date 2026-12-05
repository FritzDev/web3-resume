import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Contact, type ContactCopy } from "@/components/contact";
import { Education, type EducationCopy } from "@/components/education";
import { ExperienceSection } from "@/components/experience-section";
import { Expertise, type ExpertiseCopy } from "@/components/expertise";
import { type GitHubCopy, GitHubSection } from "@/components/github-section";
import { Hero, type HeroCopy } from "@/components/hero";
import { ProofOfVisitSection } from "@/components/proof-of-visit-section";
import { type FooterCopy, SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { getResumeContent } from "@/content";
import { buildSampleGitHubSummary } from "@/content/github-sample";
import type { ResumeContent } from "@/content/schema";
import { isLocale } from "@/i18n/locale-url";
import { routing } from "@/i18n/routing";
import { getPovChainSetup } from "@/lib/chains/registry";
import { getSiteUrl } from "@/lib/env";
import { buildHomeMetadata } from "@/lib/seo";

/**
 * The heading number, terminal command and label for a section, all derived from
 * the kit's navigation so the page never keeps a second copy of them.
 */
function sectionNav(
  content: ResumeContent,
  href: string,
): { number: string; command: string; label: string } {
  const index = content.nav.findIndex((navItem) => navItem.href === href);
  const item = content.nav[index];

  if (item === undefined) {
    throw new Error(`No navigation entry for ${href}`);
  }

  return {
    number: String(index + 1).padStart(2, "0"),
    command: `cd ~/${item.terminalPath.replace(/^\.\//, "")}`,
    label: item.label,
  };
}

/** The home page owns the canonical URL and the hreflang alternates. */
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const t = await getTranslations("site");

  return buildHomeMetadata({
    locale: isLocale(locale) ? locale : routing.defaultLocale,
    siteUrl: getSiteUrl(),
    title: t("title"),
    description: t("description"),
    siteName: t("name"),
  });
}

export default async function HomePage() {
  const locale = await getLocale();
  const [site, hero, ui, githubSection, proof, contactT] = await Promise.all([
    getTranslations("site"),
    getTranslations("site.hero"),
    getTranslations("ui"),
    getTranslations("site.github"),
    getTranslations("site.proofOfVisit"),
    getTranslations("site.contact"),
  ]);
  const content = getResumeContent(isLocale(locale) ? locale : routing.defaultLocale);
  const { chains, defaultChainId } = getPovChainSetup();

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

  const expertiseNav = sectionNav(content, "#expertise");

  const expertise: ExpertiseCopy = {
    heading: {
      id: "h-expertise",
      number: expertiseNav.number,
      command: expertiseNav.command,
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

  const educationNav = sectionNav(content, "#education");

  const education: EducationCopy = {
    heading: {
      id: "h-education",
      number: educationNav.number,
      command: educationNav.command,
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

  const contactNav = sectionNav(content, "#contact");

  const contactCopy: ContactCopy = {
    heading: {
      id: "h-contact",
      number: contactNav.number,
      title: contactNav.label,
      command: contactT("command"),
    },
    lede: ui("ctLede"),
    or: ui("ctOr"),
    linkedin: hero("linkedin"),
    newTab: ui("newTab"),
    labels: {
      name: ui("fName"),
      email: ui("fEmail"),
      reason: ui("fReason"),
      message: ui("fMsg"),
    },
    placeholders: {
      name: ui("phName"),
      email: ui("phEmail"),
      message: ui("phMsg"),
    },
    reasons: content.contactReasons.map((reason, index) => ({
      value: reason,
      label: ui(`reasons.${index}`),
    })),
    send: ui("send"),
    sending: ui("sending"),
    allRequired: ui("allReq"),
    validation: {
      name: contactT("validation.name"),
      email: contactT("validation.email"),
      message: contactT("validation.message"),
    },
    error: {
      title: ui("errT"),
      body: ui("errB"),
    },
    success: {
      title: ui("okT"),
      body: ui("okB"),
      another: ui("another"),
    },
  };

  const footer: FooterCopy = {
    name: site("name"),
    role: ui("title"),
    location: site("location"),
    linkedin: hero("linkedin"),
    newTab: ui("newTab"),
    privacyHeading: ui("privH"),
    privacy: ui("priv"),
    copyright: site("copyright"),
    legal: site("legal"),
  };

  return (
    <>
      <SiteHeader nav={content.nav} />
      <main id="main" tabIndex={-1}>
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
          chains={chains}
          defaultChainId={defaultChainId}
        />
        <Contact copy={contactCopy} />
      </main>
      <SiteFooter copy={footer} />
    </>
  );
}
