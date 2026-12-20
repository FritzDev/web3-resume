// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NavItem } from "@/content/schema";
import { POV_CHAINS } from "@/lib/chains";
import en from "../../messages/en.json";
import siteEn from "../../messages/site/en.json";
import { SiteHeader } from "./site-header";

const { push, activeSection, wallet } = vi.hoisted(() => ({
  push: vi.fn(),
  activeSection: { current: null as string | null },
  wallet: {
    current: null as {
      address: `0x${string}`;
      chainId: number;
      chainName: string;
      disconnect: () => void;
    } | null,
  },
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push }),
}));

vi.mock("@/components/wallet-provider", () => ({
  useWallet: () => ({ open: null, reason: null, account: wallet.current }),
}));

vi.mock("@/components/use-active-section", () => ({
  useActiveSection: () => activeSection.current,
}));

const NAV: NavItem[] = en.nav;

function header() {
  return (
    <NextIntlClientProvider locale="en" messages={{ site: siteEn, ui: en.ui }}>
      <SiteHeader nav={NAV} />
    </NextIntlClientProvider>
  );
}

function renderHeader() {
  return render(header());
}

function sheet() {
  return screen.getByRole("dialog", { name: "Menu" });
}

function openMenu() {
  fireEvent.click(screen.getByRole("button", { name: "Menu" }));
  return sheet();
}

function connectAccount(disconnect = vi.fn()) {
  wallet.current = {
    address: "0x7a3F0000000000000000000000000000000091cB",
    chainId: POV_CHAINS[0].id,
    chainName: "Chiliz Chain",
    disconnect,
  };
  return disconnect;
}

beforeEach(() => {
  push.mockReset();
  activeSection.current = null;
  wallet.current = null;
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1024 });
  window.history.replaceState({}, "", "/en");
});

afterEach(() => {
  cleanup();
});

