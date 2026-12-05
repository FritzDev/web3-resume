// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModeProvider } from "./mode-provider";
import { WalletModeSync } from "./wallet-mode-sync";

const account = vi.hoisted(() => ({ status: "disconnected" as string }));

vi.mock("wagmi", () => ({
  useAccount: () => ({ status: account.status }),
}));

vi.mock("next-intl", () => {
  const translate = Object.assign((key: string) => key, {
    raw: () => ["wallet handshake", "network", "loading", "portrait", "done"],
  });

  return { useTranslations: () => translate };
});

function renderSync(initialMode: "default" | "terminal") {
  return render(
    <ModeProvider initialMode={initialMode}>
      <WalletModeSync initialMode={initialMode} />
    </ModeProvider>,
  );
}

function setStatus(status: string) {
  account.status = status;
}

function htmlMode() {
  return document.documentElement.dataset.mode;
}

function introAttribute() {
  return document.documentElement.dataset.intro;
}

beforeEach(() => {
  vi.useFakeTimers();
  account.status = "disconnected";
  delete document.documentElement.dataset.mode;
  delete document.documentElement.dataset.intro;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.mode;
  delete document.documentElement.dataset.intro;
});

describe("WalletModeSync", () => {
  it("boots then plays the hero entry on a new connection", () => {
    const { rerender } = renderSync("default");
    expect(screen.queryByRole("status")).toBeNull();

    act(() => setStatus("connected"));
    rerender(
      <ModeProvider initialMode="default">
        <WalletModeSync initialMode="default" />
      </ModeProvider>,
    );

    expect(htmlMode()).toBe("terminal");
    expect(screen.getByRole("status")).toBeTruthy();
    expect(introAttribute()).toBeUndefined();

    act(() => vi.advanceTimersByTime(1150));
    expect(screen.queryByRole("status")).toBeNull();
    expect(introAttribute()).toBe("play");

    act(() => vi.advanceTimersByTime(1200));
    expect(introAttribute()).toBeUndefined();
    expect(htmlMode()).toBe("terminal");
  });

  it("skips the boot and the hero entry at once", () => {
    setStatus("connected");
    renderSync("default");

    // A new connection from the server's default personality boots; the skip
    // button must restore the final state without animation.
    expect(screen.getByRole("status")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /skip/i }));

    expect(screen.queryByRole("status")).toBeNull();
    expect(htmlMode()).toBe("terminal");
    expect(introAttribute()).toBeUndefined();
  });

  it("never boots when the server rendered terminal from the cookie", () => {
    document.documentElement.dataset.mode = "terminal";
    setStatus("connected");
    renderSync("terminal");

    expect(screen.queryByRole("status")).toBeNull();
    expect(introAttribute()).toBeUndefined();
    expect(htmlMode()).toBe("terminal");
  });

  it("keeps terminal through the transient disconnected a reload reports", () => {
    document.documentElement.dataset.mode = "terminal";
    setStatus("reconnecting");
    const { rerender } = renderSync("terminal");

    const renderAt = (status: string) => {
      setStatus(status);
      rerender(
        <ModeProvider initialMode="terminal">
          <WalletModeSync initialMode="terminal" />
        </ModeProvider>,
      );
    };

    // AppKit's initial sync can report a disconnect before it reconnects.
    act(() => renderAt("disconnected"));
    expect(htmlMode()).toBe("terminal");

    act(() => renderAt("connected"));
    expect(htmlMode()).toBe("terminal");
    expect(screen.queryByRole("status")).toBeNull();
    expect(introAttribute()).toBeUndefined();

    // The first connected completes the server state; a later disconnect is real.
    act(() => renderAt("disconnected"));
    expect(htmlMode()).toBe("default");
  });

  it("restores default and clears a running intro on disconnect", () => {
    document.documentElement.dataset.mode = "terminal";
    setStatus("connected");
    const { rerender } = renderSync("terminal");

    act(() => setStatus("disconnected"));
    rerender(
      <ModeProvider initialMode="default">
        <WalletModeSync initialMode="default" />
      </ModeProvider>,
    );

    act(() => vi.advanceTimersByTime(1200));
    expect(htmlMode()).toBe("default");
    expect(screen.queryByRole("status")).toBeNull();
    expect(introAttribute()).toBeUndefined();
  });

  it("skips the boot and the hero entry under reduced motion", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: true,
        media: "(prefers-reduced-motion: reduce)",
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })),
    );

    setStatus("connected");
    renderSync("default");

    expect(htmlMode()).toBe("terminal");
    expect(screen.queryByRole("status")).toBeNull();
    expect(introAttribute()).toBeUndefined();
  });
});
