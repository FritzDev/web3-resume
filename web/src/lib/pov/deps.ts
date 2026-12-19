import { privateKeyToAccount } from "viem/accounts";
import { getServerPovChains } from "@/lib/chains/registry";
import { getRelayerConfig, getTurnstileSecret } from "@/lib/env";
import { getAbuseStore } from "@/lib/store";
import { createWebhookAlerter, logOnlyAlerter } from "./alert";
import { getPovChainClient } from "./chain-client";
import type { PovDeps } from "./handlers";
import { unconfiguredMinter, unconfiguredTracker } from "./minter";
import { createRelayer, type Relayer } from "./relayer";
import { createTurnstileVerifier, type TurnstileVerifier } from "./turnstile";

/** What a process without a Turnstile secret (local dev, tests) uses: every token passes. */
const skipTurnstile: TurnstileVerifier = async () => true;

let relayer: Relayer | null | undefined;

/**
 * The relayer for the environment, built once per process like the store: the
 * first call decides. `null` when no key is configured, so a site without a
 * relayer (local dev, a preview) still renders and answers; its claims end in
 * a plain `error`.
 */
export function getRelayer(): Relayer | null {
  if (relayer === undefined) {
    const config = getRelayerConfig();
    if (config.privateKey === undefined) {
      console.error("[relayer] RELAYER_PRIVATE_KEY is not set: claims will end in an error");
      relayer = null;
    } else {
      relayer = createRelayer({
        account: privateKeyToAccount(config.privateKey),
        chains: getServerPovChains,
        store: getAbuseStore(),
        minBalance: config.minBalance,
        alert:
          config.alertWebhookUrl === undefined
            ? logOnlyAlerter
            : createWebhookAlerter(config.alertWebhookUrl),
      });
    }
  }
  return relayer;
}

/** Forgets the relayer, so a test can build one from another environment. */
export function resetRelayerForTests(): void {
  relayer = undefined;
}

/**
 * The real collaborators of the routes, built per request from the
 * environment. Each is memoised by its own module (the store, the chain
 * clients, the relayer), so a warm serverless instance reuses connections.
 */
export function getPovDeps(): PovDeps {
  const secret = getTurnstileSecret();
  const active = getRelayer();
  return {
    chains: getServerPovChains,
    store: getAbuseStore(),
    chainClient: getPovChainClient,
    turnstile: secret === undefined ? skipTurnstile : createTurnstileVerifier(secret),
    minter: active ?? unconfiguredMinter,
    tracker: active ?? unconfiguredTracker,
    now: Date.now,
  };
}
