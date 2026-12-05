import type { GitHubCalendarLevel, GitHubSummary } from "@/lib/github";
import { GITHUB_CALENDAR_DAYS, GITHUB_CALENDAR_WEEKS } from "@/lib/github";
import type { ResumeContent } from "./schema";

/**
 * Sample repositories' star counts, as the prototype shows them. Descriptions
 * stay `null`: a real GitHub description, or none, is the only thing the section
 * is allowed to display.
 */
const SAMPLE_STARS = [3, 1, 0, 0] as const;

/**
 * The kit's deterministic sample calendar, copied from the prototype's
 * sine-hash so the layout does not change between renders. Weekends are
 * quieter, and the result uses all five levels.
 */
export function sampleCalendar(): GitHubCalendarLevel[] {
  const levels: GitHubCalendarLevel[] = [];

  for (let index = 0; index < GITHUB_CALENDAR_WEEKS * GITHUB_CALENDAR_DAYS; index += 1) {
    let value = Math.abs(Math.sin(index * 12.9898 + 4.1) * 43758.5453) % 1;
    if (
      index % GITHUB_CALENDAR_DAYS === 0 ||
      index % GITHUB_CALENDAR_DAYS === GITHUB_CALENDAR_DAYS - 1
    ) {
      value *= 0.45;
    }

    levels.push(value < 0.32 ? 0 : value < 0.55 ? 1 : value < 0.75 ? 2 : value < 0.9 ? 3 : 4);
  }

  return levels;
}

/**
 * Builds the labelled sample summary from the kit's structured content. Until
 * the GitHub API arrives, this is what the page renders.
 */
export function buildSampleGitHubSummary(github: ResumeContent["github"]): GitHubSummary {
  return {
    username: github.username,
    profileUrl: `https://github.com/${github.username}`,
    // The kit writes shares as "38%"; the section wants the number.
    languages: github.sampleLanguages.map(({ name, pct }) => ({
      name,
      share: Number.parseFloat(pct),
    })),
    calendar: sampleCalendar(),
    repositories: github.repositories.map((repository, index) => ({
      name: repository.name,
      description: null,
      language: repository.language,
      stars: SAMPLE_STARS[index] ?? 0,
      url: repository.url,
      placeholderName: repository.placeholderName,
    })),
    isSample: true,
  };
}
