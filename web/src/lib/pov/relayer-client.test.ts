import { describe, expect, it } from "vitest";
import { bump, bumpFees } from "./relayer-client";

describe("fee bumps", () => {
  it("raises a value by a percentage, rounding up so a tiny fee still grows", () => {
    expect(bump(100n, 25)).toBe(125n);
    expect(bump(1n, 25)).toBe(2n);
    expect(bump(0n, 25)).toBe(0n);
    expect(bump(1000n, 0)).toBe(1000n);
  });

  it("bumps the fields a transaction has and no others", () => {
    expect(bumpFees({ maxFeePerGas: 100n, maxPriorityFeePerGas: 10n }, 25)).toEqual({
      maxFeePerGas: 125n,
      maxPriorityFeePerGas: 13n,
    });
    expect(bumpFees({ gasPrice: 80n }, 50)).toEqual({ gasPrice: 120n });
    expect(bumpFees({}, 25)).toEqual({});
  });
});
