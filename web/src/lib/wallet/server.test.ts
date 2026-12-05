import { afterEach, describe, expect, it, vi } from "vitest";
import { modeFromWagmiCookie, reownProjectIdOrNull, wagmiCookieFrom } from "./server";

function cookieWithCurrent(current: string | null): string {
  return `wagmi.store=${JSON.stringify({
    state: { connections: { __type: "Map", value: [] }, chainId: 84532, current },
    version: 3,
  })}`;
}

afterEach(() => {
  vi.restoreAllMocks();
});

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

describe("wagmiCookieFrom", () => {
  it("keeps only wagmi's store, so no other cookie reaches the client component", () => {
    const cookie = [
      "__Host-session=secret-session",
      "theme=dark",
      cookieWithCurrent("injected"),
      "wagmi.recentConnectorId=injected",
    ].join("; ");

    const forwarded = wagmiCookieFrom(cookie);

    expect(forwarded).not.toBeNull();
    expect(forwarded).toContain("wagmi.store=");
    expect(forwarded).not.toContain("secret-session");
    expect(forwarded).not.toContain("theme=");
    expect(forwarded).not.toContain("recentConnectorId");
    // The forwarded value is what the mode reader sees.
    expect(modeFromWagmiCookie(forwarded)).toBe("terminal");
  });

  it("returns nothing when the header has no wagmi store", () => {
    expect(wagmiCookieFrom(null)).toBeNull();
    expect(wagmiCookieFrom(undefined)).toBeNull();
    expect(wagmiCookieFrom("")).toBeNull();
    expect(wagmiCookieFrom("session=abc; theme=dark")).toBeNull();
    expect(wagmiCookieFrom("notwagmi.store=abc")).toBeNull();
  });
});

describe("reownProjectIdOrNull", () => {
  it("returns the id when the environment has one", () => {
    expect(
      reownProjectIdOrNull({ NEXT_PUBLIC_REOWN_PROJECT_ID: "public-test-id" }, "production"),
    ).toBe("public-test-id");
  });

  it("disables the wallet instead of failing the page when production has no id", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(reownProjectIdOrNull({}, "production")).toBeNull();
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0]?.[0]).toContain("NEXT_PUBLIC_REOWN_PROJECT_ID");

    // The failure is logged once, not on every request.
    expect(reownProjectIdOrNull({}, "production")).toBeNull();
    expect(consoleError).toHaveBeenCalledTimes(1);
  });
});
