"use client";

import { type ReactNode, useEffect, useRef } from "react";

/**
 * The horizontal scroller around the contribution calendar. A phone shows only the last
 * few weeks, so it starts at the newest week, and it is focusable so keyboard users can
 * scroll it (a plain `overflow-x` box is not reachable with Tab).
 */
export function CalendarScroller({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // The calendar is a fixed-width grid; measure once fonts and layout have settled.
    const frame = requestAnimationFrame(() => {
      element.scrollLeft = element.scrollWidth;
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region needs to be focusable so keyboard users can reach the weeks the phone hides.
    <section ref={ref} className="cal-scroll" aria-label={label} tabIndex={0}>
      {children}
    </section>
  );
}
