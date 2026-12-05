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
 * How long a server-rendered terminal page waits for AppKit to reconnect before
 * treating its cookie as stale. A real reconnect emits `reconnecting`/`connected`
 * well within this; a revoked wallet ends `disconnected` and never does.
 */
export const RECONNECT_GRACE_MS = 2000;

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
  const reconnectTimer = useRef<number | null>(null);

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

  const cancelReconnectGrace = useCallback(() => {
    if (reconnectTimer.current !== null) {
      window.clearTimeout(reconnectTimer.current);
      reconnectTimer.current = null;
    }
  }, []);

  /** Restores the editorial personality and forgets a server-rendered connection. */
  const settleDisconnected = useCallback(() => {
    cancelReconnectGrace();
    awaitingInitialConnection.current = false;
    wasConnected.current = false;
    setMode("default");
    setBooting(false);
    stopIntro();
  }, [cancelReconnectGrace, setMode, stopIntro]);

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
      cancelReconnectGrace();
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

    // Still reconnecting: a disconnect that preceded it is not final.
    if (status === "reconnecting") {
      cancelReconnectGrace();
      return;
    }

    if (status !== "disconnected") {
      return;
    }

    // A connection this tab saw end: reset at once.
    if (wasConnected.current) {
      settleDisconnected();
      return;
    }

    // A server-rendered terminal page whose wallet may be gone (revoked,
    // expired, extension removed): AppKit's reconnect ends `disconnected` and
    // never reaches `connected`. Give it a grace period so the transient
    // disconnect of a real reconnect does not reset the page; past it, the
    // cookie is stale and the page must not stay terminal without a wallet.
    if (awaitingInitialConnection.current && reconnectTimer.current === null) {
      reconnectTimer.current = window.setTimeout(() => {
        reconnectTimer.current = null;
        settleDisconnected();
      }, RECONNECT_GRACE_MS);
    }
  }, [status, setMode, cancelReconnectGrace, settleDisconnected]);

  useEffect(() => stopIntro, [stopIntro]);
  useEffect(() => cancelReconnectGrace, [cancelReconnectGrace]);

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
