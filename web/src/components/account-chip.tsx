"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { shortenAddress } from "@/lib/wallet/address";
import type { WalletAccount } from "@/lib/wallet/types";

/** What the copy button is telling the visitor: idle, copied, or failed. */
type CopyState = "idle" | "copied" | "failed";

/**
 * The network name: the registry's, or a translated "Chain <id>" when the wallet
 * is on a chain the site does not list.
 */
function useChainLabel(account: WalletAccount): string {
  const t = useTranslations("site.header");
  return account.chainName ?? t("unknownChain", { chainId: account.chainId });
}

/**
 * The connected wallet's details: status, address, network and access, then the
 * Copy and Disconnect actions. Shared by the desktop popover and the phone sheet,
 * so both show the same information.
 */
export function AccountPanel({
  account,
  onDisconnect,
}: {
  account: WalletAccount;
  onDisconnect?: () => void;
}) {
  const t = useTranslations("ui");
  const header = useTranslations("site.header");
  const chainLabel = useChainLabel(account);
  const [copied, setCopied] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
    },
    [],
  );

  const copy = useCallback(async () => {
    // Both failure paths say so in the status region and reveal the full address
    // below, so the visitor is never left wondering whether the copy happened.
    const fail = () => setCopied("failed");

    // Insecure contexts have no Clipboard API.
    if (navigator.clipboard === undefined) {
      fail();
      return;
    }

    try {
      await navigator.clipboard.writeText(account.address);
      setCopied("copied");
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
      timer.current = setTimeout(() => setCopied("idle"), 2000);
    } catch {
      fail();
    }
  }, [account.address]);

  const disconnect = onDisconnect ?? account.disconnect;

  return (
    <>
      <dl className="acct-dl">
        <div className="acct-row">
          <dt>{t("status")}</dt>
          <dd className="acct-on">{t("connected")}</dd>
        </div>
        <div className="acct-row">
          <dt>{t("address")}</dt>
          <dd title={account.address}>
            {copied === "failed" ? account.address : shortenAddress(account.address)}
          </dd>
        </div>
        <div className="acct-row">
          <dt>{t("network")}</dt>
          <dd>{chainLabel}</dd>
        </div>
        <div className="acct-row">
          <dt>{t("access")}</dt>
          <dd>{t("readOnly")}</dd>
        </div>
      </dl>
      <div className="acct-actions">
        {/* The label change is the confirmation, visual and announced for the
            focused button; the status region only reports a failure, so the
            success is never announced twice. */}
        <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>
          {copied === "copied" ? header("copied") : t("copy")}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={disconnect}>
          {t("disconnect")}
        </button>
      </div>
      <span className="sr-only" role="status">
        {copied === "failed" ? header("copyFailed") : ""}
      </span>
    </>
  );
}

/**
 * The header's connected control: a real button showing the network and the
 * short address, opening the account panel. Escape, a click outside or focus
 * leaving the panel closes it; Escape and an outside click return focus to the
 * button, and Tab simply continues to the next control.
 */
export function AccountChip({
  account,
  onDisconnect,
}: {
  account: WalletAccount;
  onDisconnect?: () => void;
}) {
  const t = useTranslations("ui");
  const chainLabel = useChainLabel(account);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!open || wrap === null) {
      return;
    }

    const onPointerDown = (event: Event) => {
      if (!wrap.contains(event.target as Node)) {
        // Focus goes back to the chip first; a focusable target still takes it
        // on the click's own default action.
        close();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };

    // A panel left open while focus moved on covers the page behind it. Closing
    // only when focus lands on another element outside the wrap keeps Tab
    // natural (the next control keeps it) without treating a press on the
    // panel's own text as a departure: that blurs to nothing and reports a null
    // `relatedTarget`, and closing there would stop the visitor selecting the
    // address after a failed copy.
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (next instanceof Node && !wrap.contains(next)) {
        setOpen(false);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    wrap.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      wrap.removeEventListener("focusout", onFocusOut);
    };
  }, [open, close]);

  const disconnect = useCallback(() => {
    setOpen(false);
    if (onDisconnect) {
      onDisconnect();
      return;
    }
    account.disconnect();
  }, [account.disconnect, onDisconnect]);

  return (
    <div className="acct-wrap" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="chip"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="dot" aria-hidden="true" />
        <span className="net">{chainLabel}</span>
        <span>{shortenAddress(account.address)}</span>
        <span className="sr-only">{t("accountMenu")}</span>
      </button>

      {open ? (
        <div
          id={menuId}
          className="acct"
          role="dialog"
          aria-label={t("accountMenu")}
          // A press on the panel's text focuses its nearest focusable ancestor;
          // being one keeps that focus inside the wrap, so selecting the address
          // does not close the panel.
          tabIndex={-1}
        >
          <AccountPanel account={account} onDisconnect={disconnect} />
        </div>
      ) : null}
    </div>
  );
}
