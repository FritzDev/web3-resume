// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { connectionCookieStorage } from "./storage";

function stateWith(current: string | null): string {
  return JSON.stringify({
    state: { connections: { __type: "Map", value: [] }, chainId: 88888, current },
    version: 3,
  });
}

beforeEach(() => {
  connectionCookieStorage.removeItem("wagmi.store");
});

describe("connectionCookieStorage", () => {
  it("writes nothing while no wallet is connected", () => {
    connectionCookieStorage.setItem("wagmi.store", stateWith(null));

    expect(document.cookie).not.toContain("wagmi.store");
  });

  it("keeps a live connection and clears it on disconnect", () => {
    connectionCookieStorage.setItem("wagmi.store", stateWith("injected"));
    expect(connectionCookieStorage.getItem("wagmi.store")).toContain('"current":"injected"');

    connectionCookieStorage.setItem("wagmi.store", stateWith(null));
    expect(document.cookie).not.toContain("wagmi.store");
  });

  it("ignores malformed storage values", () => {
    connectionCookieStorage.setItem("wagmi.store", "{not json");
    expect(document.cookie).not.toContain("wagmi.store");
  });

  it("keeps the connector markers, so a disconnect sticks across reloads", () => {
    connectionCookieStorage.setItem("wagmi.store", stateWith("injected"));
    connectionCookieStorage.setItem("wagmi.recentConnectorId", "injected");
    expect(connectionCookieStorage.getItem("wagmi.recentConnectorId")).toBe("injected");

    // Disconnecting adds the connector's `disconnected` marker and clears the store.
    connectionCookieStorage.setItem("wagmi.injected.disconnected", "true");
    connectionCookieStorage.setItem("wagmi.store", stateWith(null));

    expect(connectionCookieStorage.getItem("wagmi.injected.disconnected")).toBe("true");
    expect(document.cookie).not.toContain("wagmi.store");
  });
});
