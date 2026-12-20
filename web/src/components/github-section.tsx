import type { CSSProperties } from "react";
import { CalendarScroller } from "@/components/calendar-scroller";
import type {
  GitHubCalendarLevel,
  GitHubData,
  GitHubLanguage,
  GitHubRepository,
  GitHubSummary,
} from "@/lib/github";

/** Every visible string that is not part of the GitHub data. */
export type GitHubCopy = {
  /** Number shown before the title, from the section order. */
  number: string;
  /** Section heading in the editorial personality. */
  title: string;
  /** Command typed in the heading in the terminal personality, e.g. `cd ~/github`. */
  command: string;
  viewProfile: string;
  newTab: string;
  mainLanguages: string;
  contributions: string;
  calendarAlt: string;
  less: string;
  more: string;
  repositories: string;
  open: string;
};

type GitHubSectionProps = GitHubCopy & {
  summary: GitHubSummary;
};

const CALENDAR_LEGEND = [0, 1, 2, 3, 4] as const;

/** The card grid follows the prototype: 2 or 4 repos → 2 columns, 3, 5 or 6 → 3. */
export function repositoryColumns(count: number): 2 | 3 {
  return count <= 2 || count === 4 ? 2 : 3;
}

/** Language colours come from the theme tokens, cycling if a profile has more than four. */
function languageColour(index: number): string {
  return `var(--lang-${(index % 4) + 1})`;
}

/**
 * A repository's swatch matches its language in the mix. A language outside the profile's
 * main languages has no token and no share, so it gets a neutral one rather than the
 * dominant language's colour (which would claim the share it does not have).
 */
function repositoryColour(languages: readonly GitHubLanguage[], language: string): string {
  const index = languages.findIndex((entry) => entry.name === language);
  return index === -1 ? "var(--color-muted)" : languageColour(index);
}

/** One key per week/day, so React does not re-key the 371 cells by array position. */
function calendarCells(levels: readonly GitHubCalendarLevel[]) {
  return levels.map((level, index) => {
    const week = Math.floor(index / 7);
    return { level, week, day: index % 7 };
  });
}

function GitHubMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.56 9.56 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.94.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" />
    </svg>
  );
}

function RepositoryMark() {
  return (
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
      focusable="false"
    >
      <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
      <path d="M5 17a3 3 0 0 1 3-3h11" />
    </svg>
  );
}

function ExternalArrow() {
  return (
    <span aria-hidden="true" className="ext">
      ↗
    </span>
  );
}

function GitHubDetails({ data, copy }: { data: GitHubData; copy: GitHubCopy }) {
  const columns = repositoryColumns(data.repositories.length);
  const cells = calendarCells(data.calendar);

  return (
    <>
      <div className="gh-row">
        {data.languages.length === 0 ? null : (
          <div className="panel">
            <h3>{copy.mainLanguages}</h3>
            <div className="lang-bar" aria-hidden="true">
              {data.languages.map((language, index) => (
                <i
                  key={language.name}
                  style={{
                    width: `${language.share}%`,
                    background: languageColour(index),
                  }}
                />
              ))}
            </div>
            <ul className="lang-list">
              {data.languages.map((language, index) => (
                <li key={language.name}>
                  <span
                    className="sw"
                    aria-hidden="true"
                    style={{ background: languageColour(index) }}
                  />
                  {language.name}
                  <span className="pct">{language.share}%</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="panel">
          <h3>{copy.contributions}</h3>
          <CalendarScroller label={copy.calendarAlt}>
            <div className="cal" aria-hidden="true">
              {cells.map((cell) => (
                <span
                  key={`${cell.week}-${cell.day}`}
                  className={`l${cell.level}`}
                  style={{ "--w": cell.week } as CSSProperties}
                />
              ))}
            </div>
          </CalendarScroller>
          <div className="cal-legend" aria-hidden="true">
            <em>{copy.less}</em>
            {CALENDAR_LEGEND.map((level) => (
              <span key={level} style={{ background: `var(--cal-${level})` }} />
            ))}
            <em>{copy.more}</em>
          </div>
        </div>
      </div>

      {data.repositories.length === 0 ? null : (
        <>
          <h3 className="gh-repos-h">{copy.repositories}</h3>
          <div
            className="repos"
            data-columns={columns}
            style={{ "--repo-cols": columns } as CSSProperties}
          >
            {data.repositories.map((repository: GitHubRepository) => (
              <a
                className="repo"
                key={repository.url}
                href={repository.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="repo-h">
                  <RepositoryMark />
                  <span className="nm">{repository.name}</span>
                </span>
                {repository.description ? (
                  <p className="repo-desc">{repository.description}</p>
                ) : null}
                <span className="repo-f">
                  {repository.language === null ? null : (
                    <span className="lg">
                      <span
                        className="sw"
                        aria-hidden="true"
                        style={{
                          background: repositoryColour(data.languages, repository.language),
                        }}
                      />
                      {repository.language}
                    </span>
                  )}
                  <span>
                    <span aria-hidden="true">★ </span>
                    {repository.stars}
                  </span>
                  <span className="src">
                    {copy.open}
                    <ExternalArrow />
                  </span>
                </span>
                <span className="sr-only"> {copy.newTab}</span>
              </a>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/**
 * GitHub in both personalities: the profile link, the language mix, a
 * contribution calendar and the repository cards. It renders the summary it is
 * given. When GitHub could not be read (`summary.data` is null) only the profile
 * and its link remain: no number, no calendar and no placeholder stands in for
 * them. A repository without a description shows none rather than invented copy.
 */
export function GitHubSection({ summary, ...copy }: GitHubSectionProps) {
  const commandStyle = { "--n": copy.command.length } as CSSProperties;
  const profileLabel = summary.profileUrl.replace(/^https?:\/\//, "").replace(/\/$/, "");

  return (
    <section id="github" className="sec" aria-labelledby="h-gh">
      <div className="wrap">
        <div className="sec-h">
          <span className="sec-n d-only" aria-hidden="true">
            {copy.number}
          </span>
          <h2 id="h-gh">
            <span className="d-only">{copy.title}</span>
            <span className="t-only">
              <span className="ps" aria-hidden="true">
                $
              </span>{" "}
              <span className="tcmd" style={commandStyle}>
                {copy.command}
              </span>
              <span className="caret caret-sm" aria-hidden="true" />
            </span>
          </h2>
        </div>

        <div className="gh-top">
          <div className="gh-prof">
            <span className="gh-av" aria-hidden="true">
              <GitHubMark />
            </span>
            <div>
              <b>{summary.username}</b>
              <span className="gh-handle">{profileLabel}</span>
            </div>
          </div>
          <div className="gh-actions">
            <a
              className="btn btn-ghost btn-sm"
              href={summary.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {copy.viewProfile}
              <ExternalArrow />
              <span className="sr-only"> {copy.newTab}</span>
            </a>
          </div>
        </div>

        {summary.data === null ? null : <GitHubDetails data={summary.data} copy={copy} />}
      </div>
    </section>
  );
}
