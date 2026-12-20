import { readFile } from "node:fs/promises";
import { unstable_cache } from "next/cache";
import { type GitHubConfig, getGitHubConfig } from "@/lib/env";
import type { GitHubData, GitHubSummary } from "@/lib/github";
import { type GitHubRepositoryConfig, githubRepositoryConfig } from "@/lib/github-config";
import { GitHubDataError, normalizeGitHubResponse, requestGitHubData } from "@/lib/github-data";

/** GitHub is asked at most this often; between asks the last answer is served. */
export const GITHUB_REVALIDATE_SECONDS = 6 * 60 * 60;
/** Invalidate the cached answer on demand with `revalidateTag(GITHUB_CACHE_TAG, "max")` (Next 16's two-argument form). */
export const GITHUB_CACHE_TAG = "github";
/** After a failed ask, GitHub is not asked again for this long: an outage costs one request per window, not one per view. */
export const GITHUB_FAILURE_RETRY_MS = 60 * 1000;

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
 * What the cached answer depends on besides the username: where the data comes
 * from (the live API or a recorded fixture) and how the repositories are
 * picked. Next's data cache outlives builds and deployments, so an entry made
 * under another source or selection must never be served for this one. The
 * token is not part of it: it decides whether GitHub answers, not what.
 */
export function githubCacheKey(
  username: string,
  config: GitHubConfig,
  repositories: GitHubRepositoryConfig = githubRepositoryConfig,
): string[] {
  return [
    "github-data",
    username,
    config.fixtureFile === undefined ? "live" : `fixture:${config.fixtureFile}`,
    JSON.stringify(repositories),
  ];
}

const failures = new Map<string, number>();

/**
 * Runs `load`, and after a failure refuses to run it again for
 * `GITHUB_FAILURE_RETRY_MS`, throwing at once instead. Only a cache miss gets
 * here, so a cached answer is never held back by it.
 */
export async function loadWithFailureMemory<T>(
  key: string,
  load: () => Promise<T>,
  now: () => number = Date.now,
  store: Map<string, number> = failures,
): Promise<T> {
  const retryAt = store.get(key);
  if (retryAt !== undefined && now() < retryAt) {
    throw new GitHubDataError("GitHub failed a moment ago, not asking again yet");
  }
  try {
    const result = await load();
    store.delete(key);
    return result;
  } catch (error) {
    store.set(key, now() + GITHUB_FAILURE_RETRY_MS);
    throw error;
  }
}

/**
 * The page's entry point. The answer is cached for a few hours across requests
 * and refreshed in the background; a failure throws inside the cache so it is
 * never stored, and is remembered in memory for a minute so an outage does not
 * cost a request per view. The configuration is read here, outside the guarded
 * loader, so a misconfiguration (such as a fixture file in production) fails
 * loudly instead of quietly hiding the section. The browser never calls
 * GitHub: this runs on the server only.
 */
export async function getGitHubSummary(username: string): Promise<GitHubSummary> {
  const config = getGitHubConfig();
  const keyParts = githubCacheKey(username, config);
  const cached = unstable_cache(
    () => loadWithFailureMemory(keyParts.join("|"), () => loadGitHubData({ username, config })),
    keyParts,
    { revalidate: GITHUB_REVALIDATE_SECONDS, tags: [GITHUB_CACHE_TAG] },
  );
  return buildGitHubSummary(username, cached);
}
