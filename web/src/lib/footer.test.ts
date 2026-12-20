import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import siteEn from "../../messages/site/en.json";
import siteFr from "../../messages/site/fr.json";
import { buildFooterCopy } from "./footer";
import { EMAIL_PATTERN, findPhoneNumber } from "./pii";

describe("buildFooterCopy", () => {
  it.each([
    ["en", en, siteEn],
    ["fr", fr, siteFr],
  ] as const)("builds the %s footer from the message files", (locale, kit, site) => {
    const copy = buildFooterCopy(locale);

    expect(copy).toMatchObject({
      name: site.name,
      role: kit.ui.title,
      privacyHeading: kit.ui.privH,
      privacy: site.footer.privacy,
      linksLabel: site.footer.linksLabel,
      copyright: site.copyright,
      legal: "Portions © 2025 Reown, Inc. All Rights Reserved",
    });
    expect(copy.privacyLink).toEqual({
      label: site.footer.privacyLink,
      href: `/${locale}/privacy`,
    });
    expect(copy.legalLink).toEqual({ label: site.footer.legalLink, href: `/${locale}/legal` });
  });

  it("states the cookie and on-chain facts the privacy policy details, not the kit's draft", () => {
    expect(buildFooterCopy("en").privacy).not.toBe(en.ui.priv);
    expect(buildFooterCopy("fr").privacy).not.toBe(fr.ui.priv);
    expect(buildFooterCopy("en").privacy).toMatch(/no analytics/i);
    expect(buildFooterCopy("fr").privacy).toMatch(/aucun outil d’analyse/i);
  });

  it("carries no email address or phone number", () => {
    for (const locale of ["en", "fr"] as const) {
      const text = JSON.stringify(buildFooterCopy(locale));

      expect(text).not.toMatch(EMAIL_PATTERN);
      expect(findPhoneNumber(text)).toBeNull();
    }
  });
});
