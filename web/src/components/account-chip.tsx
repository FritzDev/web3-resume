"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { shortenAddress } from "@/lib/wallet/address";
import type { WalletAccount } from "@/lib/wallet/types";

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
  const [copied, setCopied] = useState(false);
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
    // Insecure contexts have no Clipboard API: leave the button unchanged rather
    // than claiming a copy that did not happen.
    if (navigator.clipboard === undefined) {
      return;
    }

    try {
      await navigator.clipboard.writeText(account.address);
      setCopied(true);
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // A refused clipboard leaves the address selectable in the row above.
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
          <dd title={account.address}>{shortenAddress(account.address)}</dd>
        </div>
        <div className="acct-row">
          <dt>{t("network")}</dt>
          <dd>{account.chainName}</dd>
        </div>
        <div className="acct-row">
          <dt>{t("access")}</dt>
          <dd>{t("readOnly")}</dd>
        </div>
      </dl>
      <div className="acct-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>
          {copied ? header("copied") : t("copy")}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={disconnect}>
          {t("disconnect")}
        </button>
      </div>
      <span className="sr-only" role="status">
        {copied ? header("copied") : ""}
      </span>
    </>
  );
}

/**
 * The header's connected control: a real button showing the network and the
 * short address, opening the account panel. Escape or a click outside closes it
 * and returns focus to the button.
 */
export function AccountChip({ account }: { account: WalletAccount }) {
  const t = useTranslations("ui");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    const onPointerDown = (event: Event) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, close]);

  const disconnect = useCallback(() => {
    setOpen(false);
    account.disconnect();
  }, [account]);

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
        <span className="net">{account.chainName}</span>
        <span>{shortenAddress(account.address)}</span>
        <span className="sr-only">{t("accountMenu")}</span>
      </button>

      {open ? (
        <div id={menuId} className="acct" role="dialog" aria-label={t("accountMenu")}>
          <AccountPanel account={account} onDisconnect={disconnect} />
        </div>
      ) : null}
    </div>
  );
}
