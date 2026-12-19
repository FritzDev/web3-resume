/**
 * The browser side of Cloudflare Turnstile: loads the script once and renders
 * one widget that is executed on demand. `interaction-only` keeps it invisible
 * unless Cloudflare wants the visitor to do something.
 */

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      execution: "execute";
      appearance: "interaction-only";
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
      "before-interactive-callback": () => void;
      "after-interactive-callback": () => void;
    },
  ) => string;
  execute: (widgetId: string) => void;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadScript(): Promise<TurnstileApi> {
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const fail = () => {
      // A later attempt may load it again.
      scriptPromise = null;
      reject(new Error("turnstile script failed"));
    };
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.addEventListener("load", () => {
      if (window.turnstile === undefined) {
        fail();
        return;
      }
      resolve(window.turnstile);
    });
    script.addEventListener("error", fail);
    document.head.append(script);
  });
  return scriptPromise;
}

/** A widget bound to one container. */
export type TurnstileWidget = {
  /** Resolves with a fresh single-use token. Rejects on a failed or timed-out check. */
  token: () => Promise<string>;
  dispose: () => void;
};

export function createTurnstileWidget(container: HTMLElement, siteKey: string): TurnstileWidget {
  let pending: { resolve: (token: string) => void; reject: (error: Error) => void } | null = null;
  let widgetId: string | null = null;
  let disposed = false;

  const settle = (outcome: { token: string } | { error: Error }) => {
    const current = pending;
    pending = null;
    if ("token" in outcome) current?.resolve(outcome.token);
    else current?.reject(outcome.error);
  };

  const ready = loadScript().then((api) => {
    if (disposed) return api;
    widgetId = api.render(container, {
      sitekey: siteKey,
      execution: "execute",
      appearance: "interaction-only",
      callback: (token) => settle({ token }),
      "error-callback": () => settle({ error: new Error("turnstile error") }),
      "expired-callback": () => settle({ error: new Error("turnstile expired") }),
      "timeout-callback": () => settle({ error: new Error("turnstile timeout") }),
      // The slot only takes room while Cloudflare asks the visitor to do something.
      "before-interactive-callback": () => container.setAttribute("data-interactive", ""),
      "after-interactive-callback": () => container.removeAttribute("data-interactive"),
    });
    return api;
  });

  // A script that never loads is reported by `token()`; do not also leave it unhandled.
  ready.catch(() => undefined);

  return {
    async token() {
      const api = await ready;
      if (disposed || widgetId === null) {
        throw new Error("turnstile disposed");
      }
      // One attempt at a time; a second call replaces the first.
      settle({ error: new Error("turnstile superseded") });
      return new Promise<string>((resolve, reject) => {
        pending = { resolve, reject };
        api.reset(widgetId as string);
        api.execute(widgetId as string);
      });
    },
    dispose() {
      disposed = true;
      settle({ error: new Error("turnstile disposed") });
      if (widgetId !== null) {
        window.turnstile?.remove(widgetId);
      }
    },
  };
}
