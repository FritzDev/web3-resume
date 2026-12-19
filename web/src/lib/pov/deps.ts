import { getServerPovChains } from "@/lib/chains/registry";
import { getTurnstileSecret } from "@/lib/env";
import { getAbuseStore } from "@/lib/store";
import { getPovChainClient } from "./chain-client";
import type { PovDeps } from "./handlers";
import { unconfiguredMinter } from "./minter";
import { createTurnstileVerifier, type TurnstileVerifier } from "./turnstile";

/** What a process without a Turnstile secret (local dev, tests) uses: every token passes. */
const skipTurnstile: TurnstileVerifier = async () => true;

/**
 * The real collaborators of the two routes, built per request from the
 * environment. Each is memoised by its own module (the store, the chain
 * clients), so a warm serverless instance reuses connections.
 */
export function getPovDeps(): PovDeps {
  const secret = getTurnstileSecret();
  return {
    chains: getServerPovChains,
    store: getAbuseStore(),
    chainClient: getPovChainClient,
    turnstile: secret === undefined ? skipTurnstile : createTurnstileVerifier(secret),
    // The relayer issue replaces this with the real minter.
    minter: unconfiguredMinter,
    now: Date.now,
  };
}
