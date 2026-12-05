import type { CSSProperties } from "react";

/**
 * The heading shared by the resume sections. It renders both personalities at
 * once: the editorial number and title, and the terminal command the heading
 * types when it enters the viewport. CSS picks one from `data-mode`.
 */
export type SectionHeadingCopy = {
  /** id of the `<h2>`, referenced by the section's `aria-labelledby`. */
  id: string;
  /** Two-digit section number, shown in the editorial layout only. */
  number: string;
  /** Editorial heading, from the message files. */
  title: string;
  /** Terminal command, e.g. `cd ~/expertise`. */
  command: string;
};

export function SectionHeading({ id, number, title, command }: SectionHeadingCopy) {
  const typed = {
    "--n": command.length,
    animationTimingFunction: `steps(${command.length}, end)`,
  } as CSSProperties;

  return (
    <div className="sec-h">
      <span className="sec-n d-only" aria-hidden="true">
        {number}
      </span>
      <h2 id={id}>
        <span className="d-only">{title}</span>
        <span className="t-only">
          <span className="ps" aria-hidden="true">
            $
          </span>{" "}
          <span className="tcmd" style={typed}>
            {command}
          </span>
          <span className="caret caret-sm" aria-hidden="true" />
        </span>
      </h2>
    </div>
  );
}
