import { type Config, connect, disconnect, mock } from "@wagmi/core";

/**
 * Anvil's first development account: public, generated, never a real wallet.
 */
export const E2E_ACCOUNT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

/**
 * A wagmi mock connector for the end-to-end tests only.
 *
 * The server decides whether to load this module (`E2E_MOCK_WALLET` is a server
 * environment variable): a normal production deployment leaves it unset, so
 * this connector is never added and the bridge below never appears. The
 * connector approves itself, which is exactly what lets the tests drive a full
 * connect/boot/disconnect cycle without a wallet extension.
 */
export function e2eMockConnector() {
  return mock({ accounts: [E2E_ACCOUNT] });
}

declare global {
  interface Window {
    /** Set only by the end-to-end server; see `installE2EWallet`. */
    __povE2E?: {
      connect: () => Promise<void>;
      disconnect: () => Promise<void>;
    };
  }
}

/**
 * Exposes the two account transitions to Playwright. Returns a cleanup that
 * removes the bridge when the wallet runtime unmounts.
 */
export function installE2EWallet(config: Config): () => void {
  const connector = config.connectors.find((candidate) => candidate.id === "mock");

  if (connector === undefined) {
    return () => undefined;
  }

  window.__povE2E = {
    connect: async () => {
      await connect(config, { connector });
    },
    disconnect: async () => {
      await disconnect(config);
    },
  };

  return () => {
    delete window.__povE2E;
  };
}
