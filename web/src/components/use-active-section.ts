import { useEffect, useState } from "react";
import {
  activeSectionId,
  isAtPageBottom,
  isInViewport,
  type SectionPosition,
  sectionIdFromHref,
} from "@/lib/sections";

/**
 * The id of the section under the reading line (a third of the viewport down),
 * or `null` while the visitor is still above the first section. A followed
 * anchor wins while its section is on screen, and the page bottom hands the
 * highlight to the last section.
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

      const followed = sectionIdFromHref(window.location.hash);
      const anchorElement = ids.includes(followed) ? document.getElementById(followed) : null;
      const anchor =
        anchorElement && isInViewport(anchorElement.getBoundingClientRect(), window.innerHeight)
          ? followed
          : null;

      const atBottom = isAtPageBottom(
        window.scrollY,
        window.innerHeight,
        document.documentElement.scrollHeight,
      );

      setActive(activeSectionId(positions, line, { anchor, atBottom }));
    };

    const schedule = () => {
      if (frame === null) {
        frame = window.requestAnimationFrame(measure);
      }
    };

    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("hashchange", schedule);

    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("hashchange", schedule);
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [ids]);

  return active;
}
