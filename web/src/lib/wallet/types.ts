import type { RegisteredChain } from "@/lib/chains";
import type { Mode } from "@/lib/mode";

/** The slice of AppKit's modal the connect buttons and the e2e bridge call. */
export type WalletModal = {
  open: () => Promise<unknown>;
  /** Resolves once AppKit has finished hydrating the persisted connection. */
  ready: () => Promise<void>;
};

/**
 * The connected account the header may show: its address, the chain the wallet
 * is on, and the action that ends the connection. The runtime publishes plain
 * data here, so the header never calls a wagmi hook of its own.
 */
export type WalletAccount = {
  address: `0x${string}`;
  chainId: number;
  /**
   * Display name from the chain registry, or `null` when the wallet sits on a
   * chain the site does not list: the header still offers Copy and Disconnect,
   * naming the chain generically.
   */
  chainName: string | null;
  /** Disconnects the current wallet. */
  disconnect: () => void;
};

export type WalletRuntimeProps = {
  projectId: string;
  chains: readonly [RegisteredChain, ...RegisteredChain[]];
  cookies: string | null;
  /** Personality the server rendered from the connection cookie. */
  initialMode: Mode;
  siteUrl: string;
  appName: string;
  appDescription: string;
  /** Server-set (`E2E_MOCK_WALLET`): adds the mock connector the e2e tests drive. */
  e2eMockWallet: boolean;
  onReady: (modal: WalletModal) => void;
  /** The live connection, or `null` once it ends. */
  onAccount: (account: WalletAccount | null) => void;
};
