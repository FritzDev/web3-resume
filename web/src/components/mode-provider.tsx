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

type ModeState = {
  mode: Mode;
  /**
   * Number of state updates applied since mount. It tells an adopted personality that has not
   * reached the state yet (revision 0) from one that another update replaced before it did.
   */
  revision: number;
};

/**
 * Owns the `data-mode` attribute on <html>. Everything else reads the personality from CSS.
 * No wallet logic lives here: later issues call `setMode` when a wallet connects or disconnects.
 */
export function ModeProvider({ children, initialMode = "default" }: ModeProviderProps) {
  const [state, setState] = useState<ModeState>({ mode: initialMode, revision: 0 });
  const mounted = useRef(false);
  /** Personality taken from <html> on mount, until the state has caught up with it. */
  const adopted = useRef<Mode | null>(null);

  const commit = useCallback((next: Mode) => {
    setState((current) => ({ mode: next, revision: current.revision + 1 }));
  }, []);

  // A personality already on <html> (cookie, pre-hydration script, reload while connected)
  // wins over the server default: adopt it instead of overwriting it.
  useEffect(() => {
    if (mounted.current) {
      return;
    }

    mounted.current = true;
    const existing = document.documentElement.dataset.mode;

    if (isMode(existing) && existing !== initialMode) {
      adopted.current = existing;
      commit(existing);
    }
  }, [initialMode, commit]);

  // Keep <html> in sync with the state.
  useEffect(() => {
    if (adopted.current !== null) {
      // StrictMode replays this effect before the adoption commits. Writing the server
      // default now would flash it over the personality already on <html>.
      if (state.revision === 0) {
        return;
      }

      // Any committed update releases the gate, including one that replaced the adoption
      // before it landed: an unreleased gate would leave <html> stale for good.
      adopted.current = null;
    }

    document.documentElement.dataset.mode = state.mode;
  }, [state]);

  const setMode = useCallback(
    (next: Mode) => {
      commit(next);
    },
    [commit],
  );

  const toggleMode = useCallback(() => {
    setState((current) => ({ mode: nextMode(current.mode), revision: current.revision + 1 }));
  }, []);

  const value = useMemo<ModeContextValue>(
    () => ({ mode: state.mode, setMode, toggleMode }),
    [state.mode, setMode, toggleMode],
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
