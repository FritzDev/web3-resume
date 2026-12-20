import { readFile } from "node:fs/promises";
import { unstable_cache } from "next/cache";
import { type GitHubConfig, getGitHubConfig } from "@/lib/env";
import type { GitHubData, GitHubSummary } from "@/lib/github";
import { type GitHubRepositoryConfig, githubRepositoryConfig } from "@/lib/github-config";
import { GitHubDataError, normalizeGitHubResponse, requestGitHubData } from "@/lib/github-data";

/** GitHub is asked at most this often; between asks the last answer is served. */
export const GITHUB_REVALIDATE_SECONDS = 6 * 60 * 60;
/** Invalidate the cached answer on demand with `revalidateTag("github")`. */
export const GITHUB_CACHE_TAG = "github";

export type LoadGitHubOptions = {
  username: string;
  config: GitHubConfig;
  repositories?: GitHubRepositoryConfig;
  fetchImpl?: typeof fetch;
};

/**
 * Loads the account's data, from the recorded response when the Playwright
 * fixture is set and from GitHub otherwise. Throws `GitHubDataError` when the
 * data is not available (no token, a failed request, a malformed answer): the
 * caller decides what to show, and a thrown error is never cached.
 */
export async function loadGitHubData(options: LoadGitHubOptions): Promise<GitHubData> {
  const repositories = options.repositories ?? githubRepositoryConfig;
  const { token, fixtureFile } = options.config;

  if (fixtureFile !== undefined) {
    let payload: unknown;
    try {
      payload = JSON.parse(await readFile(fixtureFile, "utf8"));
    } catch {
      throw new GitHubDataError("the GitHub fixture file could not be read");
    }
    return normalizeGitHubResponse(payload, repositories);
  }

  if (token === undefined) {
    throw new GitHubDataError("GITHUB_TOKEN is not set");
  }

  const payload = await requestGitHubData({
    username: options.username,
    token,
    fetchImpl: options.fetchImpl,
  });
  return normalizeGitHubResponse(payload, repositories);
}

/** The section's summary: live data, or the profile link alone when there is none. */
export async function buildGitHubSummary(
  username: string,
  load: () => Promise<GitHubData>,
  warn: (message: string) => void = console.warn,
): Promise<GitHubSummary> {
  const summary = { username, profileUrl: `https://github.com/${username}` };
  try {
    return { ...summary, data: await load() };
  } catch (error) {
    // The reason only: a GitHubDataError never carries a token or a body, and
    // anything else is reduced to its kind rather than printed.
    const reason = error instanceof GitHubDataError ? error.message : "an unexpected error";
    warn(`[github] showing the profile link only: ${reason}`);
    return { ...summary, data: null };
  }
}

/**
 * The page's entry point. The answer is cached for a few hours across requests
 * and refreshed in the background; a failure throws inside the cache so it is
 * never stored, and the next request asks GitHub again. The browser never calls
 * GitHub: this runs on the server only.
 */
export async function getGitHubSummary(username: string): Promise<GitHubSummary> {
  const cached = unstable_cache(
    () => loadGitHubData({ username, config: getGitHubConfig() }),
    ["github-data", username],
    { revalidate: GITHUB_REVALIDATE_SECONDS, tags: [GITHUB_CACHE_TAG] },
  );
  return buildGitHubSummary(username, cached);
}
