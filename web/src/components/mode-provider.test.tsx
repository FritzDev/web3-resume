// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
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
      <button type="button" onClick={toggleMode}>
        toggle
      </button>
    </div>
  );
}

function renderProvider() {
  return render(
    <ModeProvider>
      <ModeReadout />
    </ModeProvider>,
  );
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

    expect(document.documentElement.dataset.mode).toBe("default");
    expect(screen.getByTestId("mode").textContent).toBe("default");
  });

  it("applies setMode and toggleMode to <html>", () => {
    renderProvider();

    act(() => screen.getByRole("button", { name: "terminal" }).click());
    expect(document.documentElement.dataset.mode).toBe("terminal");
    expect(screen.getByTestId("mode").textContent).toBe("terminal");

    act(() => screen.getByRole("button", { name: "toggle" }).click());
    expect(document.documentElement.dataset.mode).toBe("default");
    expect(screen.getByTestId("mode").textContent).toBe("default");
  });

  it("keeps a personality already on <html> instead of resetting it on mount", () => {
    // What a pre-hydration script or a reload while connected leaves behind.
    document.documentElement.dataset.mode = "terminal";

    renderProvider();

    expect(document.documentElement.dataset.mode).toBe("terminal");
    expect(screen.getByTestId("mode").textContent).toBe("terminal");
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
    expect(document.documentElement.dataset.mode).toBe("terminal");
    expect(screen.getByTestId("mode").textContent).toBe("terminal");
  });

  it("honours initialMode when <html> has no valid personality yet", () => {
    document.documentElement.dataset.mode = "connected";

    render(
      <ModeProvider initialMode="terminal">
        <ModeReadout />
      </ModeProvider>,
    );

    expect(document.documentElement.dataset.mode).toBe("terminal");
  });

  it("throws when useMode is used outside a provider", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => render(<ModeReadout />)).toThrow(/useMode must be used inside a ModeProvider/);

    quiet.mockRestore();
  });
});
