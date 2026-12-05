"use client";

import { type AppKitOptions, createAppKit, useAppKitTheme } from "@reown/appkit/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Chain } from "viem";
import { cookieToInitialState, WagmiProvider } from "wagmi";
import { useMode } from "@/components/mode-provider";
import { WalletModeSync } from "@/components/wallet-mode-sync";
import { toViemChain } from "@/lib/chains";
import { createWalletAdapter } from "@/lib/wallet/config";
import { installE2EWallet } from "@/lib/wallet/testing";
import type { WalletModal, WalletRuntimeProps } from "@/lib/wallet/types";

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
export default function WalletRuntime({
  projectId,
  chains,
  cookies,
  initialMode,
  siteUrl,
  appName,
  appDescription,
  e2eMockWallet,
  onReady,
}: WalletRuntimeProps) {
  const [queryClient] = useState(() => new QueryClient());
  const runtime = useRef<RuntimeInstance | null>(null);

  if (runtime.current === null) {
    const adapter = createWalletAdapter({ chains, projectId, e2eMockWallet });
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
    });
    runtime.current = { adapter, modal };
  }

  const { adapter, modal } = runtime.current;
  const initialState = useMemo(
    () => cookieToInitialState(adapter.wagmiConfig, cookies),
    [adapter, cookies],
  );

  const open = useCallback(() => modal.open(), [modal]);

  useEffect(() => {
    onReady({ open });
  }, [onReady, open]);

  // End-to-end builds only: Playwright drives connect and disconnect through it.
  // Wait for AppKit's initialize(), whose connection sync would otherwise undo a
  // connect made while it was still running.
  useEffect(() => {
    if (!e2eMockWallet) {
      return;
    }

    let cleanup: (() => void) | undefined;
    let disposed = false;

    const install = async () => {
      await modal.ready?.();

      if (!disposed) {
        cleanup = installE2EWallet(adapter.wagmiConfig);
      }
    };

    void install();

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [adapter, modal, e2eMockWallet]);

  return (
    <WagmiProvider config={adapter.wagmiConfig} initialState={initialState}>
      <QueryClientProvider client={queryClient}>
        <WalletModeSync initialMode={initialMode} />
        <WalletThemeSync />
      </QueryClientProvider>
    </WagmiProvider>
  );
}
