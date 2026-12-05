export type SectionPosition = {
  id: string;
  /** The section's top edge, in viewport coordinates. */
  top: number;
};

/** A section's vertical extent in viewport coordinates. */
export type SectionRect = {
  top: number;
  bottom: number;
};

export type ActiveSectionOptions = {
  /** The visitor reached the end of a page taller than the viewport. */
  atBottom?: boolean;
  /** The anchor the visitor followed, while that section is still on screen. */
  anchor?: string | null;
};

/** Section ids are stable and come from the kit's `nav[].href` (`#experience`). */
export function sectionIdFromHref(href: string): string {
  return href.startsWith("#") ? href.slice(1) : href;
}

/** Whether a section still overlaps the viewport. */
export function isInViewport(rect: SectionRect, viewportHeight: number): boolean {
  return rect.bottom > 0 && rect.top < viewportHeight;
}

/**
 * Whether the document is scrolled to its end. A page that fits the viewport is
 * never "at the bottom": there is nothing to scroll and no section is cut off.
 */
export function isAtPageBottom(
  scrollY: number,
  viewportHeight: number,
  scrollHeight: number,
): boolean {
  return scrollHeight > viewportHeight && scrollY + viewportHeight >= scrollHeight - 1;
}

/**
 * The section that owns the reading line: the last one whose top is above it.
 * Sections are passed in page order, so the loop needs no sorting.
 *
 * The page bottom is the exception: the last sections never reach the line, so
 * the last one takes the highlight. When two of them share the final screen,
 * geometry cannot tell which link the visitor followed, so an `anchor` that is
 * still on screen wins over the last section.
 */
export function activeSectionId(
  positions: readonly SectionPosition[],
  line: number,
  options: ActiveSectionOptions = {},
): string | null {
  const { anchor = null, atBottom = false } = options;

  if (atBottom) {
    const followed = positions.find((section) => section.id === anchor);
    return followed?.id ?? positions.at(-1)?.id ?? null;
  }

  let active: string | null = null;

  for (const section of positions) {
    if (section.top <= line) {
      active = section.id;
    }
  }

  return active;
}
