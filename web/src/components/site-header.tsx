"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AccountChip, AccountPanel } from "@/components/account-chip";
import { ConnectButton } from "@/components/connect-button";
import { useActiveSection } from "@/components/use-active-section";
import { useWallet } from "@/components/wallet-provider";
import type { NavItem } from "@/content/schema";
import { sectionTarget } from "@/i18n/locale-url";
import { usePathname, useRouter } from "@/i18n/navigation";
import { type Locale, routing } from "@/i18n/routing";
import { sectionIdFromHref } from "@/lib/sections";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Matches the `@container site (max-width: 1240px)` rule that shows the menu button. */
const MENU_BREAKPOINT = 1240;

type SiteHeaderProps = {
  nav: NavItem[];
  /**
   * Where the section anchors live when the header is not on the home page, e.g.
   * `/en` on the privacy policy: the links then lead back to the resume. Empty
   * on the home page, where `#experience` scrolls in place.
   */
  homePath?: string;
};

/**
 * Sticky header: section links, EN/FR toggle, connect slot and the phone sheet.
 * The terminal personality comes from `data-mode` alone (CSS), never from React state.
 */
export function SiteHeader({ nav, homePath = "" }: SiteHeaderProps) {
  const t = useTranslations("ui");
  const site = useTranslations("site");
  const header = useTranslations("site.header");
  const locale = useLocale();
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const wallet = useWallet();
  const account = wallet.account;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const connectRef = useRef<HTMLDivElement>(null);
  const restoreConnectFocus = useRef(false);
  const sheetId = useId();
  const ids = useMemo(() => nav.map((item) => sectionIdFromHref(item.href)), [nav]);
  const active = useActiveSection(ids);

  const closeSheet = useCallback(() => {
    setMenuOpen(false);
  }, []);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    menuButtonRef.current?.focus();
  }, []);

  const switchLocale = useCallback(
    (next: Locale) => {
      if (next !== locale) {
        // The section being read, not the last anchor clicked: a visitor who
        // scrolled by hand has no hash to carry over.
        const hash = active ? `#${active}` : "";
        router.push(sectionTarget(pathname, hash), { locale: next });
      }
      if (menuOpen) {
        closeMenu();
      }
    },
    [active, locale, pathname, router, menuOpen, closeMenu],
  );

  // The sheet exists only in the narrow layout: close it when the container
  // grows past the menu breakpoint, so no focus trap survives behind a hidden
  // menu button.
  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const closeWhenWide = () => {
      if (window.innerWidth > MENU_BREAKPOINT) {
        setMenuOpen(false);
      }
    };

    window.addEventListener("resize", closeWhenWide);
    return () => window.removeEventListener("resize", closeWhenWide);
  }, [menuOpen]);

  // Focus trap for the phone sheet: focus its first control, keep Tab inside,
  // close on Escape. Closing returns focus to the menu button (closeMenu).
  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    const sheet = sheetRef.current;
    if (!sheet) {
      return;
    }

    focusableElements(sheet)[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const items = focusableElements(sheet);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        return;
      }

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, closeMenu]);

  // Disconnecting from the chip unmounts the focused panel button, so the
  // connect pair that replaces it takes focus once the wallet has cleared.
  const disconnectAccount = useCallback(() => {
    restoreConnectFocus.current = true;
    account?.disconnect();
  }, [account]);

  useEffect(() => {
    if (account !== null || !restoreConnectFocus.current) {
      return;
    }

    restoreConnectFocus.current = false;
    const buttons = Array.from(connectRef.current?.querySelectorAll<HTMLElement>(".btn") ?? []);
    const visible = buttons.find((button) => button.getClientRects().length > 0);
    (visible ?? buttons[0])?.focus();
  }, [account]);

  const linkClass = (href: string) =>
    active === sectionIdFromHref(href) ? "is-active" : undefined;

  return (
    <header className="hdr">
      <div className="wrap">
        <div className="hdr-in">
          <a className="brand" href={`${homePath}#top`}>
            <span className="d-only">{site("name")}</span>
            <span className="t-only">
              {header("prompt")}
              <span className="ps">{header("promptSuffix")}</span>
            </span>
          </a>

          <nav className="nav" aria-label={t("navLabel")}>
            {nav.map((item) => (
              <a
                key={item.href}
                href={`${homePath}${item.href}`}
                className={linkClass(item.href)}
                aria-current={active === sectionIdFromHref(item.href) ? "location" : undefined}
              >
                <span className="d-only">{item.label}</span>
                <span className="t-only">{item.terminalPath}</span>
              </a>
            ))}
          </nav>

          <div className="hdr-r">
            <fieldset className="lang only-desk">
              <legend className="sr-only">{t("langLabel")}</legend>
              <LocaleButtons current={locale} onSwitch={switchLocale} />
            </fieldset>

            {/* Wallet slot: the connect pair while disconnected, the account chip
                once a wallet is connected. The read-only note stays with the pair. */}
            <div className="connect" ref={connectRef}>
              {account === null ? (
                <>
                  <p className="connect-note only-desk">{t("connectNote")}</p>
                  <ConnectButton className="only-desk" />
                  <ConnectButton compact className="only-mob" />
                </>
              ) : (
                <AccountChip account={account} onDisconnect={disconnectAccount} />
              )}
            </div>

            <button
              ref={menuButtonRef}
              type="button"
              className="icon-btn menu-btn"
              aria-label={t("menu")}
              aria-expanded={menuOpen}
              aria-controls={sheetId}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
          </div>
        </div>

        {menuOpen ? (
          <div
            ref={sheetRef}
            id={sheetId}
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={t("menu")}
          >
            <nav className="sheet-nav" aria-label={t("navLabel")}>
              {nav.map((item) => (
                <a
                  key={item.href}
                  href={`${homePath}${item.href}`}
                  className={linkClass(item.href)}
                  aria-current={active === sectionIdFromHref(item.href) ? "location" : undefined}
                  onClick={closeSheet}
                >
                  <span className="d-only">{item.label}</span>
                  <span className="t-only">{item.terminalPath}</span>
                </a>
              ))}
            </nav>

            <div className="sheet-row only-mob">
              <span>
                <span className="d-only">{t("language")}</span>
                <span className="t-only">{header("terminalLanguage")}</span>
              </span>
              <fieldset className="lang">
                <legend className="sr-only">{t("langLabel")}</legend>
                <LocaleButtons current={locale} onSwitch={switchLocale} />
              </fieldset>
            </div>

            {account === null ? (
              <div className="sheet-connect only-mob">
                <ConnectButton block onBeforeOpen={closeSheet} />
                <p className="connect-note">{t("connectNote")}</p>
              </div>
            ) : (
              <div className="sheet-account only-mob">
                <h2 className="sr-only">{t("accountMenu")}</h2>
                <AccountPanel
                  account={account}
                  onDisconnect={() => {
                    closeMenu();
                    account.disconnect();
                  }}
                />
              </div>
            )}
          </div>
        ) : null}
      </div>
    </header>
  );
}

type LocaleButtonsProps = {
  current: string;
  onSwitch: (locale: Locale) => void;
};

function LocaleButtons({ current, onSwitch }: LocaleButtonsProps) {
  return (
    <>
      {routing.locales.map((locale) => (
        <button
          key={locale}
          type="button"
          lang={locale}
          aria-pressed={current === locale}
          onClick={() => onSwitch(locale)}
        >
          {locale.toUpperCase()}
        </button>
      ))}
    </>
  );
}

/**
 * Focusable controls of an open sheet. Elements hidden by the responsive CSS
 * are left out in the browser; jsdom has no layout, so all candidates stay
 * usable there and the component tests can still exercise the trap.
 */
function focusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) =>
      !element.hasAttribute("disabled") && element.getAttribute("aria-hidden") !== "true",
  );
  const visible = candidates.filter((element) => element.getClientRects().length > 0);

  return visible.length > 0 ? visible : candidates;
}
