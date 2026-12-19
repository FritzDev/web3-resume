"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ClaimCardState } from "@/components/claim-card";
import { useWallet } from "@/components/wallet-provider";
import type { RegisteredChain } from "@/lib/chains";
import { type ClaimDeps, type ClaimPhase, createClaimApi, runClaim } from "@/lib/pov/claim-flow";
import { createTurnstileWidget, type TurnstileWidget } from "@/lib/pov/turnstile-widget";

/** What the card shows for the live claim, derived from the wallet and the API. */
export type ClaimFlow = {
  state: ClaimCardState;
  selectedChainId: number;
  /** The transaction hash, once the relayer sent the mint. */
  txHash: string | undefined;
  tokenId: string | undefined;
  /** Explorer link to the claim: the transaction once claimed, the wallet when it already holds one. */
  explorerUrl: string | undefined;
  /** The bot check is running behind the Claim button. */
  busy: boolean;
  /** Seconds left of a rate limit, 0 outside the `rate` state. */
  rateSeconds: number;
  /** The wallet and the nonce the signing state shows, shortened. */
  nonce: string | undefined;
  challengeRef: (node: HTMLDivElement | null) => void;
  selectChain: (chainId: number) => void;
  claim: () => void;
  cancel: () => void;
  switchChain: () => void;
};

const IDLE: ClaimPhase = { kind: "idle" };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Drives the claim card from the wallet and the claim API (SPEC §4).
 *
 * The card's state is derived, not stored: the wallet decides `disconnected`,
 * `wrong` and (through `balanceOf`) `already`; the claim run decides the rest.
 * A disconnect, a new account or a chain choice ends the run in flight, so a
 * late answer never lands on a card that moved on.
 */
export function useClaimFlow({
  chains,
  defaultChainId,
}: {
  chains: readonly [RegisteredChain, ...RegisteredChain[]];
  defaultChainId: number;
}): ClaimFlow {
  const { account, actions } = useWallet();
  const [selectedChainId, setSelectedChainId] = useState(defaultChainId);
  const [phase, setPhase] = useState<ClaimPhase>(IDLE);
  /** Chains where the connected wallet is known to hold the token. */
  const [held, setHeld] = useState<ReadonlySet<number>>(new Set());
  const [clock, setClock] = useState(() => Date.now());
  const run = useRef(0);
  const container = useRef<HTMLDivElement | null>(null);
  const widget = useRef<TurnstileWidget | null>(null);

  const selected = chains.find((chain) => chain.id === selectedChainId) ?? chains[0];
  const address = account?.address;

  const endRun = useCallback(() => {
    run.current += 1;
    setPhase(IDLE);
  }, []);

  // A new account (or none) starts a fresh card; a wallet already on a site chain picks it.
  const previousAddress = useRef<string | undefined>(undefined);
  const walletChainId = account?.chainId;
  useEffect(() => {
    if (previousAddress.current === address) return;
    previousAddress.current = address;
    endRun();
    setHeld(new Set());
    if (walletChainId !== undefined && chains.some((chain) => chain.id === walletChainId)) {
      setSelectedChainId(walletChainId);
    }
  }, [address, walletChainId, chains, endRun]);

  // Show `already` before any signature: read the balance on the selected chain.
  const contract = selected.contractAddress;
  const selectedId = selected.id;
  useEffect(() => {
    if (address === undefined || actions === null || contract === null) return;
    let stale = false;
    actions
      .balanceOf(selectedId, contract, address)
      .then((balance) => {
        if (!stale && balance > 0n) {
          setHeld((current) => new Set(current).add(selectedId));
        }
      })
      // The read is an early hint: the claim API checks the balance again.
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [address, actions, contract, selectedId]);

  // Count a rate limit down, then hand the card back.
  const rateUntil = phase.kind === "rate" ? phase.until : null;
  useEffect(() => {
    if (rateUntil === null) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= rateUntil) {
        setPhase((current) => (current.kind === "rate" ? IDLE : current));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [rateUntil]);

  useEffect(
    () => () => {
      run.current += 1;
      widget.current?.dispose();
      widget.current = null;
    },
    [],
  );

  const challengeRef = useCallback((node: HTMLDivElement | null) => {
    if (container.current !== node) {
      widget.current?.dispose();
      widget.current = null;
    }
    container.current = node;
  }, []);

  const selectChain = useCallback(
    (chainId: number) => {
      if (chainId === selectedId) return;
      endRun();
      setSelectedChainId(chainId);
    },
    [endRun, selectedId],
  );

  const claim = useCallback(() => {
    if (address === undefined || actions === null) return;
    run.current += 1;
    const id = run.current;
    const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    const deps: ClaimDeps = {
      api: createClaimApi(),
      wallet: { signTypedData: actions.signTypedData },
      turnstileToken: async () => {
        if (siteKey === undefined || siteKey === "" || container.current === null) {
          throw new Error("the bot check is not configured");
        }
        widget.current ??= createTurnstileWidget(container.current, siteKey);
        return widget.current.token();
      },
      now: () => Date.now(),
      sleep,
    };
    void runClaim(
      deps,
      { address, chainId: selectedId, contract },
      {
        isCurrent: () => run.current === id,
        setPhase: (next) => {
          if (next.kind === "already" || next.kind === "claimed") {
            setHeld((current) => new Set(current).add(selectedId));
          }
          if (next.kind === "rate") {
            setClock(Date.now());
          }
          setPhase(next);
        },
      },
    );
  }, [address, actions, selectedId, contract]);

  const switchChain = useCallback(() => {
    // A refused switch leaves the card on `wrong`, which is already the honest state.
    actions?.switchChain(selectedId).catch(() => undefined);
  }, [actions, selectedId]);

  return useMemo<ClaimFlow>(() => {
    const base = {
      selectedChainId: selected.id,
      txHash: undefined,
      tokenId: undefined,
      explorerUrl: undefined,
      busy: false,
      rateSeconds: 0,
      nonce: undefined,
      challengeRef,
      selectChain,
      claim,
      cancel: endRun,
      switchChain,
    } satisfies Omit<ClaimFlow, "state">;

    if (account === null) {
      return { ...base, state: "disconnected" };
    }
    if (phase.kind === "signing") {
      return { ...base, state: "signing", nonce: phase.nonce };
    }
    if (phase.kind === "minting") {
      return { ...base, state: "minting", txHash: phase.txHash };
    }
    if (phase.kind === "claimed") {
      return {
        ...base,
        state: "claimed",
        txHash: phase.txHash,
        tokenId: phase.tokenId,
        explorerUrl: `${selected.explorerUrl}/tx/${phase.txHash}`,
      };
    }
    if (held.has(selected.id) || phase.kind === "already") {
      return {
        ...base,
        state: "already",
        explorerUrl: `${selected.explorerUrl}/address/${account.address}`,
      };
    }
    if (account.chainId !== selected.id) {
      return { ...base, state: "wrong" };
    }
    switch (phase.kind) {
      case "rejected":
        return { ...base, state: "rejected" };
      case "rate":
        return {
          ...base,
          state: "rate",
          rateSeconds: Math.max(1, Math.ceil((phase.until - clock) / 1000)),
        };
      case "daily":
        return { ...base, state: "daily" };
      case "error":
        return { ...base, state: "error" };
      case "verifying":
        return { ...base, state: "ready", busy: true };
      default:
        return { ...base, state: "ready" };
    }
  }, [
    account,
    phase,
    held,
    selected,
    clock,
    challengeRef,
    selectChain,
    claim,
    endRun,
    switchChain,
  ]);
}
