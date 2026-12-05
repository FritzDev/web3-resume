import type { CSSProperties } from "react";
import type { ResumeContent } from "@/content/schema";

/** Every visible string that is not part of the structured resume content. */
export type ExperienceCopy = {
  /** Number shown before the title, from the section order. */
  number: string;
  /** Section heading in the editorial personality. */
  title: string;
  /** Command typed in the heading in the terminal personality, e.g. `cd ~/experience`. */
  command: string;
};

type ExperienceSectionProps = ExperienceCopy & {
  companies: ResumeContent["experience"];
};

/**
 * Experience, in both personalities. The copy beside the roles comes from
 * `messages/<locale>.json`; this component only places it.
 *
 * The rail, the travelling head and the role dots are pure CSS scroll-driven
 * animations. Browsers without support keep the static layout below, and the
 * reduced-motion rules remove the head entirely.
 */
export function ExperienceSection({ companies, number, title, command }: ExperienceSectionProps) {
  const commandStyle = { "--n": command.length } as CSSProperties;

  return (
    <section id="experience" className="sec" aria-labelledby="h-xp">
      <div className="wrap">
        <div className="sec-h">
          <span className="sec-n d-only" aria-hidden="true">
            {number}
          </span>
          <h2 id="h-xp" aria-label={title}>
            <span className="d-only">{title}</span>
            <span className="t-only">
              <span className="ps" aria-hidden="true">
                $
              </span>{" "}
              <span className="tcmd" style={commandStyle}>
                {command}
              </span>
              <span className="caret caret-sm" aria-hidden="true" />
            </span>
          </h2>
        </div>

        <div className="xp">
          <span className="xp-now" aria-hidden="true" />
          {companies.map((company) => (
            <article className="xp-co" key={company.company}>
              <div>
                <h3>{company.company}</h3>
                <p className="xp-meta">{company.meta}</p>
              </div>
              <div className="xp-roles">
                {company.roles.map((role) => (
                  <div className="xp-role" key={`${company.company}-${role.title}`}>
                    <h4>{role.title}</h4>
                    {role.period === "" ? null : <p className="xp-period">{role.period}</p>}
                    <ul className="bul">
                      {role.bullets.map((bullet) => (
                        <li key={bullet}>{bullet}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
