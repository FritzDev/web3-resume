import { describe, expect, it } from "vitest";
import {
  CLAIM_DOMAIN_NAME,
  CLAIM_DOMAIN_VERSION,
  claimTypedData,
  nonceFromBytes32,
  nonceToBytes32,
} from "./typed-data";

describe("claimTypedData", () => {
  it("binds the chain id and the contract in the domain and signs wallet, nonce, deadline", () => {
    const typedData = claimTypedData({
      chainId: 31001,
      contract: "0x00000000000000000000000000000000000a11ce",
      wallet: "0x00000000000000000000000000000000000b0b00",
      nonce: nonceToBytes32("1".repeat(32)),
      deadline: 1_900_000_000,
    });

    expect(typedData.domain).toEqual({
      name: CLAIM_DOMAIN_NAME,
      version: CLAIM_DOMAIN_VERSION,
      chainId: 31001,
      verifyingContract: "0x00000000000000000000000000000000000a11ce",
    });
    expect(typedData.primaryType).toBe("Claim");
    expect(typedData.types.Claim.map((field) => `${field.type} ${field.name}`)).toEqual([
      "address wallet",
      "bytes32 nonce",
      "uint256 deadline",
    ]);
    expect(typedData.message.deadline).toBe(1_900_000_000n);
  });
});

describe("nonce spelling", () => {
  it("round-trips a store token through its bytes32 form", () => {
    const stored = ["0123", "4567", "89ab", "cdef"].join("").repeat(2);
    const bytes32 = nonceToBytes32(stored);

    expect(bytes32).toBe(`0x${"0".repeat(32)}${stored}`);
    expect(nonceFromBytes32(bytes32)).toBe(stored);
  });

  it.each([
    "",
    "0x",
    `0x${"0".repeat(31)}${"a".repeat(33)}`,
    `0x${"0".repeat(32)}${"A".repeat(32)}`,
    `0x${"0".repeat(32)}${"a".repeat(31)}`,
    `${"0".repeat(32)}${"a".repeat(32)}`,
  ])("refuses %j", (value) => {
    expect(nonceFromBytes32(value)).toBeNull();
  });
});
