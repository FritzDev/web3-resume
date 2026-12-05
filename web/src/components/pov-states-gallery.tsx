"use client";

import { useState } from "react";
import { ClaimCard, type ClaimCardState, useClaimCardCopy } from "@/components/claim-card";
import { connectWalletPlaceholder } from "@/components/connect-button";
import { DEFAULT_POV_CHAIN_ID, POV_CHAINS } from "@/lib/chains";

/** The 11 states, in SPEC §4 order, with the personality the real site shows. */
const STATES: ReadonlyArray<{
  state: ClaimCardState;
  label: string;
  mode: "default" | "terminal";
}> = [
  { state: "disconnected", label: "Not connected", mode: "default" },
  { state: "wrong", label: "Wrong network", mode: "terminal" },
  { state: "ready", label: "Ready to claim", mode: "terminal" },
  { state: "signing", label: "Waiting for signature", mode: "terminal" },
  { state: "rejected", label: "Signature rejected", mode: "terminal" },
  { state: "minting", label: "Minting", mode: "terminal" },
  { state: "claimed", label: "Claimed", mode: "terminal" },
  { state: "already", label: "Already claimed", mode: "terminal" },
  { state: "rate", label: "Too many requests", mode: "terminal" },
  { state: "daily", label: "Daily limit reached", mode: "terminal" },
  { state: "error", label: "Generic error", mode: "terminal" },
];

const SAMPLE_TX_HASH = "0x4be1c0ffee09af4be1c0ffee09af";
const SAMPLE_TOKEN_ID = "128";

function noop() {
  // A story: the buttons must be real and clickable, but there is no claim API here.
}

/**
 * Development-only gallery of every claim-card state, like
 * `design-kit/prototype/pov-states.html`. `disconnected` is shown in the
 * editorial personality and the rest in the terminal one, as on the real site.
 * Numbers and hashes are samples.
 */
export function PovStatesGallery() {
  return (
    <main id="main" className="pov-gallery" tabIndex={-1}>
      <div className="wrap">
        <div className="pov-gallery-head">
          <h1>Proof of Visit — claim states</h1>
          <p>
            Every state of the claim card, side by side. “Not connected” uses the editorial
            personality; the others only happen with a wallet connected, so they use the terminal
            one. The transaction hash and token number are samples.
          </p>
        </div>

        <div className="pov-gallery-grid">
          {STATES.map((entry, index) => (
            <div className="pov-gallery-cell" data-mode={entry.mode} key={entry.state}>
              <p className="pov-gallery-label">
                {String(index + 1).padStart(2, "0")} · {entry.label}
              </p>
              <GalleryCard state={entry.state} />
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}

function GalleryCard({ state }: { state: ClaimCardState }) {
  const [selectedChainId, setSelectedChainId] = useState(DEFAULT_POV_CHAIN_ID);
  const copy = useClaimCardCopy(POV_CHAINS, selectedChainId);

  return (
    <ClaimCard
      state={state}
      chains={POV_CHAINS}
      selectedChainId={selectedChainId}
      copy={copy}
      txHash={state === "minting" ? SAMPLE_TX_HASH : undefined}
      tokenId={state === "claimed" ? SAMPLE_TOKEN_ID : undefined}
      onConnect={connectWalletPlaceholder}
      onSwitchChain={noop}
      onSelectChain={setSelectedChainId}
      onClaim={noop}
      onCancel={noop}
      onRetry={noop}
    />
  );
}
