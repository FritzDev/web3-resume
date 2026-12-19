// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Options = {
  sitekey: string;
  callback: (token: string) => void;
  "error-callback": () => void;
  "expired-callback": () => void;
  "timeout-callback": () => void;
  "before-interactive-callback": () => void;
  "after-interactive-callback": () => void;
};

function install() {
  const rendered: Options[] = [];
  const api = {
    render: vi.fn((_container: HTMLElement, options: Options) => {
      rendered.push(options);
      return "widget-1";
    }),
    execute: vi.fn(),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  return { api, rendered };
}

/** Lets the module's script element "load", with or without the global it should define. */
function answerScript(outcome: "load" | "error", api?: ReturnType<typeof install>["api"]) {
  const script = document.head.querySelector("script");
  if (script === null) throw new Error("no script added");
  if (api !== undefined) window.turnstile = api;
  script.dispatchEvent(new Event(outcome));
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function freshModule() {
  vi.resetModules();
  return import("./turnstile-widget");
}

beforeEach(() => {
  document.head.innerHTML = "";
  window.turnstile = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createTurnstileWidget", () => {
  it("loads Cloudflare's script once and renders an invisible, on-demand widget", async () => {
    const { createTurnstileWidget } = await freshModule();
    const { api, rendered } = install();
    const container = document.createElement("div");

    const first = createTurnstileWidget(container, "site-key");
    createTurnstileWidget(container, "site-key");
    expect(document.head.querySelectorAll("script")).toHaveLength(1);
    expect(document.head.querySelector("script")?.src).toContain(
      "https://challenges.cloudflare.com/turnstile/v0/api.js",
    );

    answerScript("load", api);
    const token = first.token();
    await flush();

    expect(api.render).toHaveBeenCalledWith(
      container,
      expect.objectContaining({
        sitekey: "site-key",
        execution: "execute",
        appearance: "interaction-only",
      }),
    );
    expect(api.reset).toHaveBeenCalledWith("widget-1");
    expect(api.execute).toHaveBeenCalledWith("widget-1");

    rendered[0]?.callback("fresh-token");
    await expect(token).resolves.toBe("fresh-token");
  });

  it.each(["error-callback", "expired-callback", "timeout-callback"] as const)(
    "rejects when Cloudflare reports %s",
    async (callback) => {
      const { createTurnstileWidget } = await freshModule();
      const { api, rendered } = install();
      const widget = createTurnstileWidget(document.createElement("div"), "k");
      answerScript("load", api);

      const token = widget.token();
      await flush();
      rendered[0]?.[callback]();

      await expect(token).rejects.toThrow();
    },
  );

  it("replaces an attempt in flight with the next one", async () => {
    const { createTurnstileWidget } = await freshModule();
    const { api, rendered } = install();
    const widget = createTurnstileWidget(document.createElement("div"), "k");
    answerScript("load", api);

    const firstFailure = expect(widget.token()).rejects.toThrow("superseded");
    await flush();
    const second = widget.token();
    await flush();
    rendered[0]?.callback("second-token");

    await firstFailure;
    await expect(second).resolves.toBe("second-token");
  });

  it("rejects when the script fails to load, and tries again on the next widget", async () => {
    const { createTurnstileWidget } = await freshModule();
    const widget = createTurnstileWidget(document.createElement("div"), "k");
    const token = widget.token();
    answerScript("error");
    await expect(token).rejects.toThrow("script failed");

    document.head.innerHTML = "";
    createTurnstileWidget(document.createElement("div"), "k");
    expect(document.head.querySelectorAll("script")).toHaveLength(1);
  });

  it("marks the slot interactive only while Cloudflare asks the visitor to act", async () => {
    const { createTurnstileWidget } = await freshModule();
    const { api, rendered } = install();
    const container = document.createElement("div");
    const widget = createTurnstileWidget(container, "k");
    answerScript("load", api);
    void widget.token().catch(() => undefined);
    await flush();

    expect(container.hasAttribute("data-interactive")).toBe(false);
    rendered[0]?.["before-interactive-callback"]();
    expect(container.hasAttribute("data-interactive")).toBe(true);
    rendered[0]?.["after-interactive-callback"]();
    expect(container.hasAttribute("data-interactive")).toBe(false);
  });

  it("rejects when the script loads without defining turnstile", async () => {
    const { createTurnstileWidget } = await freshModule();
    const widget = createTurnstileWidget(document.createElement("div"), "k");
    const token = widget.token();
    answerScript("load");

    await expect(token).rejects.toThrow();
  });

  it("removes the widget and rejects a pending attempt when disposed", async () => {
    const { createTurnstileWidget } = await freshModule();
    const { api } = install();
    const widget = createTurnstileWidget(document.createElement("div"), "k");
    answerScript("load", api);
    const token = widget.token();
    await flush();

    widget.dispose();

    await expect(token).rejects.toThrow("disposed");
    expect(api.remove).toHaveBeenCalledWith("widget-1");
    await expect(widget.token()).rejects.toThrow("disposed");
  });

  it("never renders a widget disposed before the script loaded", async () => {
    const { createTurnstileWidget } = await freshModule();
    const { api } = install();
    const widget = createTurnstileWidget(document.createElement("div"), "k");
    widget.dispose();
    answerScript("load", api);
    await flush();

    expect(api.render).not.toHaveBeenCalled();
    expect(api.remove).not.toHaveBeenCalled();
  });
});
