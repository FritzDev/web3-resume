// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POV_CHAINS } from "@/lib/chains";
import type { WalletAccount } from "@/lib/wallet/types";
import en from "../../messages/en.json";
import siteEn from "../../messages/site/en.json";
import { AccountChip } from "./account-chip";

const ADDRESS = "0x7a3F0000000000000000000000000000000091cB";

function makeAccount(overrides: Partial<WalletAccount> = {}): WalletAccount {
  return {
    address: ADDRESS,
    chainId: POV_CHAINS[0].id,
    chainName: "Chiliz Chain",
    disconnect: vi.fn(),
    ...overrides,
  };
}

function renderChip(account = makeAccount()) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ site: siteEn, ui: en.ui }}>
      <AccountChip account={account} />
    </NextIntlClientProvider>,
  );
}

function chip() {
  return screen.getByRole("button", { name: /Account menu/ });
}

function panel() {
  return screen.getByRole("dialog", { name: "Account menu" });
}

let writeText: ReturnType<typeof vi.fn>;

beforeEach(() => {
  writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("AccountChip", () => {
  it("shows the network and short address and opens a real menu button", () => {
    renderChip();
    const trigger = chip();

    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(trigger.textContent).toContain("Chiliz Chain");
    expect(trigger.textContent).toContain("0x7a3F…91cB");
    expect(screen.queryByRole("dialog", { name: "Account menu" })).toBeNull();
  });

  it("lists status, address, network and access with Copy and Disconnect", () => {
    renderChip();
    fireEvent.click(chip());
    const dialog = panel();

    expect(within(dialog).getByText("status")).toBeTruthy();
    expect(within(dialog).getByText("connected")).toBeTruthy();
    expect(within(dialog).getByText("address")).toBeTruthy();
    expect(within(dialog).getByText("0x7a3F…91cB")).toBeTruthy();
    expect(within(dialog).getByText("network")).toBeTruthy();
    expect(within(dialog).getByText("Chiliz Chain")).toBeTruthy();
    expect(within(dialog).getByText("access")).toBeTruthy();
    expect(within(dialog).getByText("read-only")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Copy address" }).tagName).toBe("BUTTON");
    expect(within(dialog).getByRole("button", { name: "Disconnect" }).tagName).toBe("BUTTON");
    expect(chip().getAttribute("aria-expanded")).toBe("true");
  });

  it("copies the full address and confirms it before returning to the label", async () => {
    vi.useFakeTimers();
    renderChip();
    fireEvent.click(chip());
    const copy = within(panel()).getByRole("button", { name: "Copy address" });

    await act(async () => {
      fireEvent.click(copy);
    });

    expect(writeText).toHaveBeenCalledWith(ADDRESS);
    expect(within(panel()).getByRole("button", { name: "Address copied" })).toBeTruthy();
    // The label is the confirmation; the status region stays silent so screen
    // readers hear it once.
    expect(within(panel()).getByRole("status").textContent).toBe("");

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(within(panel()).getByRole("button", { name: "Copy address" })).toBeTruthy();
  });

  it("says so and reveals the full address when the clipboard is unavailable", async () => {
    Reflect.deleteProperty(navigator, "clipboard");
    renderChip();
    fireEvent.click(chip());

    await act(async () => {
      fireEvent.click(within(panel()).getByRole("button", { name: "Copy address" }));
    });

    expect(within(panel()).getByRole("button", { name: "Copy address" })).toBeTruthy();
    expect(within(panel()).getByRole("status").textContent).toContain("Could not copy");
    expect(within(panel()).getByText(ADDRESS)).toBeTruthy();
    expect(within(panel()).queryByText("0x7a3F…91cB")).toBeNull();
  });

  it("says so and reveals the full address when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderChip();
    fireEvent.click(chip());

    await act(async () => {
      fireEvent.click(within(panel()).getByRole("button", { name: "Copy address" }));
    });

    expect(within(panel()).getByRole("status").textContent).toContain("Could not copy");
    expect(within(panel()).getByText(ADDRESS)).toBeTruthy();
  });

  it("names a chain the site does not list by its id", () => {
    renderChip(makeAccount({ chainId: 1, chainName: null }));

    expect(chip().textContent).toContain("Chain 1");

    fireEvent.click(chip());
    expect(within(panel()).getByText("Chain 1")).toBeTruthy();
  });

  it("disconnects the account and closes the panel", () => {
    const account = makeAccount();
    renderChip(account);
    fireEvent.click(chip());

    fireEvent.click(within(panel()).getByRole("button", { name: "Disconnect" }));

    expect(account.disconnect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Account menu" })).toBeNull();
  });

  it("lets the header choose what a disconnect does", () => {
    const account = makeAccount();
    const onDisconnect = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={{ site: siteEn, ui: en.ui }}>
        <AccountChip account={account} onDisconnect={onDisconnect} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(chip());
    fireEvent.click(within(panel()).getByRole("button", { name: "Disconnect" }));

    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(account.disconnect).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Account menu" })).toBeNull();
  });

  it("closes on Escape and returns focus to the button", () => {
    renderChip();
    fireEvent.click(chip());

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "Account menu" })).toBeNull();
    expect(document.activeElement).toBe(chip());
  });

  it("closes when the visitor clicks outside it and returns focus to the chip", () => {
    renderChip();
    fireEvent.click(chip());
    expect(panel()).toBeTruthy();

    fireEvent.pointerDown(document.body);

    expect(screen.queryByRole("dialog", { name: "Account menu" })).toBeNull();
    expect(document.activeElement).toBe(chip());
  });

  it("closes when focus leaves the panel", () => {
    renderChip();
    fireEvent.click(chip());
    const copy = within(panel()).getByRole("button", { name: "Copy address" });
    copy.focus();

    fireEvent.focusOut(copy, { relatedTarget: document.body });

    expect(screen.queryByRole("dialog", { name: "Account menu" })).toBeNull();
  });

  it("stays open while focus moves between its own controls", () => {
    renderChip();
    fireEvent.click(chip());
    const copy = within(panel()).getByRole("button", { name: "Copy address" });
    const disconnect = within(panel()).getByRole("button", { name: "Disconnect" });
    copy.focus();

    fireEvent.focusOut(copy, { relatedTarget: disconnect });

    expect(panel()).toBeTruthy();
  });

  it("stays open when a press inside the panel blurs focus to nothing", () => {
    renderChip();
    fireEvent.click(chip());
    const address = within(panel()).getByText("0x7a3F…91cB");

    // Pressing on the panel's text (not a control) blurs the chip to the body:
    // Chromium reports a null relatedTarget, which must not close the panel.
    fireEvent.pointerDown(address);
    fireEvent.focusOut(chip(), { relatedTarget: null });

    expect(panel()).toBeTruthy();
  });
});
