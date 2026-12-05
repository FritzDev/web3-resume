import { describe, expect, it } from "vitest";
import { shortenAddress } from "./address";

describe("shortenAddress", () => {
  it("keeps the first six and last four characters with the kit's ellipsis", () => {
    expect(shortenAddress("0x7a3Fd2C9914bE7a07b1A7f2B2cD14e82A1B491cB")).toBe("0x7a3F…91cB");
  });

  it("keeps the address' own capitalisation", () => {
    expect(shortenAddress("0xAbCd0000000000000000000000000000000000eF")).toBe("0xAbCd…00eF");
  });

  it("returns anything that is not a 20-byte address unchanged", () => {
    expect(shortenAddress("0x1234")).toBe("0x1234");
    expect(shortenAddress("not an address")).toBe("not an address");
    expect(shortenAddress("0x7a3F00000000000000000000000000000000091cB00")).toBe(
      "0x7a3F00000000000000000000000000000000091cB00",
    );
  });
});
