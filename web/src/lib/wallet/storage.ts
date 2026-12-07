import { cookieStorage } from "@wagmi/core";

/** wagmi's persisted store: the one key whose value this module inspects. */
const STATE_KEY = "wagmi.store";

/**
 * wagmi's cookie storage writes a cookie as soon as the config exists, even
 * while nobody is connected. A plain visit must stay cookie-free (the e2e test
 * asserts it), so only persist a state that has a live connection. The same
 * cookie still carries a connection across reloads (and the server reads it for
 * the terminal personality).
 *
 * Only the store is filtered: wagmi also keeps `recentConnectorId` and the
 * per-connector `disconnected` marker, which are plain strings, so a visitor
 * who disconnects keeps those two preferences. Dropping the marker would let
 * the next load reconnect a wallet the visitor disconnected.
 */
function hasConnection(value: string): boolean {
  try {
    const state = (JSON.parse(value) as { state?: { current?: unknown } }).state;
    return typeof state?.current === "string" && state.current !== "";
  } catch {
    return false;
  }
}

export const connectionCookieStorage = {
  getItem(key: string): string | null {
    return cookieStorage.getItem(key);
  },
  setItem(key: string, value: string): void {
    if (key !== STATE_KEY) {
      cookieStorage.setItem(key, value);
      return;
    }

    if (hasConnection(value)) {
      cookieStorage.setItem(key, value);
    } else {
      cookieStorage.removeItem(key);
    }
  },
  removeItem(key: string): void {
    cookieStorage.removeItem(key);
  },
};
