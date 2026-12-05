"use client";

import { useMode } from "@/components/mode-provider";

/**
 * Development-only switch used to check both personalities. `layout.tsx` only renders it when
 * NODE_ENV is not production, so it never reaches a deployed build.
 */
export function DevModeToggle() {
  const { mode, setMode } = useMode();

  return (
    <div className="dev-toggle" data-testid="dev-mode-toggle">
      <p className="dev-toggle-label">Personality</p>
      <div className="dev-toggle-buttons">
        <button type="button" aria-pressed={mode === "default"} onClick={() => setMode("default")}>
          default
        </button>
        <button
          type="button"
          aria-pressed={mode === "terminal"}
          onClick={() => setMode("terminal")}
        >
          terminal
        </button>
      </div>
      <p className="dev-toggle-specimen" aria-hidden="true">
        <span className="display">François — Éàçèùœ</span>
        <span className="body">François — Éàçèùœ</span>
        <span className="mono">François — Éàçèùœ</span>
      </p>
    </div>
  );
}
