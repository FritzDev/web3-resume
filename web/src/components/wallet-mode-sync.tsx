"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { BootSequence } from "@/components/boot-sequence";
import { useMode } from "@/components/mode-provider";
import type { Mode } from "@/lib/mode";

/**
 * The longest hero reveal (820 ms delay + 220 ms) ends after about 1.04 s.
 * Keeping the marker a little longer lets the last line finish before it is
 * removed; the animations are one-shot and already hold their final state.
 */
const HERO_INTRO_MS = 1200;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

type WalletModeSyncProps = {
  /** Personality the server rendered from the wagmi cookie. */
  initialMode: Mode;
};

/**
 * Moves the page between the two personalities as the account status changes.
 *
 * A new connection switches to terminal at once, then runs the boot sequence
 * and the hero entry; a reload renders terminal on the server (`initialMode`),
 * so it never boots. Disconnecting restores the editorial personality, and a
 * visitor who asked for reduced motion gets the final state without either
 * animation.
 */
export function WalletModeSync({ initialMode }: WalletModeSyncProps) {
  const { status } = useAccount();
  const { setMode } = useMode();
  // The server's cookie can describe a connection this tab has not seen yet:
  // on a reload of a connected page AppKit first reports `reconnecting` and may
  // report `disconnected` before it restores the account. That first
  // `connected` completes the server-rendered state, so it is not a new
  // connection and must neither reset the page nor replay the boot.
  const awaitingInitialConnection = useRef(initialMode === "terminal");
  // True once this tab has seen a connected account. Only a connection this tab
  // saw end may reset the page.
  const wasConnected = useRef(false);
  const [booting, setBooting] = useState(false);
  const introTimer = useRef<number | null>(null);

  const t = useTranslations("ui");
  const site = useTranslations("site");
  const root = useTranslations();

  const stopIntro = useCallback(() => {
    if (introTimer.current !== null) {
      window.clearTimeout(introTimer.current);
      introTimer.current = null;
    }

    delete document.documentElement.dataset.intro;
  }, []);

  const playIntro = useCallback(() => {
    setBooting(false);

    if (prefersReducedMotion()) {
      return;
    }

    document.documentElement.dataset.intro = "play";

    if (introTimer.current !== null) {
      window.clearTimeout(introTimer.current);
    }

    introTimer.current = window.setTimeout(() => {
      introTimer.current = null;
      delete document.documentElement.dataset.intro;
    }, HERO_INTRO_MS);
  }, []);

  const skipIntro = useCallback(() => {
    setBooting(false);
    stopIntro();
  }, [stopIntro]);

  useEffect(() => {
    if (status === "connected") {
      const completesServerState = awaitingInitialConnection.current;
      awaitingInitialConnection.current = false;
      const isNewConnection = !wasConnected.current && !completesServerState;
      wasConnected.current = true;
      setMode("terminal");

      if (isNewConnection && !prefersReducedMotion()) {
        setBooting(true);
      }

      return;
    }

    // Only a connection this tab saw end may reset the page. The initial
    // "disconnected" state must not overwrite the mode the server rendered, and
    // neither may the transient one AppKit reports before it reconnects.
    if (status === "disconnected" && wasConnected.current) {
      wasConnected.current = false;
      awaitingInitialConnection.current = false;
      setMode("default");
      setBooting(false);
      stopIntro();
    }
  }, [status, setMode, stopIntro]);

  useEffect(() => stopIntro, [stopIntro]);

  if (!booting) {
    return null;
  }

  const rawLines = root.raw("bootLines");
  const lines = Array.isArray(rawLines) ? rawLines.map((line) => String(line)) : [];
  const ok = site("bootOk");
  // Labels and values are built together, so the two columns cannot drift
  // apart if the kit reorders its lines. The kit's address line (the one with a
  // `0x` placeholder) is the only one whose value is not "ok": it carries the
  // read-only badge, because the site only ever reads the address.
  const entries = lines.map((text) => ({
    text,
    value: text.includes("0x") ? t("readOnly") : ok,
  }));

  return (
    <BootSequence
      title={t("bootTitle")}
      lines={entries}
      skipLabel={t("skip")}
      onDone={playIntro}
      onSkip={skipIntro}
    />
  );
}
