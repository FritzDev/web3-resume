import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { LINKEDIN_URL } from "@/lib/links";

/**
 * Every visible string in the hero, already translated. The page builds it from
 * `site`, `site.hero` and `ui`, so the two layouts share one source of copy.
 */
export type HeroCopy = {
  name: string;
  role: string;
  pitch: string;
  location: string;
  locationLabel: string;
  contact: string;
  newTab: string;
  linkedin: string;
  photoAlt: string;
  photoAltPx: string;
  comment: string;
  commands: {
    whoami: string;
    role: string;
    about: string;
    location: string;
  };
  portrait: {
    file: string;
    size: string;
  };
};

function Prompt({ children }: { children: ReactNode }) {
  return (
    <p className="cmd">
      <span className="ps" aria-hidden="true">
        $
      </span>
      {children}
    </p>
  );
}

function NewTabHint({ children }: { children: ReactNode }) {
  return <span className="sr-only"> {children}</span>;
}

/** The hero's entry stagger, in the order the kit's prototype uses. */
function delay(ms: number) {
  return { "--d": `${ms}ms` } as CSSProperties;
}

function LinkedinArrow() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 17L17 7M8 7h9v9" />
    </svg>
  );
}

/**
 * The hero in both personalities. Both layouts are in the markup and CSS shows
 * the one that matches `data-mode` on <html>, so a reload while connected never
 * flashes the editorial layout. Only the default portrait is preloaded: both
 * layouts are in the DOM, so a second priority image would compete for the LCP.
 * The terminal portrait layers and the `reveal` wrappers are static here: their
 * entry animation belongs to the terminal-mode issue.
 */
export function Hero({ copy }: { copy: HeroCopy }) {
  return (
    <section id="top" className="hero" aria-labelledby="hero-name">
      <div className="wrap">
        <div className="hero-default">
          <div className="hero-grid">
            <div>
              <p className="eyebrow">{copy.role}</p>
              <h1 id="hero-name">{copy.name}</h1>
              <p className="pitch">{copy.pitch}</p>
              <p className="meta">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
                  <circle cx="12" cy="9.5" r="2.5" />
                </svg>
                <span>
                  <span className="sr-only">{copy.locationLabel} </span>
                  {copy.location}
                </span>
              </p>
              <div className="cta">
                <a className="btn btn-primary" href="#contact">
                  {copy.contact}
                </a>
                <a
                  className="btn btn-ghost"
                  href={LINKEDIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {copy.linkedin}
                  <LinkedinArrow />
                  <NewTabHint>{copy.newTab}</NewTabHint>
                </a>
              </div>
            </div>
            <figure className="photo">
              <Image
                src="/portrait-placeholder.png"
                alt={copy.photoAlt}
                width={800}
                height={1000}
                sizes="(max-width: 760px) 168px, 35vw"
                priority
              />
            </figure>
          </div>
        </div>

        <div className="hero-terminal">
          <div className="t-grid">
            <div className="term">
              <div className="reveal" style={delay(0)}>
                <Prompt>{copy.commands.whoami}</Prompt>
                <h1 className="t-name">
                  <span className="type">{copy.name}</span>
                  <span className="caret" aria-hidden="true" />
                </h1>
              </div>
              <div className="reveal" style={delay(520)}>
                <Prompt>{copy.commands.role}</Prompt>
                <p className="out t-role">{copy.role}</p>
              </div>
              <div className="reveal" style={delay(600)}>
                <Prompt>{copy.commands.about}</Prompt>
                <p className="out t-pitch">{copy.pitch}</p>
              </div>
              <div className="reveal" style={delay(680)}>
                <Prompt>{copy.commands.location}</Prompt>
                <p className="out">{copy.location}</p>
              </div>
              <div className="cta reveal" style={delay(760)}>
                <a className="btn btn-primary" href="#contact">
                  <span aria-hidden="true">&gt; </span>
                  {copy.contact}
                </a>
                <a
                  className="btn btn-ghost"
                  href={LINKEDIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span aria-hidden="true">&gt; </span>
                  {copy.linkedin} <LinkedinArrow />
                  <NewTabHint>{copy.newTab}</NewTabHint>
                </a>
              </div>
              <p className="t-comment reveal" style={delay(820)}>
                <span aria-hidden="true"># </span>
                {copy.comment}
              </p>
            </div>
            <figure className="t-photo">
              <div className="t-bar" aria-hidden="true">
                <span>{copy.portrait.file}</span>
                <span>{copy.portrait.size}</span>
              </div>
              <div className="t-img">
                <Image
                  className="l-px"
                  src="/portrait-px40.png"
                  alt={copy.photoAltPx}
                  width={400}
                  height={500}
                  sizes="(max-width: 760px) 200px, 35vw"
                  loading="lazy"
                  fetchPriority="high"
                  unoptimized
                />
                <Image
                  className="l-mid"
                  src="/portrait-px80.png"
                  alt=""
                  aria-hidden="true"
                  width={400}
                  height={500}
                  sizes="(max-width: 760px) 200px, 35vw"
                  loading="lazy"
                  unoptimized
                />
                <Image
                  className="l-sharp"
                  src="/portrait-placeholder.png"
                  alt=""
                  aria-hidden="true"
                  width={800}
                  height={1000}
                  sizes="(max-width: 760px) 200px, 35vw"
                />
              </div>
            </figure>
          </div>
        </div>
      </div>
    </section>
  );
}
