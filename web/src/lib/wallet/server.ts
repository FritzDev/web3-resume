import { cookieToInitialState, createConfig, createStorage } from "@wagmi/core";
import { http } from "viem";
import type { Chain } from "viem/chains";
import { POV_CHAINS, toViemChain } from "@/lib/chains";
import type { Mode } from "@/lib/mode";
import { connectionCookieStorage } from "@/lib/wallet/storage";

const [firstPreviewChain, ...otherPreviewChains] = POV_CHAINS;
const previewViemChains = [
  toViemChain(firstPreviewChain),
  ...otherPreviewChains.map(toViemChain),
] as [Chain, ...Chain[]];

/**
 * Server-side reading of wagmi's cookie, so a reload with a wallet already
 * connected renders the terminal personality in the first HTML byte instead of
 * flipping it after hydration.
 *
 * The config exists only to give `cookieToInitialState` a storage key; the
 * cookie format is the same whatever chains the site offers.
 */
const cookieConfig = createConfig({
  chains: previewViemChains,
  transports: Object.fromEntries(
    POV_CHAINS.map((chain) => [chain.id, http(chain.rpcUrl || undefined)]),
  ),
  storage: createStorage({ storage: connectionCookieStorage }),
  ssr: true,
  multiInjectedProviderDiscovery: false,
});

/** Terminal when the cookie holds a live connection, default otherwise. */
export function modeFromWagmiCookie(cookie: string | null | undefined): Mode {
  if (cookie === null || cookie === undefined || cookie === "") {
    return "default";
  }

  // wagmi persists `current`, `connections` and `chainId`, not the transient
  // `status` (it deliberately drops it on rehydration). A connection id is the
  // only reliable sign that a wallet was connected.
  const state = cookieToInitialState(cookieConfig, cookie);
  const current = state?.current;
  return typeof current === "string" && current !== "" ? "terminal" : "default";
}
