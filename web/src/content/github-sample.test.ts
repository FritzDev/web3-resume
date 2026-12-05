import { describe, expect, it } from "vitest";
import { routing } from "@/i18n/routing";
import { buildSampleGitHubSummary, sampleCalendar } from "./github-sample";
import { getResumeContent } from "./index";

describe("sampleCalendar", () => {
  it("builds a deterministic 53 × 7 calendar using all five levels", () => {
    const first = sampleCalendar();
    const second = sampleCalendar();

    expect(first).toEqual(second);
    expect(first).toHaveLength(53 * 7);
    expect(new Set(first)).toEqual(new Set([0, 1, 2, 3, 4]));
  });
});

describe("buildSampleGitHubSummary", () => {
  it.each(routing.locales)("uses the kit's %s GitHub content without inventing data", (locale) => {
    const github = getResumeContent(locale).github;
    const summary = buildSampleGitHubSummary(github);

    expect(summary.username).toBe(github.username);
    expect(summary.profileUrl).toBe(`https://github.com/${github.username}`);
    expect(summary.isSample).toBe(true);

    expect(summary.languages.map((language) => language.name)).toEqual(
      github.sampleLanguages.map((language) => language.name),
    );
    expect(summary.languages.reduce((total, language) => total + language.share, 0)).toBe(100);

    expect(summary.calendar).toHaveLength(53 * 7);
    for (const level of summary.calendar) {
      expect([0, 1, 2, 3, 4]).toContain(level);
    }

    expect(summary.repositories).toHaveLength(github.repositories.length);
    expect(summary.repositories.map((repository) => repository.name)).toEqual(
      github.repositories.map((repository) => repository.name),
    );
    // A sample card without a GitHub description must show none, not invented copy.
    expect(summary.repositories.every((repository) => repository.description === null)).toBe(true);
  });
});
