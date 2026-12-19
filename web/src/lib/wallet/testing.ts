import { type Config, connect, disconnect, mock } from "@wagmi/core";
import { UserRejectedRequestError } from "viem";

/**
 * Anvil's first development account: public, generated, never a real wallet.
 */
export const E2E_ACCOUNT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

/** What the e2e wallet "signs": 65 bytes of nothing, which only the mocked API accepts. */
const E2E_SIGNATURE = `0x${"11".repeat(65)}`;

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
  const connector = mock({ accounts: [E2E_ACCOUNT] });

  // The stock mock forwards typed-data signing to the chain's RPC, which no test has.
  // Answer it here, as the test asks through `window.__povE2E.signing`.
  return ((config: Parameters<typeof connector>[0]) => {
    const instance = connector(config);
    return {
      ...instance,
      async getProvider(parameters?: { chainId?: number }) {
        const provider = await instance.getProvider.call(instance, parameters);
        return {
          ...provider,
          request: async (arguments_: { method: string; params?: unknown }) => {
            if (arguments_.method !== "eth_signTypedData_v4") {
              return (provider.request as (arguments_: unknown) => Promise<unknown>)(arguments_);
            }
            const mode = window.__povE2E?.signing ?? "approve";
            if (mode === "reject") {
              throw new UserRejectedRequestError(new Error("The e2e wallet refused to sign."));
            }
            if (mode === "hang") {
              return new Promise<never>(() => undefined);
            }
            return E2E_SIGNATURE;
          },
        };
      },
    };
  }) as typeof connector;
}

declare global {
  interface Window {
    /** Set only by the end-to-end server; see `installE2EWallet`. */
    __povE2E?: {
      /** How the wallet answers a signature request; defaults to `approve`. */
      signing?: "approve" | "reject" | "hang";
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
