"use client";

import { useTranslations } from "next-intl";

/**
 * Wallet slot placeholder: milestone M3 passes AppKit's modal opener to the
 * header and the claim card instead. Sharing one function keeps both connect
 * buttons behaving alike (and tested alike) until then.
 */
export function connectWalletPlaceholder(): void {
  // Deliberately empty: no wallet is wired yet.
}

type ConnectButtonProps = {
  /** `Connect` instead of `Connect wallet`, for the phone header. */
  compact?: boolean;
  block?: boolean;
  className?: string;
  /**
   * Wallet slot: milestone M3 passes AppKit's modal opener here. Until then the
   * button calls `connectWalletPlaceholder`.
   */
  onConnect?: () => void;
};

/**
 * The header's connect control. M3 replaces it with the AppKit modal and the
 * connected account chip; the surrounding layout (and its read-only note)
 * stays the same.
 */
export function ConnectButton({
  compact = false,
  block = false,
  className,
  onConnect,
}: ConnectButtonProps) {
  const t = useTranslations("ui");
  const classes = ["btn", "btn-primary", "btn-sm", block ? "btn-block" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");

  return (
    <button type="button" className={classes} onClick={onConnect ?? connectWalletPlaceholder}>
      {compact ? (
        t("connectShort")
      ) : (
        <>
          <WalletIcon />
          {t("connect")}
        </>
      )}
    </button>
  );
}

function WalletIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="6" width="18" height="14" rx="2" />
      <path d="M3 10h18" />
      <path d="M16 15h2" />
    </svg>
  );
}
