import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { type CreateConfigParameters, createStorage } from "@wagmi/core";
import { type RegisteredChain, toViemChain } from "@/lib/chains";
import { connectionCookieStorage } from "@/lib/wallet/storage";

/** The same cookie-backed, SSR-safe adapter on the server and in the browser. */
export function createWalletAdapter({
  chains,
  projectId,
  connectors = [],
}: {
  chains: readonly [RegisteredChain, ...RegisteredChain[]];
  projectId: string;
  /**
   * Extra wagmi connectors. Only the end-to-end build passes any, and it loads
   * them through a dynamic import so the mock never rides in the normal bundle.
   */
  connectors?: CreateConfigParameters["connectors"];
}): WagmiAdapter {
  return new WagmiAdapter({
    networks: chains.map(toViemChain),
    projectId,
    storage: createStorage({ storage: connectionCookieStorage }),
    ssr: true,
    ...(connectors.length > 0 ? { connectors } : {}),
  });
}
