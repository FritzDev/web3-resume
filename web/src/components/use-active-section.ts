"use client";

import { useEffect, useState } from "react";
import { activeSectionId, type SectionPosition } from "@/lib/sections";

/**
 * The id of the section under the reading line (a third of the viewport down),
 * or `null` while the visitor is still above the first section.
 */
export function useActiveSection(ids: readonly string[]): string | null {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    let frame: number | null = null;

    const measure = () => {
      frame = null;
      const line = window.innerHeight * 0.35;
      const positions: SectionPosition[] = [];

      for (const id of ids) {
        const element = document.getElementById(id);
        if (element) {
          positions.push({ id, top: element.getBoundingClientRect().top });
        }
      }

      // One pixel of slack: fractional scroll positions at the bottom.
      const atBottom =
        window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;

      setActive(activeSectionId(positions, line, atBottom));
    };

    const schedule = () => {
      if (frame === null) {
        frame = window.requestAnimationFrame(measure);
      }
    };

    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);

    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [ids]);

  return active;
}
