/**
 * The shape the GitHub section renders, independent of where it comes from.
 * `lib/github-data.ts` fills it from the GitHub API on the server.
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
  /** The repository's main language, or `null` when GitHub detects none. */
  language: string | null;
  stars: number;
  url: string;
};

/** Everything GitHub provided: shown together or not at all. */
export type GitHubData = {
  /** 53 weeks × 7 days, column-major: week `Math.floor(index / 7)`, day `index % 7`. */
  calendar: readonly GitHubCalendarLevel[];
  languages: readonly GitHubLanguage[];
  repositories: readonly GitHubRepository[];
};

export type GitHubSummary = {
  username: string;
  profileUrl: string;
  /** `null` when GitHub could not be read: the section keeps the profile link only. */
  data: GitHubData | null;
};

export const GITHUB_CALENDAR_WEEKS = 53;
export const GITHUB_CALENDAR_DAYS = 7;
