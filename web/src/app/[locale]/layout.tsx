import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { DevModeToggle } from "@/components/dev-mode-toggle";
import { ModeProvider } from "@/components/mode-provider";
import { getMessagesForLocale } from "@/i18n/messages";
import { routing } from "@/i18n/routing";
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
  return { title: t("title"), description: t("description") };
}

export default async function LocaleLayout({ children, params }: LayoutProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  const { site: siteMessages } = getMessagesForLocale(locale);

  return (
    <html lang={locale} data-mode="default" className={fontVariables}>
      <body>
        <ModeProvider>
          <div className="site">
            {/* Only the `site` copy goes to the client provider: the kit's catalog is large
                and no client component reads it yet. Widen this as they arrive. */}
            <NextIntlClientProvider locale={locale} messages={{ site: siteMessages }}>
              {children}
            </NextIntlClientProvider>
          </div>
          {process.env.NODE_ENV !== "production" ? <DevModeToggle /> : null}
        </ModeProvider>
      </body>
    </html>
  );
}