describe("SiteHeader", () => {
  it("points every anchor back at the home page when it sits on another page", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={{ site: siteEn, ui: en.ui }}>
        <SiteHeader nav={NAV} homePath="/en" />
      </NextIntlClientProvider>,
    );
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>(".nav a"));

    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      NAV.map((item) => `/en${item.href}`),
    );
    expect(container.querySelector(".brand")?.getAttribute("href")).toBe("/en#top");

    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const sheetLinks = Array.from(sheet().querySelectorAll<HTMLAnchorElement>(".sheet-nav a"));
    expect(sheetLinks.map((link) => link.getAttribute("href"))).toEqual(
      NAV.map((item) => `/en${item.href}`),
    );
  });

  it("renders the six stable section anchors in the kit's order", () => {
    const { container } = renderHeader();
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>(".nav a"));

    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#experience",
      "#expertise",
      "#github",
      "#education",
      "#proof-of-visit",
      "#contact",
    ]);
    expect(links.map((link) => link.textContent)).toEqual([
      "Experience./experience",
      "Expertise./expertise",
      "GitHub./github",
      "Education./education",
      "Proof of Visit./proof-of-visit",
      "Contact./contact",
    ]);
  });

  it("shows the read-only connect note next to the placeholder button", () => {
    renderHeader();

    expect(screen.getByText("Read-only: only reads your address")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect wallet" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Connect" })).toBeTruthy();
  });

  it("replaces the connect pair with the account chip and focuses Connect after a disconnect", () => {
    const disconnect = connectAccount();
    const { rerender } = renderHeader();

    expect(screen.queryByRole("button", { name: "Connect wallet" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
    expect(screen.queryByText("Read-only: only reads your address")).toBeNull();

    const chip = screen.getByRole("button", { name: /Account menu/ });
    expect(chip.textContent).toContain("Chiliz Chain");
    expect(chip.textContent).toContain("0x7a3F…91cB");

    fireEvent.click(chip);
    const dialog = screen.getByRole("dialog", { name: "Account menu" });
    expect(within(dialog).getByText("read-only")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Account menu" })).toBeNull();

    // The provider clears the account; the connect pair takes over and focus.
    wallet.current = null;
    rerender(header());

    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Connect wallet" }));
  });

  it("shows the account details in the phone sheet and returns focus when it disconnects", () => {
    const disconnect = connectAccount();
    renderHeader();
    const dialog = openMenu();

    expect(within(dialog).queryByRole("button", { name: "Connect wallet" })).toBeNull();
    expect(within(dialog).getByText("0x7a3F…91cB")).toBeTruthy();
    expect(within(dialog).getByText("Chiliz Chain")).toBeTruthy();
    expect(within(dialog).getByText("read-only")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
  });

  it("keeps the section being read when the language changes", () => {
    activeSection.current = "github";
    renderHeader();
    window.history.replaceState({}, "", "/en");

    const group = screen.getByRole("group", { name: "Language" });
    fireEvent.click(within(group).getByRole("button", { name: "FR" }));

    expect(push).toHaveBeenCalledWith("#github", { locale: "fr" });
  });

  it("does not jump to a stale anchor when no section is under the line", () => {
    renderHeader();
    window.history.replaceState({}, "", "/en#contact");

    const group = screen.getByRole("group", { name: "Language" });
    fireEvent.click(within(group).getByRole("button", { name: "FR" }));

    expect(push).toHaveBeenCalledWith("/", { locale: "fr" });
  });

  it("closes the sheet and restores focus when a language is chosen there", () => {
    activeSection.current = "contact";
    renderHeader();
    window.history.replaceState({}, "", "/en");
    const dialog = openMenu();

    fireEvent.click(
      within(within(dialog).getByRole("group", { name: "Language" })).getByRole("button", {
        name: "FR",
      }),
    );

    expect(push).toHaveBeenCalledWith("#contact", { locale: "fr" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Menu" }));
  });

  it("does not navigate when the pressed language is clicked", () => {
    renderHeader();

    fireEvent.click(screen.getByRole("button", { name: "EN" }));

    expect(push).not.toHaveBeenCalled();
  });

  it("opens the phone sheet as a dialog with the same links and controls", () => {
    renderHeader();
    const dialog = openMenu();

    expect(screen.getByRole("button", { name: "Menu" }).getAttribute("aria-expanded")).toBe("true");
    expect(dialog.querySelectorAll(".sheet-nav a")).toHaveLength(6);
    expect(within(dialog).getByRole("button", { name: "Connect wallet" })).toBeTruthy();
    expect(within(dialog).getByText("Read-only: only reads your address")).toBeTruthy();
    expect(within(dialog).getByRole("group", { name: "Language" })).toBeTruthy();
  });

  it("moves focus into the sheet and traps Tab inside it", () => {
    renderHeader();
    const dialog = openMenu();
    const links = Array.from(dialog.querySelectorAll<HTMLAnchorElement>(".sheet-nav a"));
    const last = within(dialog).getByRole("button", { name: "Connect wallet" });

    expect(document.activeElement).toBe(links[0]);

    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(links[0]);

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("closes on Escape and returns focus to the menu button", () => {
    renderHeader();
    openMenu();

    fireEvent.keyDown(document, { key: "Escape" });

    const menuButton = screen.getByRole("button", { name: "Menu" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(menuButton.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menuButton);
  });

  it("closes the sheet after a section link is chosen without stealing focus back", () => {
    renderHeader();
    const dialog = openMenu();

    fireEvent.click(dialog.querySelector('a[href="#experience"]') as HTMLAnchorElement);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "Menu" }));
  });

  it("closes the sheet when the layout grows past the menu breakpoint", () => {
    renderHeader();
    openMenu();

    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 1400,
    });
    fireEvent(window, new Event("resize"));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names the dialog and its navigation differently", () => {
    renderHeader();
    const dialog = openMenu();

    expect(dialog.getAttribute("aria-label")).toBe("Menu");
    expect(within(dialog).getByRole("navigation", { name: "Sections" })).toBeTruthy();
  });
});
