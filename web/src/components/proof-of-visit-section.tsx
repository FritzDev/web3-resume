"use client";

import Image from "next/image";
import { useLocale } from "next-intl";
import { type CSSProperties, useState } from "react";
import { ClaimCard, type ClaimCardCopy, useClaimCardCopy } from "@/components/claim-card";
import { useWallet } from "@/components/wallet-provider";
import type { ResumeContent } from "@/content/schema";
import { formatChainNames, type PovChain } from "@/lib/chains";

/** Every visible string outside the claim card, already translated. */
export type ProofOfVisitCopy = {
  /** Number shown before the title, from the section order. */
  number: string;
  /** Section heading in the editorial personality. */
  title: string;
  /** Command typed in the heading in the terminal personality, e.g. `cd ~/proof-of-visit`. */
  command: string;
  /** Introductory sentence under the heading. */
  lede: string;
  /** Caption beside the artwork. */
  artNote: string;
};

type ProofOfVisitSectionProps = ProofOfVisitCopy & {
  /** The kit's facts; `{chains}` in a label or a body is filled with the offered chain names. */
  facts: ResumeContent["proofOfVisitFacts"];
  chains: readonly [PovChain, ...PovChain[]];
  defaultChainId: number;
};

/**
 * Proof of Visit: the explanation, the facts and the artwork beside the claim
 * card. The page renders the `disconnected` state; milestone M5 drives the card
 * from the wallet and the claim API, using the same state names.
 *
 * Both personalities live in the markup and CSS shows the one matching
 * `data-mode`; the artwork tilts in on a CSS view timeline and the reduced-motion
 * rules make the final state static.
 */
export function ProofOfVisitSection({
  facts,
  number,
  title,
  command,
  lede,
  artNote,
  chains,
  defaultChainId,
}: ProofOfVisitSectionProps) {
  const [selectedChainId, setSelectedChainId] = useState(defaultChainId);
  const locale = useLocale();
  const { open, reason } = useWallet();
  const copy: ClaimCardCopy = useClaimCardCopy(chains, selectedChainId);
  const commandStyle = { "--n": command.length } as CSSProperties;
  // The kit has no chain names: its chain fact carries `{chains}`, filled here from
  // the same list the card offers, so the copy can never name a chain we do not mint on.
  const chainNames = formatChainNames(chains, locale);
  const fillChains = (text: string) => text.replaceAll("{chains}", chainNames);

  return (
    <section id="proof-of-visit" className="sec" aria-labelledby="h-pov">
      <div className="wrap">
        <div className="sec-h">
          <span className="sec-n d-only" aria-hidden="true">
            {number}
          </span>
          <h2 id="h-pov">
            <span className="d-only">{title}</span>
            <span className="t-only">
              <span className="ps" aria-hidden="true">
                $
              </span>{" "}
              <span className="tcmd" style={commandStyle}>
                {command}
              </span>
              <span className="caret caret-sm" aria-hidden="true" />
            </span>
          </h2>
        </div>

        <p className="lede">{lede}</p>

        <div className="pov">
          <div>
            <ul className="pov-facts">
              {facts.map((fact) => (
                <li key={fact.a}>
                  <b>{fillChains(fact.a)}</b>
                  {fillChains(fact.b)}
                </li>
              ))}
            </ul>
            <div className="pov-art">
              {/* Decorative: the note beside it says what the artwork is. */}
              <Image src="/pov-nft.svg" alt="" width={120} height={120} unoptimized />
              <p>{artNote}</p>
            </div>
          </div>

          <ClaimCard
            state="disconnected"
            chains={chains}
            selectedChainId={selectedChainId}
            copy={copy}
            onConnect={open ?? undefined}
            connectUnavailableReason={open === null ? (reason ?? undefined) : undefined}
            onSelectChain={setSelectedChainId}
          />
        </div>
      </div>
    </section>
  );
}
