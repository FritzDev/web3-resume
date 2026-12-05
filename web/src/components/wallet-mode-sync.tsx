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
  const wasConnected = useRef(initialMode === "terminal");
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
      const isNewConnection = !wasConnected.current;
      wasConnected.current = true;
      setMode("terminal");

      if (isNewConnection && !prefersReducedMotion()) {
        setBooting(true);
      }

      return;
    }

    // Only a connection this tab saw end may reset the page. The initial
    // "disconnected" state must not overwrite the mode the server rendered.
    if (status === "disconnected" && wasConnected.current) {
      wasConnected.current = false;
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

  return (
    <BootSequence
      title={t("bootTitle")}
      lines={lines}
      values={[ok, t("readOnly"), ok, ok, ok]}
      skipLabel={t("skip")}
      onDone={playIntro}
      onSkip={skipIntro}
    />
  );
}
