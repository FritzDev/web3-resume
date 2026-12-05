import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { createStorage } from "@wagmi/core";
import { type RegisteredChain, toViemChain } from "@/lib/chains";
import { connectionCookieStorage } from "@/lib/wallet/storage";
import { e2eMockConnector } from "@/lib/wallet/testing";

/** The same cookie-backed, SSR-safe adapter on the server and in the browser. */
export function createWalletAdapter({
  chains,
  projectId,
  e2eMockWallet = false,
}: {
  chains: readonly [RegisteredChain, ...RegisteredChain[]];
  projectId: string;
  /** Set only when the server sees `E2E_MOCK_WALLET=1` (the Playwright build). */
  e2eMockWallet?: boolean;
}): WagmiAdapter {
  return new WagmiAdapter({
    networks: chains.map(toViemChain),
    projectId,
    storage: createStorage({ storage: connectionCookieStorage }),
    ssr: true,
    ...(e2eMockWallet ? { connectors: [e2eMockConnector()] } : {}),
  });
}
