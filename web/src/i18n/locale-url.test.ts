import { describe, expect, it } from "vitest";
import { getLanguageSwitch, isLocale, localizePathname } from "./locale-url";
import { routing } from "./routing";

describe("isLocale", () => {
  it("accepts the configured locales only", () => {
    for (const locale of routing.locales) {
      expect(isLocale(locale)).toBe(true);
    }
    expect(isLocale("de")).toBe(false);
    expect(isLocale("")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe("localizePathname", () => {
  it("replaces an existing locale prefix", () => {
    expect(localizePathname("/en", "fr")).toBe("/fr");
    expect(localizePathname("/en/experience", "fr")).toBe("/fr/experience");
    expect(localizePathname("/fr/formation", "en")).toBe("/en/formation");
  });

  it("adds a prefix to a path that has none", () => {
    expect(localizePathname("/", "fr")).toBe("/fr");
    expect(localizePathname("/proof-of-visit", "fr")).toBe("/fr/proof-of-visit");
    expect(localizePathname("experience", "fr")).toBe("/fr/experience");
  });

  it("does not treat a page named like a locale as a prefix twice", () => {
    expect(localizePathname("/en/en", "en")).toBe("/en/en");
  });
});

describe("getLanguageSwitch", () => {
  it("points at the same page in the other locale", () => {
    expect(getLanguageSwitch("/en", "en")).toEqual({ locale: "fr", href: "/fr" });
    expect(getLanguageSwitch("/fr/education", "fr")).toEqual({
      locale: "en",
      href: "/en/education",
    });
  });

  it("works from an unprefixed path, as the header may see after a redirect", () => {
    expect(getLanguageSwitch("/", "en")).toEqual({ locale: "fr", href: "/fr" });
  });

  it("keeps the ASCII terminal path of the other locale", () => {
    expect(getLanguageSwitch("/en/expertise", "en")).toEqual({
      locale: "fr",
      href: "/fr/expertise",
    });
    expect(getLanguageSwitch("/fr/competences", "fr")).toEqual({
      locale: "en",
      href: "/en/competences",
    });
  });
});
