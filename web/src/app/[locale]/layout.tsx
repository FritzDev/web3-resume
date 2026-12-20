import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { DevModeToggle } from "@/components/dev-mode-toggle";
import { ModeProvider } from "@/components/mode-provider";
import { WalletProvider } from "@/components/wallet-provider";
import { getMessagesForLocale } from "@/i18n/messages";
import { routing } from "@/i18n/routing";
import { getPovChainSetup } from "@/lib/chains/registry";
import { getSiteUrl, parseE2EMockWalletFlag } from "@/lib/env";
import { buildLayoutMetadata } from "@/lib/seo";
import { modeFromWagmiCookie, reownProjectIdOrNull, wagmiCookieFrom } from "@/lib/wallet/server";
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

  const { site: siteMessages, ui: uiMessages, bootLines } = getMessagesForLocale(locale);
  // The privacy policy and the legal notice render on the server only: keep their
  // copy out of the payload every page ships to the browser.
  const { privacy: _privacy, legalNotice: _legalNotice, ...clientSiteMessages } = siteMessages;
  // Only wagmi's own state reaches the client component: the raw header can hold
  // HttpOnly cookies, and everything passed to a client component is serialized.
  const wagmiCookie = wagmiCookieFrom((await headers()).get("cookie"));
  const projectId = reownProjectIdOrNull();
  // Only the Playwright server sets this; a Vercel production deployment
  // refuses it, so the mock never reaches a visitor.
  const e2eMockWallet = parseE2EMockWalletFlag();
  const { chains } = getPovChainSetup();
  const siteUrl = getSiteUrl();
  // The cookie drives the server-rendered personality, so a reload while
  // connected never repaints the page from editorial to terminal. Reading it
  // makes the route dynamic on purpose: see docs/PLAN.md §4.
  const initialMode = projectId === null ? "default" : modeFromWagmiCookie(wagmiCookie);

  return (
    <html lang={locale} data-mode={initialMode} className={fontVariables}>
      <body>
        <ModeProvider initialMode={initialMode}>
          {/* First in the tab order, for keyboard and screen-reader visitors. Outside
              `.site` so its fixed position is not tied to the size container. */}
          <a className="skip-link" href="#main">
            {siteMessages.skipToContent}
          </a>
          {/* #top lives on the hero section (the header brand links to it). */}
          <div className="site">
            {/* Wraps the wallet runtime too: its boot sequence reads `ui` and the
                kit's `bootLines`. */}
            <NextIntlClientProvider
              locale={locale}
              messages={{
                site: clientSiteMessages,
                ui: uiMessages,
                bootLines,
              }}
            >
              <WalletProvider
                projectId={projectId}
                chains={chains}
                cookies={wagmiCookie}
                initialMode={initialMode}
                siteUrl={siteUrl.origin}
                appName={siteMessages.name}
                appDescription={siteMessages.description}
                e2eMockWallet={e2eMockWallet}
              >
                {/* The header is the first client component. It reads `ui` and `site`; widen this
                    as more client components arrive instead of shipping the whole kit catalog. */}
                {children}
              </WalletProvider>
            </NextIntlClientProvider>
          </div>
          {process.env.NODE_ENV !== "production" ? <DevModeToggle /> : null}
        </ModeProvider>
      </body>
    </html>
  );
}
