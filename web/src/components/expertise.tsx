import type { ExpertiseGroup } from "@/content/schema";
import { SectionHeading, type SectionHeadingCopy } from "./section-heading";

export type ExpertiseCopy = {
  heading: SectionHeadingCopy;
  groups: ExpertiseGroup[];
};

/**
 * Technical expertise: one card per group, its skills as wrapping tags. The
 * same markup serves both personalities; the terminal styles the tags as
 * outlined chips and prints the cards in when they enter the viewport.
 */
export function Expertise({ heading, groups }: ExpertiseCopy) {
  return (
    <section id="expertise" className="sec" aria-labelledby={heading.id}>
      <div className="wrap">
        <SectionHeading {...heading} />
        <div className="skills">
          {groups.map((group) => (
            <div className="skill" key={group.name}>
              <h3>{group.name}</h3>
              <ul className="tags">
                {group.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
