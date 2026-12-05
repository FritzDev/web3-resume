import type { RegisteredChain } from "@/lib/chains";
import type { WalletAccount } from "./types";

/** What wagmi reports for the live connection. */
export type WalletConnection = {
  address: `0x${string}` | undefined;
  chainId: number | undefined;
  /** The wallet's own name for the chain, when it has one. */
  walletChainName: string | undefined;
};

/**
 * The account to publish for a connection, or `null` when no wallet is
 * connected.
 *
 * A wallet may sit on a chain the site does not register (the wagmi config only
 * holds registry chains), so the connection is published anyway, with a `null`
 * name. Dropping it would show Connect to a visitor who is already connected
 * and take away Copy and Disconnect; the header names the chain generically.
 */
export function connectedAccount(
  connection: WalletConnection,
  chains: readonly RegisteredChain[],
  disconnect: () => void,
): WalletAccount | null {
  const { address, chainId, walletChainName } = connection;

  if (address === undefined || chainId === undefined) {
    return null;
  }

  const chainName = chains.find((entry) => entry.id === chainId)?.name ?? walletChainName ?? null;

  return { address, chainId, chainName, disconnect };
}
