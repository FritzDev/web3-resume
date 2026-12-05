/**
 * The shape the GitHub section renders, independent of where it comes from.
 * Milestone M6 fills it from the GitHub API; until then the page feeds it the
 * kit's sample data and marks the summary as such.
 */

/** Contribution intensity, from none (`0`) to the busiest day (`4`). */
export type GitHubCalendarLevel = 0 | 1 | 2 | 3 | 4;

export type GitHubLanguage = {
  name: string;
  /** Share of the profile's main languages, in percent (0–100). */
  share: number;
};

export type GitHubRepository = {
  name: string;
  /** GitHub's own description, or `null` when it has none. Never invented. */
  description: string | null;
  language: string;
  stars: number;
  url: string;
  /** A repository the kit names before it exists; the UI labels it as a placeholder. */
  placeholderName?: boolean;
};

export type GitHubSummary = {
  username: string;
  profileUrl: string;
  /** 53 weeks × 7 days, column-major: week `Math.floor(index / 7)`, day `index % 7`. */
  calendar: readonly GitHubCalendarLevel[];
  languages: readonly GitHubLanguage[];
  repositories: readonly GitHubRepository[];
  /** True while every number above is sample data rather than GitHub's. */
  isSample: boolean;
};

export const GITHUB_CALENDAR_WEEKS = 53;
export const GITHUB_CALENDAR_DAYS = 7;
