"use client";

import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import type { CSSProperties, ReactNode, Ref } from "react";
import { connectWalletPlaceholder } from "@/components/connect-button";
import { formatChainNames, otherChainOf, type PovChain } from "@/lib/chains";

/** Every state the claim card can show (SPEC §4). */
export type ClaimCardState =
  | "disconnected"
  | "wrong"
  | "ready"
  | "signing"
  | "rejected"
  | "minting"
  | "claimed"
  | "already"
  | "rate"
  | "daily"
  | "error";

/**
 * Every visible string in the card, already translated and with the chain and
 * explorer names filled in. The card itself never names a chain and holds no
 * copy, so the same component serves any chain registry and both languages.
 */
export type ClaimCardCopy = {
  title: string;
  artAlt: string;
  sub: string;
  chainLabel: string;
  connect: string;
  newTab: string;
  txLabel: string;
  disconnected: { title: string; body: string };
  wrong: { title: string; body: string; action: string };
  ready: { badge: string; hint: string; action: string; checking: string };
  signing: {
    sign: string;
    mint: string;
    done: string;
    message: string;
    hint: string;
    cancel: string;
  };
  rejected: { title: string; body: string; action: string };
  minting: { signed: string; minting: string; done: string; hint: string };
  claimed: { token: string; body: string; viewOn: string };
  already: { title: string; body: string; viewOn: string; claimOther: string | null };
  rate: { title: string; body: string; action: string };
  daily: { title: string; body: string; action: string };
  error: { title: string; body: string; action: string };
};

type ClaimCardProps = {
  state: ClaimCardState;
  /** Offered chains, at least one. The card shows them in this order. */
  chains: readonly [PovChain, ...PovChain[]];
  /** The chain the visitor picked; must be one of `chains`. */
  selectedChainId: number;
  copy: ClaimCardCopy;
  /** Transaction hash, shown while minting. */
  txHash?: string;
  /** Token id, shown once the claim is confirmed. */
  tokenId?: string;
  /**
   * Full explorer link to the finished claim (its transaction, token or the
   * visitor's address). When absent, the card falls back to the chain's
   * explorer home page.
   */
  explorerUrl?: string;
  /** The bot check is running behind the claim button, which waits until it ends. */
  busy?: boolean;
  /**
   * Where the Cloudflare Turnstile widget mounts. Always rendered when given, so
   * the widget survives a state change; it is empty (and takes no room) unless
   * Cloudflare asks the visitor to interact.
   */
  challengeRef?: Ref<HTMLDivElement>;
  onConnect?: () => void;
  /**
   * Why the connect action is unavailable, from the wallet provider. When set,
   * the primary button is `aria-disabled` and titled, like the header's button,
   * instead of silently doing nothing.
   */
  connectUnavailableReason?: string;
  onSwitchChain?: () => void;
  onSelectChain?: (chainId: number) => void;
  onClaim?: () => void;
  onCancel?: () => void;
  onRetry?: () => void;
};

/** The states whose layout includes the chain selector (SPEC §4). */
const CHAIN_SELECTOR_STATES: ReadonlySet<ClaimCardState> = new Set([
  "wrong",
  "ready",
  "rejected",
  "already",
  "rate",
  "daily",
  "error",
]);

/**
 * The Proof of Visit claim card, in all 11 states.
 *
 * Presentational only: state, chains, selection and copy arrive as props. The
 * card is a polite live region, so a state change is announced; the error
 * notices add `role="alert"` for the ones the visitor must act on.
 */
