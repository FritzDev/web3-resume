import { describe, expect, it } from "vitest";
import { modeFromWagmiCookie } from "./server";

function cookieWithCurrent(current: string | null): string {
  return `wagmi.store=${JSON.stringify({
    state: { connections: { __type: "Map", value: [] }, chainId: 84532, current },
    version: 3,
  })}`;
}

describe("modeFromWagmiCookie", () => {
  it("uses the default personality without a wallet cookie", () => {
    expect(modeFromWagmiCookie(null)).toBe("default");
    expect(modeFromWagmiCookie(undefined)).toBe("default");
    expect(modeFromWagmiCookie("")).toBe("default");
  });

  it("uses terminal for a persisted connection, so a reload does not flash the default", () => {
    expect(modeFromWagmiCookie(cookieWithCurrent("injected"))).toBe("terminal");
    expect(modeFromWagmiCookie(cookieWithCurrent("walletConnect"))).toBe("terminal");
  });

  it("keeps the default personality when the cookie is disconnected or unusable", () => {
    expect(modeFromWagmiCookie(cookieWithCurrent(null))).toBe("default");
    expect(modeFromWagmiCookie("wagmi.store={not json")).toBe("default");
    expect(modeFromWagmiCookie("other=1")).toBe("default");
  });
});
