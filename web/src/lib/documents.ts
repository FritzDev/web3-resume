import type { LegalDocumentCopy, LegalField, LegalSection } from "@/components/legal-document";
import type { Locale } from "@/i18n/routing";
import type { LegalIdentifiers } from "@/lib/env";

/** The two document pages, and where each lives under a locale. */
export const DOCUMENT_PATHS = {
  privacy: "/privacy",
  legalNotice: "/legal",
} as const;

export type DocumentKind = keyof typeof DOCUMENT_PATHS;

/** The public URL path of a document in a locale, e.g. `/fr/legal`. */
export function documentPath(locale: Locale, kind: DocumentKind): string {
  return `/${locale}${DOCUMENT_PATHS[kind]}`;
}

/** A section as the message files store it. */
export type RawSection = {
  id: string;
  title: string;
  paragraphs?: string[];
  items?: string[];
  fields?: { id: string; label: string; value: string }[];
  link?: { label: string; target: string };
};

export type RawDocument = {
  title: string;
  command: string;
  updated: string;
  lede: string;
  sections: RawSection[];
};

/** Strings both documents share (`site.documents`). */
export type RawShared = {
  back: string;
  updatedLabel: string;
  newTab: string;
  businessIdLabel: string;
  vatIdLabel: string;
};

/** The host's public site: the one external link the legal notice carries. */
const HOST_URL = "https://vercel.com";

function isDocumentKind(value: string): value is DocumentKind {
  return Object.hasOwn(DOCUMENT_PATHS, value);
}

/** Fields whose value is a link, keyed `<section id>.<field id>`. */
function fieldLink(
  locale: Locale,
  sectionId: string,
  fieldId: string,
): Pick<LegalField, "href" | "external"> {
  switch (`${sectionId}.${fieldId}`) {
    case "publisher.contact":
      return { href: `/${locale}#contact` };
    case "host.site":
      return { href: HOST_URL, external: true };
    default:
      return {};
  }
}

/**
 * The registration numbers French law asks of a professional publisher. They
 * come from the environment so the owner fills them in without a code change,
 * and each row exists only once its number is set: nothing is printed as a
 * placeholder.
 */
function identifierFields(shared: RawShared, identifiers: LegalIdentifiers): LegalField[] {
  const fields: LegalField[] = [];
  if (identifiers.businessId !== undefined) {
    fields.push({ label: shared.businessIdLabel, value: identifiers.businessId });
  }
  if (identifiers.vatId !== undefined) {
    fields.push({ label: shared.vatIdLabel, value: identifiers.vatId });
  }
  return fields;
}

function buildSection(
  locale: Locale,
  section: RawSection,
  shared: RawShared,
  identifiers: LegalIdentifiers,
): LegalSection {
  const fields = section.fields?.map((field) => ({
    label: field.label,
    value: field.value,
    ...fieldLink(locale, section.id, field.id),
  }));
  if (fields && section.id === "publisher") {
    fields.push(...identifierFields(shared, identifiers));
  }

  const target = section.link?.target;
  if (section.link && (target === undefined || !isDocumentKind(target))) {
    throw new Error(`Unknown document "${target}" in section "${section.id}"`);
  }

  return {
    id: section.id,
    title: section.title,
    paragraphs: section.paragraphs,
    items: section.items,
    fields,
    link:
      section.link && target !== undefined && isDocumentKind(target)
        ? { label: section.link.label, href: documentPath(locale, target) }
        : undefined,
  };
}

/** Turn a document's message tree into what `LegalDocument` renders. */
export function buildDocumentCopy(input: {
  locale: Locale;
  document: RawDocument;
  shared: RawShared;
  identifiers?: LegalIdentifiers;
}): LegalDocumentCopy {
  const { locale, document, shared } = input;
  const identifiers = input.identifiers ?? { businessId: undefined, vatId: undefined };

  return {
    title: document.title,
    command: document.command,
    lede: document.lede,
    updatedLabel: shared.updatedLabel,
    updated: document.updated,
    newTab: shared.newTab,
    back: { label: shared.back, href: `/${locale}` },
    sections: document.sections.map((section) =>
      buildSection(locale, section, shared, identifiers),
    ),
  };
}