export function ClaimCard({
  state,
  chains,
  selectedChainId,
  copy,
  txHash,
  tokenId,
  explorerUrl,
  busy = false,
  challengeRef,
  onConnect,
  connectUnavailableReason,
  onSwitchChain,
  onSelectChain,
  onClaim,
  onCancel,
  onRetry,
}: ClaimCardProps) {
  const selected = chains.find((chain) => chain.id === selectedChainId) ?? chains[0];
  const other = otherChainOf(chains, selected.id);
  const claimUrl = explorerUrl ?? selected.explorerUrl;
  const txUrl =
    txHash === undefined ? undefined : (explorerUrl ?? `${selected.explorerUrl}/tx/${txHash}`);

  return (
    <div className="claim" aria-live="polite" data-state={state}>
      <div className="claim-h">
        <Image src="/pov-nft.svg" alt={copy.artAlt} width={72} height={72} unoptimized />
        <div>
          <b>{copy.title}</b>
          <span>{copy.sub}</span>
        </div>
      </div>

      {CHAIN_SELECTOR_STATES.has(state) ? (
        <fieldset className="claim-field">
          <legend className="fieldlabel">{copy.chainLabel}</legend>
          <div className="seg">
            {chains.map((chain) => (
              <button
                key={chain.id}
                type="button"
                aria-pressed={chain.id === selected.id}
                onClick={() => onSelectChain?.(chain.id)}
              >
                <span
                  className="chain-ico"
                  style={{ "--chain-color": chain.badge } as CSSProperties}
                  aria-hidden="true"
                >
                  {chain.name.charAt(0)}
                </span>
                {chain.name}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}

      {state === "disconnected" ? (
        <>
          <Notice tone="info" title={copy.disconnected.title} body={copy.disconnected.body} />
          <button
            type="button"
            className="btn btn-primary"
            onClick={onConnect ?? connectWalletPlaceholder}
            aria-disabled={connectUnavailableReason === undefined ? undefined : true}
            title={connectUnavailableReason}
          >
            {copy.connect}
          </button>
        </>
      ) : null}

      {state === "wrong" ? (
        <>
          <Notice tone="warn" title={copy.wrong.title} body={copy.wrong.body} role="alert" />
          <button type="button" className="btn btn-primary" onClick={onSwitchChain}>
            {copy.wrong.action}
          </button>
        </>
      ) : null}

      {state === "ready" ? (
        <>
          <span className="free">
            <CheckIcon />
            {copy.ready.badge}
          </span>
          <p className="hint">{copy.ready.hint}</p>
          <button
            type="button"
            className="btn btn-primary"
            aria-disabled={busy ? true : undefined}
            aria-busy={busy ? true : undefined}
            onClick={busy ? undefined : onClaim}
          >
            {busy ? copy.ready.checking : copy.ready.action}
          </button>
        </>
      ) : null}

      {state === "signing" ? (
        <>
          <Steps
            steps={[
              { label: copy.signing.sign, status: "active" },
              { label: copy.signing.mint, status: "todo" },
              { label: copy.signing.done, status: "todo" },
            ]}
          />
          <pre className="sig">{copy.signing.message}</pre>
          <p className="hint">{copy.signing.hint}</p>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {copy.signing.cancel}
          </button>
        </>
      ) : null}

      {state === "rejected" ? (
        <>
          <Notice tone="warn" title={copy.rejected.title} body={copy.rejected.body} role="alert" />
          <button type="button" className="btn btn-primary" onClick={onClaim}>
            {copy.rejected.action}
          </button>
        </>
      ) : null}

      {state === "minting" ? (
        <>
          <Steps
            steps={[
              { label: copy.minting.signed, status: "done" },
              { label: copy.minting.minting, status: "active" },
              { label: copy.minting.done, status: "todo" },
            ]}
          />
          {txUrl === undefined || txHash === undefined ? null : (
            <p className="tx">
              {copy.txLabel}{" "}
              <a href={txUrl} target="_blank" rel="noopener noreferrer">
                <span aria-hidden="true">{shortenHash(txHash)}</span>
                <span className="sr-only">{txHash}</span>
                <span aria-hidden="true"> ↗</span>
                <span className="sr-only"> {copy.newTab}</span>
              </a>
            </p>
          )}
          <p className="hint">{copy.minting.hint}</p>
        </>
      ) : null}

      {state === "claimed" ? (
        <>
          <div className="won">
            <Image src="/pov-nft.svg" alt="" width={168} height={168} unoptimized />
            {tokenId === undefined ? null : (
              <p className="tok-n">
                {copy.claimed.token} #{tokenId}
              </p>
            )}
            <p>{copy.claimed.body}</p>
          </div>
          <ExplorerLink href={claimUrl} newTab={copy.newTab}>
            {copy.claimed.viewOn}
          </ExplorerLink>
        </>
      ) : null}

      {state === "already" ? (
        <>
          <Notice tone="ok" title={copy.already.title}>
            {copy.already.body}{" "}
            <ExplorerLink href={claimUrl} newTab={copy.newTab} inline>
              {copy.already.viewOn}
            </ExplorerLink>
          </Notice>
          {copy.already.claimOther === null ? null : (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                if (other) {
                  onSelectChain?.(other.id);
                }
              }}
            >
              {copy.already.claimOther}
            </button>
          )}
        </>
      ) : null}

      {state === "rate" ? (
        <>
          <Notice tone="warn" title={copy.rate.title} body={copy.rate.body} role="alert" />
          <button type="button" className="btn btn-primary" disabled>
            {copy.rate.action}
          </button>
        </>
      ) : null}

      {state === "daily" ? (
        <>
          <Notice tone="warn" title={copy.daily.title} body={copy.daily.body} role="alert" />
          <button type="button" className="btn btn-primary" disabled>
            {copy.daily.action}
          </button>
        </>
      ) : null}

      {state === "error" ? (
        <>
          <Notice tone="error" title={copy.error.title} body={copy.error.body} role="alert" />
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            {copy.error.action}
          </button>
        </>
      ) : null}

      {challengeRef === undefined ? null : <div className="claim-challenge" ref={challengeRef} />}
    </div>
  );
}

type NoticeTone = "info" | "warn" | "error" | "ok";

type NoticeProps = {
  tone: NoticeTone;
  title: string;
  body?: string;
  role?: "alert";
  children?: ReactNode;
};

const NOTICE_ICONS: Record<NoticeTone, ReactNode> = {
  info: <InfoIcon />,
  warn: <WarnIcon />,
  error: <WarnIcon />,
  ok: <CheckCircleIcon />,
};

function Notice({ tone, title, body, role, children }: NoticeProps) {
  return (
    <div className={`notice n-${tone}`} role={role}>
      {NOTICE_ICONS[tone]}
      <div>
        <b>{title}</b>
        {body === undefined ? null : <> {body}</>}
        {children}
      </div>
    </div>
  );
}

type StepStatus = "done" | "active" | "todo";

function Steps({ steps }: { steps: ReadonlyArray<{ label: string; status: StepStatus }> }) {
  return (
    <ol className="steps">
      {steps.map((step) => (
        <li key={step.label} className={step.status === "todo" ? "st-todo" : undefined}>
          <span className="st-i">
            {step.status === "done" ? <CheckIcon /> : null}
            {step.status === "active" ? <span className="spin" aria-hidden="true" /> : null}
            {step.status === "todo" ? <span className="ring-o" aria-hidden="true" /> : null}
          </span>
          {step.status === "active" ? <b>{step.label}</b> : step.label}
        </li>
      ))}
    </ol>
  );
}

type ExplorerLinkProps = {
  href: string;
  newTab: string;
  inline?: boolean;
  children: ReactNode;
};

function ExplorerLink({ href, newTab, inline = false, children }: ExplorerLinkProps) {
  return (
    <a
      className={inline ? undefined : "btn btn-ghost"}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
      <span aria-hidden="true"> ↗</span>
      <span className="sr-only"> {newTab}</span>
    </a>
  );
}

/** `0x4be1c0ffee09af` → `0x4be1…09af`, like the kit's transaction line. */
export function shortenHash(hash: string): string {
  return hash.length <= 12 ? hash : `${hash.slice(0, 6)}…${hash.slice(-4)}`;
}

/** The live values some strings carry. The defaults are the kit's samples, for the gallery. */
export type ClaimCardCopyDetails = {
  /** The connected wallet, shortened. */
  wallet: string;
  /** The nonce in the message being signed, shortened. */
  nonce: string;
  /** Seconds a rate limit has left. */
  seconds: number;
};

const SAMPLE_DETAILS: ClaimCardCopyDetails = {
  wallet: "0x7a3F…91cB",
  nonce: "0x8f3a…c2d1",
  seconds: 30,
};

/**
 * Build the card's copy for a chain and locale, from the message files. The
 * chain list is joined with `Intl.ListFormat` so each language supplies its own
 * "or" without a hard-coded separator.
 */
export function useClaimCardCopy(
  chains: readonly [PovChain, ...PovChain[]],
  selectedChainId: number,
  details: ClaimCardCopyDetails = SAMPLE_DETAILS,
): ClaimCardCopy {
  const t = useTranslations("site.proofOfVisit");
  const locale = useLocale();
  const selected = chains.find((chain) => chain.id === selectedChainId) ?? chains[0];
  const other = otherChainOf(chains, selected.id);
  const chainList = formatChainNames(chains, locale);

  return {
    title: t("title"),
    artAlt: t("artAlt"),
    sub: t("sub"),
    chainLabel: t("chooseChain"),
    connect: t("connect"),
    newTab: t("newTab"),
    txLabel: t("tx"),
    disconnected: {
      title: t("discT"),
      body: t("discB", { chains: chainList }),
    },
    wrong: {
      title: t("wrongT"),
      body: t("wrongB", { chain: selected.name }),
      action: t("switchTo", { chain: selected.name }),
    },
    ready: {
      badge: t("freeBadge"),
      hint: t("readyHint"),
      action: t("claimFree"),
      checking: t("checking"),
    },
    signing: {
      sign: t("stSign"),
      mint: t("stMint", { chain: selected.name }),
      done: t("stDone"),
      message: t("sigMsg", { chain: selected.name, wallet: details.wallet, nonce: details.nonce }),
      hint: t("signHint"),
      cancel: t("cancel"),
    },
    rejected: {
      title: t("rejT"),
      body: t("rejB"),
      action: t("tryAgain"),
    },
    minting: {
      signed: t("stSigned"),
      minting: t("stMinting", { chain: selected.name }),
      done: t("stDone"),
      hint: t("mintHint"),
    },
    claimed: {
      token: t("tokenLabel"),
      body: t("claimedB", { chain: selected.name }),
      viewOn: t("viewOn", { explorer: selected.explorer }),
    },
    already: {
      title: t("alrT"),
      body: t("alrB", { chain: selected.name }),
      viewOn: t("viewOn", { explorer: selected.explorer }),
      claimOther: other === undefined ? null : t("claimOther", { chain: other.name }),
    },
    rate: {
      title: t("rateT"),
      body: t("rateB", { seconds: details.seconds }),
      action: t("rateBtn", { seconds: details.seconds }),
    },
    daily: {
      title: t("dayT"),
      body: t("dayB"),
      action: t("claimFree"),
    },
    error: {
      title: t("errT"),
      body: t("errB"),
      action: t("retry"),
    },
  };
}

const ICON_PROPS = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function InfoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...ICON_PROPS}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}

function WarnIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...ICON_PROPS}>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v4M12 17h.01" />
    </svg>
  );
}

function CheckCircleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" {...ICON_PROPS}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12l3 3 5-6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" {...ICON_PROPS}>
      <path d="M5 12l5 5 9-10" />
    </svg>
  );
}
