"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isMode, type Mode, nextMode } from "@/lib/mode";

type ModeContextValue = {
  mode: Mode;
  setMode: (mode: Mode) => void;
  toggleMode: () => void;
};

const ModeContext = createContext<ModeContextValue | null>(null);

type ModeProviderProps = {
  children: ReactNode;
  /** Server-rendered personality. Wallet code will pass the connected mode here. */
  initialMode?: Mode;
};

/**
 * Owns the `data-mode` attribute on <html>. Everything else reads the personality from CSS.
 * No wallet logic lives here: later issues call `setMode` when a wallet connects or disconnects.
 */
export function ModeProvider({ children, initialMode = "default" }: ModeProviderProps) {
  const [mode, setModeState] = useState<Mode>(initialMode);
  const hydrated = useRef(false);

  useEffect(() => {
    const root = document.documentElement;

    if (!hydrated.current) {
      hydrated.current = true;
      const current = root.dataset.mode;

      // A personality already on <html> (cookie, pre-hydration script, reload while connected)
      // wins over the server default: adopt it instead of overwriting it.
      if (isMode(current)) {
        if (current !== mode) {
          setModeState(current);
        }
        return;
      }
    }

    root.dataset.mode = mode;
  }, [mode]);

  const setMode = useCallback((next: Mode) => {
    setModeState(next);
  }, []);

  const toggleMode = useCallback(() => {
    setModeState((current) => nextMode(current));
  }, []);

  const value = useMemo<ModeContextValue>(
    () => ({ mode, setMode, toggleMode }),
    [mode, setMode, toggleMode],
  );

  return <ModeContext.Provider value={value}>{children}</ModeContext.Provider>;
}

export function useMode(): ModeContextValue {
  const context = useContext(ModeContext);

  if (context === null) {
    throw new Error("useMode must be used inside a ModeProvider");
  }

  return context;
}
