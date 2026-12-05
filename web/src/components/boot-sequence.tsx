"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** A new boot line appears every 200 ms (SPEC §3). */
export const BOOT_STEP_MS = 200;

/** The overlay leaves after 1.15 s, whether the last line has shown or not. */
export const BOOT_DURATION_MS = 1150;

type BootSequenceProps = {
  /** Overlay heading, already translated. */
  title: string;
  /** One entry per line; five in the kit. */
  lines: readonly string[];
  /** Value printed at the end of each line, already translated. */
  values: readonly string[];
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
 * The caller owns the timings' consequences (mode, hero entry) and never mounts
 * this under `prefers-reduced-motion: reduce`.
 */
export function BootSequence({
  title,
  lines,
  values,
  skipLabel,
  onDone,
  onSkip,
}: BootSequenceProps) {
  const [step, setStep] = useState(1);
  const skipped = useRef(false);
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

  const handleSkip = () => {
    skipped.current = true;
    onSkip();
  };

  const progress = total === 0 ? 0 : (Math.min(step, total) / total) * 100;

  return createPortal(
    // `data-mode` gives the overlay the terminal tokens even in the frame where
    // ModeProvider has not written them on <html> yet.
    <div className="boot" data-mode="terminal" role="status" aria-live="polite">
      <div className="boot-box">
        <p className="boot-title">{title}</p>
        {lines.slice(0, step).map((line, index) => (
          <p className="boot-line" key={line}>
            <span className="ps" aria-hidden="true">
              &gt;
            </span>
            <span className="k">{line}</span>
            <span className="dots" aria-hidden="true" />
            <span className="v">{values[index] ?? ""}</span>
          </p>
        ))}
        <div className="boot-bar" aria-hidden="true">
          <i style={{ width: `${progress}%` }} />
        </div>
        <div className="boot-foot">
          <span>
            {Math.min(step, total)}/{total}
          </span>
          <button type="button" className="boot-skip" onClick={handleSkip}>
            {skipLabel} <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
