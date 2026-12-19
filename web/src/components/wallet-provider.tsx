"use client";

import {
  Component,
  createContext,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { RegisteredChain } from "@/lib/chains";
import type { Mode } from "@/lib/mode";
import type { WalletAccount, WalletActions, WalletModal } from "@/lib/wallet/types";

export type WalletContextValue = {
  /** Opens the AppKit modal, or `null` while the wallet is unavailable. */
  open: (() => void) | null;
  /** Why the connect buttons are disabled, for their `title`. */
  reason: string | null;
  /** The connected wallet, or `null`. Plain data: no wagmi hook reaches the header. */
  account: WalletAccount | null;
  /** What the claim card asks of the wallet; `null` while the wallet is unavailable. */
  actions: WalletActions | null;
};

/**
 * Exported so a development story can render the header with a connected
 * account without a wallet. Production code reads it through `useWallet`.
 */
export const WalletContext = createContext<WalletContextValue>({
  open: null,
  reason: "Wallet connection is unavailable.",
  account: null,
  actions: null,
});

/** The connect buttons read this; outside a provider they stay disabled. */
export function useWallet(): WalletContextValue {
  return useContext(WalletContext);
}

type WalletProviderProps = {
  /** Public Reown project id, or `null` when the environment has none. */
  projectId: string | null;
  /** At least one chain; AppKit cannot start with an empty network list. */
  chains: readonly [RegisteredChain, ...RegisteredChain[]];
  /** Raw `Cookie` header, for wagmi's SSR hydration. */
  cookies: string | null;
  /** Personality the server rendered from that cookie. */
  initialMode: Mode;
  /** Public origin, for AppKit's metadata and icon. */
  siteUrl: string;
  appName: string;
  appDescription: string;
  /** Server-set (`E2E_MOCK_WALLET`), never a production value. */
  e2eMockWallet?: boolean;
  children: ReactNode;
};

/** The AppKit chunk is optional: a failed load disables the wallet, not the page. */
const WalletRuntime = lazy(() => import("./wallet-runtime"));

type BoundaryProps = {
  children: ReactNode;
  onError: () => void;
};

class WalletRuntimeBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(): void {
    this.props.onError();
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Mounts the wallet runtime beside the page and exposes only its modal opener
 * through context. It never wraps the resume, and it only imports AppKit after
 * hydration, so wallet code can fail without taking the content down.
 */
export function WalletProvider({
  projectId,
  chains,
  cookies,
  initialMode,
  siteUrl,
  appName,
  appDescription,
  e2eMockWallet = false,
  children,
}: WalletProviderProps) {
  const [mounted, setMounted] = useState(false);
  const [modal, setModal] = useState<WalletModal | null>(null);
  const [account, setAccount] = useState<WalletAccount | null>(null);
  const [actions, setActions] = useState<WalletActions | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (projectId === null && process.env.NODE_ENV !== "production") {
      console.warn(
        "[wallet] NEXT_PUBLIC_REOWN_PROJECT_ID is not set, so the connect buttons stay disabled. Add it to web/.env.local.",
      );
    }
  }, [projectId]);

  const handleReady = useCallback((next: WalletModal) => {
    setModal(next);
  }, []);

  /**
   * The runtime reports a fresh account object on every relevant change; keep
   * the previous one when nothing visible changed so the header does not churn.
   */
  const handleAccount = useCallback((next: WalletAccount | null) => {
    setAccount((current) => {
      if (current === next || current === null || next === null) {
        return current === next ? current : next;
      }

      const unchanged =
        current.address === next.address &&
        current.chainId === next.chainId &&
        current.chainName === next.chainName;

      return unchanged ? current : next;
    });
  }, []);

  const handleError = useCallback(() => {
    setFailed(true);
    // A torn-down runtime cannot disconnect; fall back to the disabled connect pair.
    setAccount(null);
    setActions(null);
  }, []);

  const open = useMemo<(() => void) | null>(() => {
    // A runtime that threw after reporting ready must stop answering: its modal
    // now refers to a torn-down AppKit instance.
    if (modal === null || failed) return null;
    return () => {
      // A closed or rejected modal is not an error the visitor must see.
      void modal.open().catch(() => undefined);
    };
  }, [modal, failed]);

  const reason =
    projectId === null
      ? process.env.NODE_ENV === "production"
        ? "Wallet connection is unavailable."
        : "Wallet connection is unavailable: set NEXT_PUBLIC_REOWN_PROJECT_ID in web/.env.local."
      : failed
        ? "Wallet connection could not load. The resume works without it."
        : "Wallet connection is starting.";

  const value = useMemo<WalletContextValue>(
    () => ({ open, reason, account, actions }),
    [open, reason, account, actions],
  );
  const canStart = projectId !== null && !failed;

  return (
    <WalletContext.Provider value={value}>
      {children}
      {mounted && canStart ? (
        <WalletRuntimeBoundary onError={handleError}>
          <Suspense fallback={null}>
            <WalletRuntime
              projectId={projectId}
              chains={chains}
              cookies={cookies}
              initialMode={initialMode}
              siteUrl={siteUrl}
              appName={appName}
              appDescription={appDescription}
              e2eMockWallet={e2eMockWallet}
              onReady={handleReady}
              onAccount={handleAccount}
              onActions={setActions}
            />
          </Suspense>
        </WalletRuntimeBoundary>
      ) : null}
    </WalletContext.Provider>
  );
}
