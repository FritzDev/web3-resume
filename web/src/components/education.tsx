import type { Pair } from "@/content/schema";
import { SectionHeading, type SectionHeadingCopy } from "./section-heading";

export type EducationCopy = {
  heading: SectionHeadingCopy;
  labels: {
    education: string;
    languages: string;
    interests: string;
  };
  education: Pair[];
  languages: Pair[];
  interests: Pair[];
};

function PlainList({ items }: { items: Pair[] }) {
  return (
    <ul className="plain">
      {items.map((item) => (
        <li key={`${item.a}-${item.b}`}>
          <b>{item.a}</b>
          <span>{item.b}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Education, languages and interests, as the three columns of the design.
 * The labels come from the message files; the pairs come from the kit's
 * structured content.
 */
export function Education({ heading, labels, education, languages, interests }: EducationCopy) {
  return (
    <section id="education" className="sec" aria-labelledby={heading.id}>
      <div className="wrap">
        <SectionHeading {...heading} />
        <div className="trio">
          <div>
            <h3>{labels.education}</h3>
            <PlainList items={education} />
          </div>
          <div>
            <h3>{labels.languages}</h3>
            <PlainList items={languages} />
          </div>
          <div>
            <h3>{labels.interests}</h3>
            <PlainList items={interests} />
          </div>
        </div>
      </div>
    </section>
  );
}
