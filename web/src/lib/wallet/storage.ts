import { cookieStorage } from "@wagmi/core";

/**
 * wagmi's cookie storage writes a cookie as soon as the config exists, even
 * while nobody is connected. The site promises no cookies for a visitor who
 * does not connect a wallet, so only persist a state that has a live connection.
 * The same cookie still carries a connection across reloads (and the server reads
 * it for the terminal personality).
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
