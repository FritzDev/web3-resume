"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** A new boot line appears every 200 ms (SPEC §3). */
export const BOOT_STEP_MS = 200;

/** The overlay leaves after 1.15 s, whether the last line has shown or not. */
export const BOOT_DURATION_MS = 1150;

/** One boot line: its already-translated label and value cell travel together. */
export type BootLine = {
  text: string;
  value: string;
};

type BootSequenceProps = {
  /** Overlay heading, already translated; also names the live region. */
  title: string;
  /** One entry per line; five in the kit. */
  lines: readonly BootLine[];
  skipLabel: string;
  /** Runs after the full 1.15 s. */
  onDone: () => void;
  /** Runs when the visitor skips; no line is left waiting. */
  onSkip: () => void;
};

/**
 * The short boot sequence shown on a new wallet connection: a polite live
 * region, a line every 200 ms, a progress bar and a Skip button. It is portaled
 * to <body> so the fixed overlay is not confined by the page's size container.
 *
 * While it is up it owns the screen: focus moves to Skip on mount (the overlay
 * covers the page, so a keyboard visitor must not tab through what it hides)
 * and returns to the element that had it when the overlay leaves. The rest of
 * the page is `inert` for the same reason.
 *
 * The caller owns the timings' consequences (mode, hero entry) and never mounts
 * this under `prefers-reduced-motion: reduce`.
 */
export function BootSequence({ title, lines, skipLabel, onDone, onSkip }: BootSequenceProps) {
  const [step, setStep] = useState(1);
  const skipped = useRef(false);
  const overlay = useRef<HTMLDivElement>(null);
  const skipButton = useRef<HTMLButtonElement>(null);
  const total = lines.length;

  useEffect(() => {
    const timers = Array.from({ length: Math.max(total - 1, 0) }, (_, index) =>
      window.setTimeout(() => setStep(index + 2), BOOT_STEP_MS * (index + 1)),
    );
    timers.push(
      window.setTimeout(() => {
        if (!skipped.current) {
          onDone();
        }
      }, BOOT_DURATION_MS),
    );

    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, [total, onDone]);

  // Focus starts inside the overlay and the content underneath stops answering.
  // Both are undone on unmount, before focus returns to where it came from.
  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overlayNode = overlay.current;
    const siblings = Array.from(document.body.children).filter((child) => child !== overlayNode);
    const wasInert = siblings.map((sibling) => sibling.hasAttribute("inert"));

    for (const sibling of siblings) {
      sibling.setAttribute("inert", "");
    }

    skipButton.current?.focus();

    return () => {
      siblings.forEach((sibling, index) => {
        if (wasInert[index] !== true) {
          sibling.removeAttribute("inert");
        }
      });

      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, []);

  const handleSkip = () => {
    skipped.current = true;
    onSkip();
  };

  const progress = total === 0 ? 0 : (Math.min(step, total) / total) * 100;

  return createPortal(
    // `data-mode` gives the overlay the terminal tokens even in the frame where
    // ModeProvider has not written them on <html> yet. `aria-label` names the
    // live region: a role=status inserted already filled is announced by fewer
    // screen readers than one whose accessible name is present on mount.
    <div
      className="boot"
      data-mode="terminal"
      role="status"
      aria-live="polite"
      aria-label={title}
      ref={overlay}
    >
      <div className="boot-box">
        <p className="boot-title">{title}</p>
        {lines.slice(0, step).map((line) => (
          <p className="boot-line" key={line.text}>
            <span className="ps" aria-hidden="true">
              &gt;
            </span>
            <span className="k">{line.text}</span>
            <span className="dots" aria-hidden="true" />
            <span className="v">{line.value}</span>
          </p>
        ))}
        <div className="boot-bar" aria-hidden="true">
          <i style={{ width: `${progress}%` }} />
        </div>
        <div className="boot-foot">
          <span>
            {Math.min(step, total)}/{total}
          </span>
          <button type="button" className="boot-skip" onClick={handleSkip} ref={skipButton}>
            {skipLabel} <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
