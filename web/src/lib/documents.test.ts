import { describe, expect, it } from "vitest";
import siteEn from "../../messages/site/en.json";
import siteFr from "../../messages/site/fr.json";
import { buildDocumentCopy, documentPath, type RawDocument } from "./documents";
import type { LegalIdentifiers } from "./env";

const NO_IDENTIFIERS: LegalIdentifiers = { businessId: undefined, vatId: undefined };

function legalNotice(locale: "en" | "fr", identifiers: LegalIdentifiers = NO_IDENTIFIERS) {
  const site = locale === "en" ? siteEn : siteFr;
  return buildDocumentCopy({
    locale,
    document: site.legalNotice,
    shared: site.documents,
    identifiers,
  });
}

describe("documentPath", () => {
  it("puts each document under its locale", () => {
    expect(documentPath("en", "privacy")).toBe("/en/privacy");
    expect(documentPath("fr", "legalNotice")).toBe("/fr/legal");
  });
});

describe("buildDocumentCopy", () => {
  it("takes the title, command, lede and date from the document and the labels from the shared copy", () => {
    const copy = legalNotice("fr");

    expect(copy.title).toBe(siteFr.legalNotice.title);
    expect(copy.command).toBe(siteFr.legalNotice.command);
    expect(copy.lede).toBe(siteFr.legalNotice.lede);
    expect(copy.updated).toBe(siteFr.legalNotice.updated);
    expect(copy.updatedLabel).toBe(siteFr.documents.updatedLabel);
    expect(copy.newTab).toBe(siteFr.documents.newTab);
    expect(copy.back).toEqual({ label: siteFr.documents.back, href: "/fr" });
  });

  it("links the publisher's contact to the form and the host's site to Vercel", () => {
    const sections = legalNotice("en").sections;
    const contact = sections
      .find((section) => section.id === "publisher")
      ?.fields?.find((field) => field.label === "Contact");
    const host = sections.find((section) => section.id === "host")?.fields?.at(-1);

    expect(contact?.href).toBe("/en#contact");
    expect(contact?.external).toBeUndefined();
    expect(host).toMatchObject({ value: "vercel.com", href: "https://vercel.com", external: true });
  });

  it("turns the pointer to the privacy policy into the locale's URL", () => {
    const personalData = legalNotice("fr").sections.find(
      (section) => section.id === "personal-data",
    );

    expect(personalData?.link).toEqual({
      label: siteFr.legalNotice.sections[4]?.link?.label,
      href: "/fr/privacy",
    });
  });

  it("prints a registration number only once the owner has set it", () => {
    const publisherFields = (identifiers: LegalIdentifiers) =>
      legalNotice("en", identifiers).sections.find((section) => section.id === "publisher")?.fields;

    const bare = publisherFields(NO_IDENTIFIERS);
    expect(bare?.map((field) => field.label)).not.toContain(siteEn.documents.businessIdLabel);
    expect(bare?.map((field) => field.label)).not.toContain(siteEn.documents.vatIdLabel);

    const full = publisherFields({ businessId: "12345678901234", vatId: "FR12345678901" });
    expect(full?.slice(-2)).toEqual([
      { label: siteEn.documents.businessIdLabel, value: "12345678901234" },
      { label: siteEn.documents.vatIdLabel, value: "FR12345678901" },
    ]);

    const onlyVat = publisherFields({ businessId: undefined, vatId: "FR12345678901" });
    expect(onlyVat?.at(-1)).toEqual({
      label: siteEn.documents.vatIdLabel,
      value: "FR12345678901",
    });
    expect(onlyVat?.map((field) => field.label)).not.toContain(siteEn.documents.businessIdLabel);
  });

  it("never adds registration numbers to the host or the privacy policy", () => {
    const host = legalNotice("en", {
      businessId: "12345678901234",
      vatId: "FR12345678901",
    }).sections.find((section) => section.id === "host");
    const privacy = buildDocumentCopy({
      locale: "en",
      document: siteEn.privacy,
      shared: siteEn.documents,
      identifiers: { businessId: "12345678901234", vatId: "FR12345678901" },
    });

    expect(JSON.stringify(host)).not.toContain("12345678901234");
    expect(JSON.stringify(privacy)).not.toContain("12345678901234");
  });

  it("refuses a pointer to a document that does not exist", () => {
    const document: RawDocument = {
      ...siteEn.privacy,
      sections: [{ id: "broken", title: "Broken", link: { label: "Nowhere", target: "nowhere" } }],
    };

    expect(() => buildDocumentCopy({ locale: "en", document, shared: siteEn.documents })).toThrow(
      /nowhere/,
    );
  });
});
