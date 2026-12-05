"use client";

import { useTranslations } from "next-intl";
import { useWallet } from "@/components/wallet-provider";

/**
 * Wallet slot placeholder for stories and tests that render the card outside a
 * wallet provider. The live site passes AppKit's modal opener instead.
 */
export function connectWalletPlaceholder(): void {
  // Deliberately empty: no wallet is wired here.
}

type ConnectButtonProps = {
  /** `Connect` instead of `Connect wallet`, for the phone header. */
  compact?: boolean;
  block?: boolean;
  className?: string;
  /** Overrides the provider's modal opener; used by the phone sheet to close first. */
  onConnect?: () => void;
  /** Runs before the modal opens, e.g. to close the sheet behind it. */
  onBeforeOpen?: () => void;
};

/**
 * The header's connect control. It opens AppKit's modal; until the optional
 * wallet runtime has loaded (or when its project id is missing) it is disabled
 * and says why, so the rest of the page never depends on wallet code.
 */
export function ConnectButton({
  compact = false,
  block = false,
  className,
  onConnect,
  onBeforeOpen,
}: ConnectButtonProps) {
  const t = useTranslations("ui");
  const wallet = useWallet();
  const action = onConnect ?? wallet.open;
  const classes = ["btn", "btn-primary", "btn-sm", block ? "btn-block" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");

  const handleClick = () => {
    if (action === null || action === undefined) return;
    onBeforeOpen?.();
    action();
  };

  return (
    <button
      type="button"
      className={classes}
      onClick={handleClick}
      aria-disabled={action === null || action === undefined || undefined}
      title={action === null || action === undefined ? (wallet.reason ?? undefined) : undefined}
    >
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
