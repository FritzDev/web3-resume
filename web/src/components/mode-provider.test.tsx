// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { type ReactNode, StrictMode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModeProvider, useMode } from "./mode-provider";

function ModeReadout() {
  const { mode, setMode, toggleMode } = useMode();

  return (
    <div>
      <p data-testid="mode">{mode}</p>
      <button type="button" onClick={() => setMode("terminal")}>
        terminal
      </button>
      <button type="button" onClick={() => setMode("default")}>
        default
      </button>
      <button type="button" onClick={toggleMode}>
        toggle
      </button>
    </div>
  );
}

function renderProvider(strict = false) {
  return render(
    strict ? (
      <StrictMode>
        <ModeProvider>
          <ModeReadout />
        </ModeProvider>
      </StrictMode>
    ) : (
      <ModeProvider>
        <ModeReadout />
      </ModeProvider>
    ),
  );
}

/** Hands the context value to the test, from a child effect (which runs before its parents'). */
function Capture({ onReady }: { onReady: (value: ReturnType<typeof useMode>) => void }) {
  const api = useMode();

  useEffect(() => {
    onReady(api);
  }, [onReady, api]);

  return null;
}

/** Stands in for a wallet that settles on the server personality right after mounting. */
function WalletAbove({ onMount, children }: { onMount: () => void; children: ReactNode }) {
  useEffect(() => {
    onMount();
  }, [onMount]);

  return children;
}

function htmlMode() {
  return document.documentElement.dataset.mode;
}

function modeText() {
  return screen.getByTestId("mode").textContent;
}

function click(name: string) {
  act(() => screen.getByRole("button", { name }).click());
}

beforeEach(() => {
  delete document.documentElement.dataset.mode;
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.mode;
});

describe("ModeProvider", () => {
  it("writes the initial personality to <html>", () => {
    renderProvider();

    expect(htmlMode()).toBe("default");
    expect(modeText()).toBe("default");
  });

  it("applies setMode and toggleMode to <html>", () => {
    renderProvider();

    click("terminal");
    expect(htmlMode()).toBe("terminal");
    expect(modeText()).toBe("terminal");

    click("toggle");
    expect(htmlMode()).toBe("default");
    expect(modeText()).toBe("default");
  });

  it("keeps a personality already on <html> instead of resetting it on mount", () => {
    // What a pre-hydration script or a reload while connected leaves behind.
    document.documentElement.dataset.mode = "terminal";

    renderProvider();

    expect(htmlMode()).toBe("terminal");
    expect(modeText()).toBe("terminal");
  });

  it("honours initialMode when <html> has no valid personality yet", () => {
    document.documentElement.dataset.mode = "connected";

    render(
      <ModeProvider initialMode="terminal">
        <ModeReadout />
      </ModeProvider>,
    );

    expect(htmlMode()).toBe("terminal");
  });

  it("throws when useMode is used outside a provider", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => render(<ModeReadout />)).toThrow(/useMode must be used inside a ModeProvider/);

    quiet.mockRestore();
  });
});

describe("ModeProvider after adopting the personality already on <html>", () => {
  for (const strict of [false, true]) {
    const label = strict ? "with StrictMode" : "without StrictMode";

    it(`follows setMode and toggleMode ${label}`, () => {
      document.documentElement.dataset.mode = "terminal";
      renderProvider(strict);

      expect(htmlMode()).toBe("terminal");
      expect(modeText()).toBe("terminal");

      click("default");
      expect(htmlMode()).toBe("default");
      expect(modeText()).toBe("default");

      click("toggle");
      expect(htmlMode()).toBe("terminal");
      expect(modeText()).toBe("terminal");

      click("default");
      expect(htmlMode()).toBe("default");
      expect(modeText()).toBe("default");
    });
  }

  it("still writes <html> when another update replaces the adoption before it lands", () => {
    document.documentElement.dataset.mode = "terminal";

    let api: ReturnType<typeof useMode> | null = null;

    render(
      // A parent effect runs after the provider's mount effect: the adoption and this update
      // land in the same flush, and the last one wins.
      <WalletAbove onMount={() => api?.setMode("default")}>
        <ModeProvider>
          <Capture onReady={(value) => (api = value)} />
          <ModeReadout />
        </ModeProvider>
      </WalletAbove>,
    );

    // The wallet's choice wins, and <html> must follow it: an adoption gate that only opens on
    // the adopted value would leave the attribute stale for good.
    expect(htmlMode()).toBe("default");
    expect(modeText()).toBe("default");

    click("terminal");
    expect(htmlMode()).toBe("terminal");
    expect(modeText()).toBe("terminal");
  });

  it("never flips the adopted personality back to default under StrictMode", () => {
    document.documentElement.dataset.mode = "terminal";

    // Record every write, not the settled value: two writes in one microtask would otherwise
    // coalesce into a single MutationObserver record that hides the flash.
    const root = document.documentElement;
    const dataset = root.dataset;
    const written: string[] = [];

    Object.defineProperty(root, "dataset", {
      configurable: true,
      get: () =>
        new Proxy(dataset, {
          set(target, property, value) {
            if (property === "mode") {
              written.push(String(value));
            }

            return Reflect.set(target, property, value);
          },
        }),
    });

    try {
      render(
        <StrictMode>
          <ModeProvider>
            <ModeReadout />
          </ModeProvider>
        </StrictMode>,
      );
    } finally {
      delete (root as unknown as Record<string, unknown>).dataset;
    }

    // StrictMode runs the mount effect twice: the stale default must not reach <html>.
    expect(written).not.toContain("default");
    expect(htmlMode()).toBe("terminal");
    expect(modeText()).toBe("terminal");
  });
});
