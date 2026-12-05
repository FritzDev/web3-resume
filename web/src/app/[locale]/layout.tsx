import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { DevModeToggle } from "@/components/dev-mode-toggle";
import { ModeProvider } from "@/components/mode-provider";
import { getMessagesForLocale } from "@/i18n/messages";
import { routing } from "@/i18n/routing";
import { getSiteUrl } from "@/lib/env";
import { buildLayoutMetadata } from "@/lib/seo";
import { fontBody, fontDisplay, fontMono } from "../fonts";
import "../globals.css";

type LayoutProps = {
  children: ReactNode;
  params: Promise<{ locale: string }>;
};

const fontVariables = [fontBody.variable, fontDisplay.variable, fontMono.variable].join(" ");

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  const t = await getTranslations({ locale, namespace: "site" });
  return buildLayoutMetadata({
    locale,
    siteUrl: getSiteUrl(),
    title: t("title"),
    description: t("description"),
    siteName: t("name"),
  });
}

export default async function LocaleLayout({ children, params }: LayoutProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  const { site: siteMessages, ui: uiMessages } = getMessagesForLocale(locale);
  const t = await getTranslations({ locale, namespace: "site" });

  return (
    <html lang={locale} data-mode="default" className={fontVariables}>
      <body>
        <ModeProvider>
          {/* First in the tab order, for keyboard and screen-reader visitors. Outside
              `.site` so its fixed position is not tied to the size container. */}
          <a className="skip-link" href="#main">
            {t("skipToContent")}
          </a>
          {/* #top lives on the hero section (the header brand links to it). */}
          <div className="site">
            {/* The header is the first client component. It reads `ui` and `site`; widen this
                as more client components arrive instead of shipping the whole kit catalog. */}
            <NextIntlClientProvider
              locale={locale}
              messages={{ site: siteMessages, ui: uiMessages }}
            >
              {children}
            </NextIntlClientProvider>
          </div>
          {process.env.NODE_ENV !== "production" ? <DevModeToggle /> : null}
        </ModeProvider>
      </body>
    </html>
  );
}
