import { describe, expect, it } from "vitest";
import { routing } from "@/i18n/routing";
import { getResumeContent } from "./index";

const ASCII_PATH = /^\.\/[a-z0-9-]+$/;

describe("getResumeContent", () => {
  it.each(routing.locales)("parses the %s structured content", (locale) => {
    const content = getResumeContent(locale);

    expect(content.experience.length).toBeGreaterThan(0);
    expect(content.expertise.length).toBeGreaterThan(0);
    expect(content.contactReasons).toEqual(["job", "freelance", "other"]);
  });

  it.each(routing.locales)("keeps every %s terminal path ASCII", (locale) => {
    for (const item of getResumeContent(locale).nav) {
      expect(item.terminalPath).toMatch(ASCII_PATH);
    }
  });

  it("uses the kit's French terminal paths", () => {
    const paths = getResumeContent("fr").nav.map((item) => item.terminalPath);

    expect(paths).toContain("./competences");
    expect(paths).toContain("./formation");
  });

  it("keeps the navigation in the kit's section order", () => {
    const en = getResumeContent("en");

    expect(en.nav.map((item) => item.label)).toEqual([
      "Experience",
      "Expertise",
      "GitHub",
      "Education",
      "Proof of Visit",
      "Contact",
    ]);
    expect(en.nav.map((item) => item.href)).toEqual([
      "#experience",
      "#expertise",
      "#github",
      "#education",
      "#proof-of-visit",
      "#contact",
    ]);
  });
});
