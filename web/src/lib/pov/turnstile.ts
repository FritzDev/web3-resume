/**
 * Server-side Cloudflare Turnstile check. The token the browser widget hands
 * over proves nothing until Cloudflare's `siteverify` endpoint confirms it, and
 * confirms it once: a token cannot be replayed.
 */
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const SITEVERIFY_TIMEOUT_MS = 5000;

/** `true` when Cloudflare accepts the token, `false` when it refuses it. */
export type TurnstileVerifier = (token: string, remoteIp: string | null) => Promise<boolean>;

/** The widget cannot be checked (Cloudflare unreachable or misbehaving): not the visitor's fault. */
export class TurnstileUnavailableError extends Error {
  constructor() {
    super("Turnstile siteverify is unavailable");
    this.name = "TurnstileUnavailableError";
  }
}

export function createTurnstileVerifier(
  secret: string,
  fetchImpl: typeof fetch = fetch,
): TurnstileVerifier {
  return async (token, remoteIp) => {
    const body = new URLSearchParams({ secret, response: token });
    if (remoteIp !== null) {
      body.set("remoteip", remoteIp);
    }

    let response: Response;
    try {
      response = await fetchImpl(SITEVERIFY_URL, {
        method: "POST",
        body,
        signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
      });
    } catch {
      throw new TurnstileUnavailableError();
    }
    if (!response.ok) {
      throw new TurnstileUnavailableError();
    }

    let result: unknown;
    try {
      result = await response.json();
    } catch {
      throw new TurnstileUnavailableError();
    }
    return (
      typeof result === "object" &&
      result !== null &&
      "success" in result &&
      (result as { success: unknown }).success === true
    );
  };
}
