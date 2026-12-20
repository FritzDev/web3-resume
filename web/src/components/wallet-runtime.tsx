"use client";

import { type AppKitOptions, createAppKit, useAppKitTheme } from "@reown/appkit/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { baseAccount } from "@wagmi/connectors/baseAccount";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Chain } from "viem";
import {
  cookieToInitialState,
  useConfig,
  useConnection,
  useDisconnect,
  WagmiProvider,
} from "wagmi";
import { readContract, signTypedData, switchChain } from "wagmi/actions";
import { useMode } from "@/components/mode-provider";
import { WalletModeSync } from "@/components/wallet-mode-sync";
import { type RegisteredChain, toViemChain } from "@/lib/chains";
import { connectedAccount } from "@/lib/wallet/account";
import { createWalletAdapter } from "@/lib/wallet/config";
import type {
  WalletAccount,
  WalletActions,
  WalletModal,
  WalletRuntimeProps,
} from "@/lib/wallet/types";

/** The Playwright-only module, loaded on demand so it stays out of the wallet chunk. */
type E2EWalletModule = typeof import("@/lib/wallet/testing");

type ThemeVariables = NonNullable<AppKitOptions["themeVariables"]>;

/** Read the live design tokens AppKit has to match. No colour is duplicated here. */
function readThemeVariables(): ThemeVariables {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string) => styles.getPropertyValue(name).trim();
  const accent = token("--color-accent");
  const fontFamily = token("--font-body");
  const radius = token("--radius-md");

  return {
    "--apkt-color-mix-strength": 12,
    ...(accent === "" ? {} : { "--apkt-accent": accent, "--apkt-color-mix": accent }),
    ...(fontFamily === "" ? {} : { "--apkt-font-family": fontFamily }),
    ...(radius === "" ? {} : { "--apkt-border-radius-master": radius }),
    ...(accent === "" ? {} : { "--w3m-accent": accent }),
  };
}

function themeModeFor(mode: "default" | "terminal"): "light" | "dark" {
  return mode === "terminal" ? "dark" : "light";
}

function currentPersonality(): "default" | "terminal" {
  return document.documentElement.dataset.mode === "terminal" ? "terminal" : "default";
}

/**
 * Keeps AppKit's palette on the site's tokens, and switches it with the
 * personality. The frame delay lets ModeProvider write `data-mode` first, so the
 * tokens read are the new ones.
 */
function WalletThemeSync() {
  const { mode } = useMode();
  const { setThemeMode, setThemeVariables } = useAppKitTheme();

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setThemeMode(themeModeFor(mode));
      setThemeVariables(readThemeVariables());
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, setThemeMode, setThemeVariables]);

  return null;
}

/**
 * Publishes the connected account to `WalletProvider`, with the chain name from
 * the registry when the site knows the chain. The header consumes plain data, so
 * it never imports wagmi.
 */
function WalletAccountSync({
  chains,
  onAccount,
}: {
  chains: readonly [RegisteredChain, ...RegisteredChain[]];
  onAccount: (account: WalletAccount | null) => void;
}) {
  const { address, chainId, chain } = useConnection();
  const { mutate: disconnect } = useDisconnect();
  const end = useCallback(() => disconnect(undefined), [disconnect]);

  useEffect(() => {
    onAccount(connectedAccount({ address, chainId, walletChainName: chain?.name }, chains, end));
  }, [address, chainId, chain, chains, end, onAccount]);

  return null;
}

/** The one contract call the site makes from the browser. */
const BALANCE_OF_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "owner", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

/** Publishes what the claim card asks of the wallet: switch, sign, and read the balance. */
function WalletActionsSync({ onActions }: { onActions: (actions: WalletActions | null) => void }) {
  const config = useConfig();
  const { address } = useConnection();

  useEffect(() => {
    onActions({
      async switchChain(chainId) {
        await switchChain(config, { chainId });
      },
      signTypedData: (typedData) =>
        signTypedData(config, {
          ...typedData,
          ...(address === undefined ? {} : { account: address }),
        }),
      balanceOf: (chainId, contract, owner) =>
        readContract(config, {
          chainId,
          address: contract,
          abi: BALANCE_OF_ABI,
          functionName: "balanceOf",
          args: [owner],
        }),
    });
    return () => onActions(null);
  }, [config, address, onActions]);

  return null;
}

type RuntimeInstance = {
  adapter: ReturnType<typeof createWalletAdapter>;
  modal: WalletModal;
};

/**
 * The AppKit + wagmi runtime, loaded only in the browser.
 *
 * `WalletProvider` renders it beside the page, so a lazy chunk that fails to
 * load takes the wallet down, never the resume.
 */
