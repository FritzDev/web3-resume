import { createPublicClient, custom } from "viem";
import { describe, expect, it, vi } from "vitest";
import { createViemChainClient, getPovChainClient } from "./chain-client";
import { CHAIN_ID, CONTRACT, createHarness, fakeChain, signedClaim, testAccount } from "./testing";
import { claimTypedData } from "./typed-data";

describe("createViemChainClient", () => {
  it("verifies through the public client with the domain, types and message of the claim", async () => {
    const verifyTypedData = vi.fn(async () => true);
    const client = createViemChainClient(fakeChain(CHAIN_ID, CONTRACT), {
      verifyTypedData,
      readContract: vi.fn(),
    } as never);
    const wallet = testAccount().address;
    const typedData = claimTypedData({
      chainId: CHAIN_ID,
      contract: CONTRACT,
      wallet,
      nonce: `0x${"00".repeat(32)}`,
      deadline: 1_900_000_000,
    });

    const valid = await client.verifyClaim({ wallet, signature: "0x1234", typedData });

    expect(valid).toBe(true);
    expect(verifyTypedData).toHaveBeenCalledWith({
      address: wallet,
      signature: "0x1234",
      domain: typedData.domain,
      types: typedData.types,
      primaryType: "Claim",
      message: typedData.message,
    });
  });

  it("reads balanceOf on the contract", async () => {
    const readContract = vi.fn(async () => 3n);
    const client = createViemChainClient(fakeChain(CHAIN_ID, CONTRACT), {
      verifyTypedData: vi.fn(),
      readContract,
    } as never);
    const wallet = testAccount().address;

    expect(await client.balanceOf(CONTRACT, wallet)).toBe(3n);
    expect(readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: CONTRACT,
        functionName: "balanceOf",
        args: [wallet],
      }),
    );
  });

  it("accepts a real EOA signature through a real public client even when the RPC is down", async () => {
    // viem falls back to ECDSA recovery when the on-chain verifier cannot be reached.
    const publicClient = createPublicClient({
      transport: custom({
        async request() {
          throw new Error("rpc down");
        },
      }),
    });
    const client = createViemChainClient(fakeChain(CHAIN_ID, CONTRACT), publicClient);
    const harness = createHarness();
    const claim = await signedClaim(harness);
    const typedData = claimTypedData({
      chainId: CHAIN_ID,
      contract: CONTRACT,
      wallet: claim.account.address,
      nonce: claim.nonce,
      deadline: claim.deadline,
    });

    expect(
      await client.verifyClaim({
        wallet: claim.account.address,
        signature: claim.signature,
        typedData,
      }),
    ).toBe(true);
  });

  it("rejects, rather than answering invalid, when a smart-wallet signature cannot be checked because the RPC is down", async () => {
    // Not recoverable as ECDSA, so only the chain could vouch for it. viem turns the
    // transport failure into `false`; the claim must be retryable, not "signature rejected".
    const publicClient = createPublicClient({
      transport: custom({
        async request() {
          throw new Error("rpc down");
        },
      }),
    });
    const client = createViemChainClient(fakeChain(CHAIN_ID, CONTRACT), publicClient);
    const wallet = testAccount().address;
    const typedData = claimTypedData({
      chainId: CHAIN_ID,
      contract: CONTRACT,
      wallet,
      nonce: `0x${"00".repeat(32)}`,
      deadline: 1_900_000_000,
    });

    await expect(
      client.verifyClaim({ wallet, signature: `0x${"ab".repeat(100)}`, typedData }),
    ).rejects.toThrow();
  });

  it("answers invalid when the chain responds and does not vouch for the signature", async () => {
    const publicClient = createPublicClient({
      transport: custom({
        async request({ method }) {
          if (method === "eth_chainId") {
            return `0x${CHAIN_ID.toString(16)}`;
          }
          return "0x0";
        },
      }),
    });
    const client = createViemChainClient(fakeChain(CHAIN_ID, CONTRACT), publicClient);
    const wallet = testAccount().address;
    const typedData = claimTypedData({
      chainId: CHAIN_ID,
      contract: CONTRACT,
      wallet,
      nonce: `0x${"00".repeat(32)}`,
      deadline: 1_900_000_000,
    });

    expect(
      await client.verifyClaim({ wallet, signature: `0x${"ab".repeat(100)}`, typedData }),
    ).toBe(false);
  });

  it("builds its own public client from the chain's server RPC when none is given", () => {
    const client = createViemChainClient({
      ...fakeChain(CHAIN_ID, CONTRACT),
      serverRpcUrl: "http://127.0.0.1:1",
    });

    expect(client.verifyClaim).toBeTypeOf("function");
    expect(client.balanceOf).toBeTypeOf("function");
  });
});

describe("getPovChainClient", () => {
  it("keeps one client per chain and endpoint", () => {
    const chain = fakeChain(CHAIN_ID, CONTRACT);

    expect(getPovChainClient(chain)).toBe(getPovChainClient({ ...chain }));
    expect(getPovChainClient({ ...chain, serverRpcUrl: "https://other.test" })).not.toBe(
      getPovChainClient(chain),
    );
  });
});
