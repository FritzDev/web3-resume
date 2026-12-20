import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { LegalDocument } from "@/components/legal-document";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { getResumeContent } from "@/content";
import { isLocale } from "@/i18n/locale-url";
import { getMessagesForLocale } from "@/i18n/messages";
import { routing } from "@/i18n/routing";
import { buildDocumentCopy, type DocumentKind } from "@/lib/documents";
import { getLegalIdentifiers, getSiteUrl } from "@/lib/env";
import { buildFooterCopy } from "@/lib/footer";
import { buildDocumentMetadata } from "@/lib/seo";

async function currentLocale() {
  const locale = await getLocale();
  return isLocale(locale) ? locale : routing.defaultLocale;
}

/** Title, description and canonical URL of a document page. */
export async function documentMetadata(kind: DocumentKind): Promise<Metadata> {
  const locale = await currentLocale();
  const { site } = getMessagesForLocale(locale);

  return buildDocumentMetadata({
    locale,
    siteUrl: getSiteUrl(),
    kind,
    title: site[kind].metaTitle,
    description: site[kind].metaDescription,
    siteName: site.name,
  });
}

/** The header, the document and the footer, all from the message files. */
export async function DocumentPage({ kind }: { kind: DocumentKind }) {
  const locale = await currentLocale();
  const messages = getMessagesForLocale(locale);
  const content = getResumeContent(locale);
  const copy = buildDocumentCopy({
    locale,
    document: messages.site[kind],
    shared: messages.site.documents,
    identifiers: kind === "legalNotice" ? getLegalIdentifiers() : undefined,
  });

  return (
    <>
      <SiteHeader nav={content.nav} homePath={`/${locale}`} />
      <LegalDocument copy={copy} />
      <SiteFooter copy={buildFooterCopy(locale)} />
    </>
  );
}
