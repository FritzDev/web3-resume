/**
 * Which repositories the GitHub section shows, and in what order.
 *
 * Every public, non-fork repository of the account is listed automatically, so a
 * new one appears without a code change. This file is only the editor's override:
 * names are matched case-insensitively against the repository name (no owner).
 */
export type GitHubRepositoryConfig = {
  /** Repositories never shown, e.g. a profile README repository. */
  hide: readonly string[];
  /** Shown first, in this order. The rest follow: pinned, then by stars. */
  order: readonly string[];
  /** The card grid is designed for 2 to 6 repositories, so never more than this. */
  max: number;
};

export const GITHUB_MAX_REPOSITORIES = 6;

export const githubRepositoryConfig: GitHubRepositoryConfig = {
  hide: [],
  order: [],
  max: GITHUB_MAX_REPOSITORIES,
};
