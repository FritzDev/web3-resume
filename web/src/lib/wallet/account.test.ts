import { describe, expect, it, vi } from "vitest";
import { POV_CHAINS } from "@/lib/chains";
import { connectedAccount } from "./account";

const ADDRESS = "0x7a3F0000000000000000000000000000000091cB";

describe("connectedAccount", () => {
  it("publishes nothing while no wallet is connected", () => {
    expect(
      connectedAccount(
        { address: undefined, chainId: undefined, walletChainName: undefined },
        POV_CHAINS,
        vi.fn(),
      ),
    ).toBeNull();
  });

  it("names a registered chain from the registry", () => {
    const account = connectedAccount(
      { address: ADDRESS, chainId: POV_CHAINS[0].id, walletChainName: "ignored" },
      POV_CHAINS,
      vi.fn(),
    );

    expect(account).toMatchObject({ address: ADDRESS, chainName: POV_CHAINS[0].name });
  });

  it("keeps the account on a chain the registry does not list, with no name", () => {
    const disconnect = vi.fn();
    const account = connectedAccount(
      { address: ADDRESS, chainId: 1, walletChainName: undefined },
      POV_CHAINS,
      disconnect,
    );

    expect(account).toEqual({ address: ADDRESS, chainId: 1, chainName: null, disconnect });
  });

  it("falls back to the wallet's own chain name when the wallet knows it", () => {
    const account = connectedAccount(
      { address: ADDRESS, chainId: 1, walletChainName: "Ethereum" },
      POV_CHAINS,
      vi.fn(),
    );

    expect(account?.chainName).toBe("Ethereum");
  });
});
