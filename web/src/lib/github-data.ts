import { z } from "zod";
import {
  GITHUB_CALENDAR_DAYS,
  GITHUB_CALENDAR_WEEKS,
  type GitHubCalendarLevel,
  type GitHubData,
  type GitHubLanguage,
  type GitHubRepository,
} from "@/lib/github";
import { type GitHubRepositoryConfig, githubRepositoryConfig } from "@/lib/github-config";

/**
 * Reads the account's public data from GitHub's GraphQL API. Server only: the
 * token is a read-only credential and must never reach the browser, so this
 * module is imported by server components and nothing else. It never logs a
 * token, a header or a response body: a failure carries a short reason only.
 */

const GRAPHQL_URL = "https://api.github.com/graphql";
const REQUEST_TIMEOUT_MS = 5_000;
/** The mix is drawn with four colours: the section's "main languages". */
const MAIN_LANGUAGES = 4;
const LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/**
 * One request for everything: public non-fork repositories (with their language
 * sizes), the pinned ones and the contribution calendar. `first: 100` covers any
 * realistic personal account; a larger one would show its 100 most recently
 * pushed repositories.
 */
export const GITHUB_QUERY = `
query ResumeGitHub($login: String!) {
  user(login: $login) {
    pinnedItems(first: 6, types: [REPOSITORY]) {
      nodes { ... on Repository { name } }
    }
    repositories(
      first: 100
      privacy: PUBLIC
      isFork: false
      ownerAffiliations: OWNER
      orderBy: { field: PUSHED_AT, direction: DESC }
    ) {
      nodes {
        name
        description
        url
        stargazerCount
        primaryLanguage { name }
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name } }
        }
      }
    }
    contributionsCollection {
      contributionCalendar {
        weeks {
          contributionDays { contributionLevel weekday }
        }
      }
    }
  }
}
`;

/** Why GitHub's data is not available. The message never holds a secret or a body. */
export class GitHubDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitHubDataError";
  }
}

const repositoryNodeSchema = z.object({
  name: z.string().min(1),
  description: z.string().nullable(),
  url: z.url({ protocol: /^https$/ }),
  stargazerCount: z.number().int().nonnegative(),
  primaryLanguage: z.object({ name: z.string().min(1) }).nullable(),
  languages: z.object({
    edges: z.array(
      z.object({
        size: z.number().int().nonnegative(),
        node: z.object({ name: z.string().min(1) }),
      }),
    ),
  }),
});

const CONTRIBUTION_LEVELS = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
} as const satisfies Record<string, GitHubCalendarLevel>;

const responseSchema = z.object({
  data: z.object({
    user: z.object({
      // A pinned item that errors (behind SAML enforcement, say) comes back as null.
      pinnedItems: z.object({
        nodes: z.array(z.object({ name: z.string().min(1) }).nullable()),
      }),
      repositories: z.object({ nodes: z.array(repositoryNodeSchema) }),
      contributionsCollection: z.object({
        contributionCalendar: z.object({
          weeks: z.array(
            z.object({
              contributionDays: z.array(
                z.object({
                  contributionLevel: z.enum(
                    Object.keys(CONTRIBUTION_LEVELS) as [
                      keyof typeof CONTRIBUTION_LEVELS,
                      ...(keyof typeof CONTRIBUTION_LEVELS)[],
                    ],
                  ),
                  weekday: z
                    .number()
                    .int()
                    .min(0)
                    .max(GITHUB_CALENDAR_DAYS - 1),
                }),
              ),
            }),
          ),
        }),
      }),
    }),
  }),
});

type RepositoryNode = z.infer<typeof repositoryNodeSchema>;
type CalendarWeek = z.infer<
  typeof responseSchema
>["data"]["user"]["contributionsCollection"]["contributionCalendar"]["weeks"][number];

/**
 * The calendar as 53 weeks × 7 days, column-major, the way the section draws it.
 * GitHub's first and last weeks are partial, so each day goes to its weekday
 * slot and the gaps stay at level 0; a response with fewer weeks is padded at
 * the front and one with more keeps the newest 53.
 */
export function normalizeCalendar(weeks: readonly CalendarWeek[]): GitHubCalendarLevel[] {
  const newest = weeks.slice(-GITHUB_CALENDAR_WEEKS);
  const missing = GITHUB_CALENDAR_WEEKS - newest.length;
  const levels: GitHubCalendarLevel[] = new Array(
    GITHUB_CALENDAR_WEEKS * GITHUB_CALENDAR_DAYS,
  ).fill(0);

  newest.forEach((week, index) => {
    for (const day of week.contributionDays) {
      levels[(index + missing) * GITHUB_CALENDAR_DAYS + day.weekday] =
        CONTRIBUTION_LEVELS[day.contributionLevel];
    }
  });

  return levels;
}

/**
 * Shares of the four biggest languages, in whole percents that add up to 100
 * (largest remainder), counted over every repository that is not hidden.
 */
