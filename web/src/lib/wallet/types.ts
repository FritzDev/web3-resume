import type { RegisteredChain } from "@/lib/chains";
import type { Mode } from "@/lib/mode";

/** The slice of AppKit's modal the connect buttons call. */
export type WalletModal = {
  open: () => Promise<unknown>;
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
  onReady: (modal: WalletModal) => void;
};
