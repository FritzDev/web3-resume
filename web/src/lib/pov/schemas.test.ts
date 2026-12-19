import { describe, expect, it } from "vitest";
import { claimBodySchema, nonceBodySchema } from "./schemas";
import { nonceToBytes32 } from "./typed-data";

const LOWER = "0x00000000000000000000000000000000000b0b00";

describe("body schemas", () => {
  it("checksums the address it parses", () => {
    const parsed = nonceBodySchema.parse({
      address: LOWER,
      chainId: 1,
      turnstileToken: "t",
    });
    expect(parsed.address).toBe("0x00000000000000000000000000000000000B0b00");
  });

  it("refuses a mixed-case address whose checksum is wrong", () => {
    expect(
      nonceBodySchema.safeParse({
        address: "0x00000000000000000000000000000000000B0B00",
        chainId: 1,
        turnstileToken: "t",
      }).success,
    ).toBe(false);
  });

  it("parses a claim body and refuses an unpadded or odd nonce", () => {
    const body = {
      address: LOWER,
      chainId: 1,
      nonce: nonceToBytes32("a".repeat(32)),
      deadline: 1_900_000_000,
      signature: "0x1234",
    };
    expect(claimBodySchema.safeParse(body).success).toBe(true);
    expect(claimBodySchema.safeParse({ ...body, nonce: "0x01" }).success).toBe(false);
    expect(claimBodySchema.safeParse({ ...body, chainId: 0 }).success).toBe(false);
    expect(claimBodySchema.safeParse({ ...body, deadline: 2 ** 60 }).success).toBe(false);
  });
});
