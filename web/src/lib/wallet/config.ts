import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { createStorage } from "@wagmi/core";
import { type RegisteredChain, toViemChain } from "@/lib/chains";
import { connectionCookieStorage } from "@/lib/wallet/storage";

/** The same cookie-backed, SSR-safe adapter on the server and in the browser. */
export function createWalletAdapter({
  chains,
  projectId,
}: {
  chains: readonly [RegisteredChain, ...RegisteredChain[]];
  projectId: string;
}): WagmiAdapter {
  return new WagmiAdapter({
    networks: chains.map(toViemChain),
    projectId,
    storage: createStorage({ storage: connectionCookieStorage }),
    ssr: true,
  });
}
