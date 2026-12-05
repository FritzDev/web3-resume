import { cookieToInitialState, createConfig, createStorage } from "@wagmi/core";
import { http } from "viem";
import type { Chain } from "viem/chains";
import { POV_CHAINS, toViemChain } from "@/lib/chains";
import { getReownProjectId } from "@/lib/env";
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

/** The only cookie the browser may receive: wagmi's persisted connection state. */
const STATE_COOKIE = "wagmi.store";

/**
 * Reduce the raw `Cookie` header to the one cookie the client component needs.
 *
 * Everything passed to a client component is serialized into the HTML and the
 * RSC payload, so forwarding the header would expose unrelated cookies,
 * HttpOnly ones included, to the page and to any injected script.
 */
export function wagmiCookieFrom(cookie: string | null | undefined): string | null {
  if (cookie === null || cookie === undefined || cookie === "") {
    return null;
  }

  const entry = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${STATE_COOKIE}=`));

  return entry ?? null;
}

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

let reportedProjectIdError = false;

/**
 * The public project id, or `null` when the environment has none.
 *
 * A build refuses to ship without it, but a deployment can still be served with
 * a different environment. That must disable the wallet, not fail every route:
 * the resume has to render without it. The first failure is logged once.
 */
export function reownProjectIdOrNull(
  source: Record<string, string | undefined> = process.env,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string | null {
  try {
    return getReownProjectId(source, nodeEnv) ?? null;
  } catch (error) {
    if (!reportedProjectIdError) {
      reportedProjectIdError = true;
      console.error(
        `[wallet] ${(error as Error).message}. The connect buttons stay disabled and the resume renders.`,
      );
    }
    return null;
  }
}
