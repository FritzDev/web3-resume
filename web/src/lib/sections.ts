export type SectionPosition = {
  id: string;
  /** The section's top edge, in viewport coordinates. */
  top: number;
};

/** Section ids are stable and come from the kit's `nav[].href` (`#experience`). */
export function sectionIdFromHref(href: string): string {
  return href.startsWith("#") ? href.slice(1) : href;
}

/**
 * The section that owns the reading line: the last one whose top is above it.
 * Sections are passed in page order, so the loop needs no sorting. At the page
 * bottom the last sections never reach the line, so `atBottom` hands them the
 * highlight instead of leaving a stale section marked.
 */
export function activeSectionId(
  positions: readonly SectionPosition[],
  line: number,
  atBottom = false,
): string | null {
  if (atBottom) {
    return positions.at(-1)?.id ?? null;
  }

  let active: string | null = null;

  for (const section of positions) {
    if (section.top <= line) {
      active = section.id;
    }
  }

  return active;
}