function WalletRuntimeInstance({
  projectId,
  chains,
  cookies,
  initialMode,
  siteUrl,
  appName,
  appDescription,
  e2eWallet,
  onReady,
  onAccount,
  onActions,
}: WalletRuntimeProps & { e2eWallet: E2EWalletModule | null }) {
  const [queryClient] = useState(() => new QueryClient());
  const runtime = useRef<RuntimeInstance | null>(null);

  if (runtime.current === null) {
    const adapter = createWalletAdapter({
      chains,
      projectId,
      connectors: [
        // AppKit adds its own `baseAccount` connector, with telemetry on, unless one exists.
        baseAccount({ preference: { telemetry: false } }),
        ...(e2eWallet === null ? [] : [e2eWallet.e2eMockConnector()]),
      ],
    });
    const [firstChain, ...otherChains] = chains;
    const networks: [Chain, ...Chain[]] = [
      toViemChain(firstChain),
      ...otherChains.map(toViemChain),
    ];
    const modal = createAppKit({
      adapters: [adapter],
      projectId,
      networks,
      defaultNetwork: networks[0],
      metadata: {
        name: appName,
        description: appDescription,
        url: siteUrl,
        icons: [new URL("/icon.svg", siteUrl).toString()],
      },
      themeMode: themeModeFor(currentPersonality()),
      themeVariables: readThemeVariables(),
      // No tracking, email or social login: this site reads an address and nothing else.
      features: { analytics: false, email: false, socials: false },
      // The Coinbase Wallet SDK sends usage telemetry to Coinbase on every page load, before
      // any wallet action. It stays off; Coinbase Wallet remains reachable through WalletConnect.
      // Base Account is added below with telemetry off (AppKit 2.0.0 has no option to drop it).
      enableCoinbase: false,
    });
    runtime.current = { adapter, modal };
  }

  const { adapter, modal } = runtime.current;
  const initialState = useMemo(
    () => cookieToInitialState(adapter.wagmiConfig, cookies),
    [adapter, cookies],
  );

  const walletModal = useMemo<WalletModal>(
    () => ({
      open: () => modal.open(),
      ready: () => modal.ready(),
    }),
    [modal],
  );

  useEffect(() => {
    onReady(walletModal);
  }, [onReady, walletModal]);

  // End-to-end builds only: Playwright drives connect and disconnect through it.
  // Wait for AppKit's initialize(), whose connection sync would otherwise undo a
  // connect made while it was still running.
  useEffect(() => {
    if (e2eWallet === null) {
      return;
    }

    let cleanup: (() => void) | undefined;
    let disposed = false;

    const install = async () => {
      try {
        await modal.ready();
      } catch (error) {
        // Without a ready AppKit the bridge's connect would be undone by the
        // initial sync, so log it instead of leaving a bare timeout.
        console.error(
          "[wallet] AppKit never finished initializing; the e2e bridge stays off.",
          error,
        );
        return;
      }

      if (!disposed) {
        cleanup = e2eWallet.installE2EWallet(adapter.wagmiConfig);
      }
    };

    void install();

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [adapter, modal, e2eWallet]);

  return (
    <WagmiProvider config={adapter.wagmiConfig} initialState={initialState}>
      <QueryClientProvider client={queryClient}>
        <WalletModeSync initialMode={initialMode} />
        <WalletAccountSync chains={chains} onAccount={onAccount} />
        <WalletActionsSync onActions={onActions} />
        <WalletThemeSync />
      </QueryClientProvider>
    </WagmiProvider>
  );
}

/**
 * Waits for the Playwright-only wallet module before mounting the runtime, so
 * the mock connector and the `window` bridge are fetched only in the e2e build.
 * A normal build imports nothing extra and mounts at once.
 */
export default function WalletRuntime(props: WalletRuntimeProps) {
  const [e2eWallet, setE2EWallet] = useState<E2EWalletModule | null>(null);

  useEffect(() => {
    if (!props.e2eMockWallet) {
      return;
    }

    let cancelled = false;

    import("@/lib/wallet/testing")
      .then((module) => {
        if (!cancelled) {
          setE2EWallet(module);
        }
      })
      .catch((error: unknown) => {
        console.error("[wallet] the end-to-end wallet module did not load.", error);
      });

    return () => {
      cancelled = true;
    };
  }, [props.e2eMockWallet]);

  if (props.e2eMockWallet && e2eWallet === null) {
    return null;
  }

  return <WalletRuntimeInstance {...props} e2eWallet={e2eWallet} />;
}