export function normalizeLanguages(nodes: readonly RepositoryNode[]): GitHubLanguage[] {
  const bytes = new Map<string, number>();
  for (const node of nodes) {
    for (const edge of node.languages.edges) {
      bytes.set(edge.node.name, (bytes.get(edge.node.name) ?? 0) + edge.size);
    }
  }

  const main = [...bytes.entries()]
    .filter(([, size]) => size > 0)
    .sort(([nameA, sizeA], [nameB, sizeB]) => sizeB - sizeA || nameA.localeCompare(nameB))
    .slice(0, MAIN_LANGUAGES);
  const total = main.reduce((sum, [, size]) => sum + size, 0);
  if (total === 0) return [];

  const exact = main.map(([name, size]) => ({ name, exact: (size / total) * 100 }));
  const shares = exact.map(({ exact: value }) => Math.floor(value));
  let remaining = 100 - shares.reduce((sum, share) => sum + share, 0);
  const byRemainder = exact
    .map(({ exact: value }, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of byRemainder) {
    if (remaining === 0) break;
    shares[index] = (shares[index] ?? 0) + 1;
    remaining -= 1;
  }

  return exact.map(({ name }, index) => ({ name, share: shares[index] ?? 0 }));
}

/**
 * Applies the editor's config to the account's repositories: hidden ones go,
 * `order` comes first in that order, then the pinned ones, then the rest by
 * stars (newest push first on a tie, which is the order GitHub returned them).
 * At most `config.max` are kept.
 */
export function selectRepositories(
  nodes: readonly RepositoryNode[],
  pinned: readonly string[],
  config: GitHubRepositoryConfig = githubRepositoryConfig,
): GitHubRepository[] {
  const hidden = new Set(config.hide.map((name) => name.toLowerCase()));
  const rank = (name: string): number => {
    const key = name.toLowerCase();
    const ordered = config.order.findIndex((entry) => entry.toLowerCase() === key);
    if (ordered !== -1) return ordered;
    const pinnedAt = pinned.findIndex((entry) => entry.toLowerCase() === key);
    return pinnedAt === -1 ? config.order.length + pinned.length : config.order.length + pinnedAt;
  };

  return nodes
    .filter((node) => !hidden.has(node.name.toLowerCase()))
    .map((node, position) => ({ node, position }))
    .sort(
      (a, b) =>
        rank(a.node.name) - rank(b.node.name) ||
        b.node.stargazerCount - a.node.stargazerCount ||
        a.position - b.position,
    )
    .slice(0, config.max)
    .map(({ node }) => ({
      name: node.name,
      // GitHub's own text, or nothing: an empty description is no description.
      description: node.description?.trim() ? node.description.trim() : null,
      language: node.primaryLanguage?.name ?? null,
      stars: node.stargazerCount,
      url: node.url,
    }));
}

/**
 * Validates a GraphQL response and turns it into what the section renders.
 * Anything unexpected throws: a malformed or incomplete `data.user` is never
 * shown, though GraphQL `errors` beside a complete one are tolerated.
 */
export function normalizeGitHubResponse(
  payload: unknown,
  config: GitHubRepositoryConfig = githubRepositoryConfig,
): GitHubData {
  const parsed = responseSchema.safeParse(payload);
  if (!parsed.success) {
    // GitHub sends partial errors next to complete data (a pinned repository
    // behind SAML enforcement, say), which is accepted when `data.user` passes
    // the strict schema; errors without a usable user are named as such.
    if (typeof payload === "object" && payload !== null && "errors" in payload) {
      throw new GitHubDataError("GitHub answered with GraphQL errors");
    }
    throw new GitHubDataError("GitHub's response did not have the expected shape");
  }

  const { user } = parsed.data.data;
  const hidden = new Set(config.hide.map((name) => name.toLowerCase()));
  const shown = user.repositories.nodes.filter((node) => !hidden.has(node.name.toLowerCase()));

  return {
    calendar: normalizeCalendar(user.contributionsCollection.contributionCalendar.weeks),
    languages: normalizeLanguages(shown),
    repositories: selectRepositories(
      user.repositories.nodes,
      user.pinnedItems.nodes.flatMap((node) => (node === null ? [] : [node.name])),
      config,
    ),
  };
}

export type GitHubRequest = {
  username: string;
  /** Read-only token. Sent to GitHub in one header, never logged or returned. */
  token: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

/** Asks GitHub for the account's data. Throws `GitHubDataError` on any failure. */
export async function requestGitHubData(request: GitHubRequest): Promise<unknown> {
  if (!LOGIN_PATTERN.test(request.username)) {
    throw new GitHubDataError("the GitHub username is not valid");
  }

  let response: Response;
  try {
    response = await (request.fetchImpl ?? fetch)(GRAPHQL_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${request.token}`,
        "Content-Type": "application/json",
        "User-Agent": "resume-site",
      },
      body: JSON.stringify({ query: GITHUB_QUERY, variables: { login: request.username } }),
      // The page waits for this on a cold cache: a slow GitHub must not hold it.
      signal: AbortSignal.timeout(request.timeoutMs ?? REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    // Only the error's kind: a network error's message can carry a URL or header.
    const kind = error instanceof Error ? error.name : "unknown error";
    throw new GitHubDataError(`the request to GitHub failed (${kind})`);
  }

  if (!response.ok) {
    throw new GitHubDataError(`GitHub answered with status ${response.status}`);
  }

  try {
    return await response.json();
  } catch {
    throw new GitHubDataError("GitHub's response was not JSON");
  }
}
