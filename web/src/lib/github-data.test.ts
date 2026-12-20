import { describe, expect, it, vi } from "vitest";
import { GITHUB_CALENDAR_DAYS, GITHUB_CALENDAR_WEEKS } from "@/lib/github";
import {
  GITHUB_QUERY,
  GitHubDataError,
  normalizeCalendar,
  normalizeGitHubResponse,
  normalizeLanguages,
  requestGitHubData,
} from "@/lib/github-data";
import empty from "./github-fixtures/empty-description.json";
import many from "./github-fixtures/many-repositories.json";
import normal from "./github-fixtures/normal.json";

const CREDENTIAL = "fixture-credential";
const SLOTS = GITHUB_CALENDAR_WEEKS * GITHUB_CALENDAR_DAYS;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe("normalizeGitHubResponse: the normal case", () => {
  const data = normalizeGitHubResponse(normal);

  it("lists the repositories pinned first, then by stars", () => {
    expect(data.repositories.map((repository) => repository.name)).toEqual([
      "PepperFighter",
      "etoile-gym",
      "resume-website",
      "proof-of-visit-contract",
    ]);
  });

  it("keeps GitHub's name, description, language, stars and URL", () => {
    expect(data.repositories[0]).toEqual({
      name: "PepperFighter",
      description: "Fixture description of a repository.",
      language: "Solidity",
      stars: 3,
      url: "https://github.com/FritzDev/PepperFighter",
    });
  });

  it("shares the four main languages across the repositories", () => {
    expect(data.languages).toEqual([
      { name: "Solidity", share: 38 },
      { name: "TypeScript", share: 34 },
      { name: "Go", share: 18 },
      { name: "PHP", share: 10 },
    ]);
  });

  it("draws 53 weeks × 7 days using every level, the partial weeks left empty", () => {
    expect(data.calendar).toHaveLength(SLOTS);
    expect(new Set(data.calendar)).toEqual(new Set([0, 1, 2, 3, 4]));
    // The fixture's first week starts on a Thursday and its last ends on a Tuesday.
    expect(data.calendar.slice(0, 3)).toEqual([0, 0, 0]);
    expect(data.calendar.slice(SLOTS - 4)).toEqual([0, 0, 0, 0]);
  });
});

describe("normalizeGitHubResponse: descriptions and missing languages", () => {
  const data = normalizeGitHubResponse(empty);

  it("shows no description for an empty, blank or missing one", () => {
    expect(data.repositories.map((repository) => repository.description)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("has no language for a repository GitHub detects none for", () => {
    const nullLanguage = data.repositories.find(
      (repository) => repository.name === "null-description",
    );
    expect(nullLanguage?.language).toBeNull();
    expect(data.languages).toEqual([{ name: "Go", share: 100 }]);
  });

  it("pads a calendar of 52 weeks at the front", () => {
    expect(data.calendar).toHaveLength(SLOTS);
    expect(data.calendar.slice(0, GITHUB_CALENDAR_DAYS)).toEqual(new Array(7).fill(0));
  });
});

describe("normalizeGitHubResponse: seven or more repositories", () => {
  it("shows six at most, the pinned ones first", () => {
    const data = normalizeGitHubResponse(many);

    expect(data.repositories).toHaveLength(6);
    expect(data.repositories.map((repository) => repository.name)).toEqual([
      "repo-h",
      "repo-g",
      "repo-a",
      "repo-b",
      "repo-c",
      "repo-d",
    ]);
  });

  it("lets the config order repositories first, in its order", () => {
    const data = normalizeGitHubResponse(many, { hide: [], order: ["repo-e", "REPO-F"], max: 6 });

    expect(data.repositories.slice(0, 3).map((repository) => repository.name)).toEqual([
      "repo-e",
      "repo-f",
      "repo-h",
    ]);
  });

  it("hides a configured repository, ignoring case, from the cards and the languages", () => {
    const data = normalizeGitHubResponse(many, { hide: ["REPO-H", "repo-a"], order: [], max: 6 });
    const names = data.repositories.map((repository) => repository.name);

    expect(names).not.toContain("repo-h");
    expect(names).not.toContain("repo-a");
    expect(data.languages.map((language) => language.name)).not.toContain("Elixir");
  });

  it("honours a smaller maximum", () => {
    const data = normalizeGitHubResponse(many, { hide: [], order: [], max: 2 });

    expect(data.repositories.map((repository) => repository.name)).toEqual(["repo-h", "repo-g"]);
  });
});

describe("normalizeGitHubResponse: rejections", () => {
  it("accepts GraphQL errors next to a complete user", () => {
    const payload = {
      ...clone(normal),
      errors: [{ message: "SAML enforcement on one repository" }],
    };

    expect(normalizeGitHubResponse(payload)).toEqual(normalizeGitHubResponse(clone(normal)));
  });

  it("drops a pinned item that errored to null and keeps the rest", () => {
    const payload = clone(normal);
    payload.data.user.pinnedItems.nodes = [null, { name: "etoile-gym" }] as never;
    const withErrors = { ...payload, errors: [{ message: "SAML enforcement on one pinned item" }] };

    const data = normalizeGitHubResponse(withErrors);

    expect(data.repositories.map((repository) => repository.name)).toContain("etoile-gym");
    expect(data.repositories.length).toBeGreaterThan(1);
  });

  it("rejects GraphQL errors without a user", () => {
    const payload = { data: { user: null }, errors: [{ message: "Could not resolve to a User" }] };

    expect(() => normalizeGitHubResponse(payload)).toThrow(GitHubDataError);
    expect(() => normalizeGitHubResponse(payload)).toThrow(/GraphQL errors/);
  });

  it.each([
    ["null", null],
    ["a string", "nope"],
    ["an empty object", {}],
    ["a missing user", { data: { user: null } }],
  ])("rejects %s", (_name, payload) => {
    expect(() => normalizeGitHubResponse(payload)).toThrow(GitHubDataError);
  });

  it("rejects an unknown contribution level", () => {
    const payload = clone(normal);
    const day = payload.data.user.contributionsCollection.contributionCalendar.weeks[3]
      ?.contributionDays[0] as { contributionLevel: string };
    day.contributionLevel = "FIFTH_QUARTILE";

    expect(() => normalizeGitHubResponse(payload)).toThrow(/expected shape/);
  });

  it("rejects a weekday outside 0 to 6", () => {
    const payload = clone(normal);
    const day = payload.data.user.contributionsCollection.contributionCalendar.weeks[3]
      ?.contributionDays[0] as { weekday: number };
    day.weekday = 7;

    expect(() => normalizeGitHubResponse(payload)).toThrow(/expected shape/);
  });

  it("rejects a repository URL that is not https", () => {
    const payload = clone(normal);
    const node = payload.data.user.repositories.nodes[0] as { url: string };
    node.url = "javascript:alert(1)";

    expect(() => normalizeGitHubResponse(payload)).toThrow(/expected shape/);
  });

  it("rejects a negative star count", () => {
    const payload = clone(normal);
    const node = payload.data.user.repositories.nodes[0] as { stargazerCount: number };
    node.stargazerCount = -1;

    expect(() => normalizeGitHubResponse(payload)).toThrow(/expected shape/);
  });
});

describe("normalizeCalendar", () => {
  it("keeps the newest 53 weeks when GitHub returns more", () => {
    const week = (level: "NONE" | "FOURTH_QUARTILE") => ({
      contributionDays: [{ contributionLevel: level, weekday: 0 }],
    });
    const weeks = [week("FOURTH_QUARTILE"), ...Array.from({ length: 53 }, () => week("NONE"))];

    expect(normalizeCalendar(weeks)).toEqual(new Array(SLOTS).fill(0));
  });
});

describe("normalizeLanguages", () => {
  const repository = (languages: [string, number][]) =>
    ({
      languages: { edges: languages.map(([name, size]) => ({ size, node: { name } })) },
    }) as Parameters<typeof normalizeLanguages>[0][number];

  it("adds up to 100 with the largest remainder", () => {
    const shares = normalizeLanguages([
      repository([
        ["A", 1],
        ["B", 1],
        ["C", 1],
      ]),
    ]);

    expect(shares.map((language) => language.share)).toEqual([34, 33, 33]);
  });

  it("keeps four languages and renormalises over them", () => {
    const shares = normalizeLanguages([
      repository([
        ["A", 50],
        ["B", 30],
        ["C", 10],
        ["D", 5],
        ["E", 5],
      ]),
    ]);

    expect(shares.map((language) => language.name)).toEqual(["A", "B", "C", "D"]);
    expect(shares.reduce((sum, language) => sum + language.share, 0)).toBe(100);
  });

  it("returns nothing when no repository has code", () => {
    expect(normalizeLanguages([repository([])])).toEqual([]);
    expect(normalizeLanguages([repository([["A", 0]])])).toEqual([]);
  });
});

describe("requestGitHubData", () => {
  it("posts the query with the login as a variable and the token in one header", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(normal));

    await expect(
      requestGitHubData({ username: "FritzDev", token: CREDENTIAL, fetchImpl }),
    ).resolves.toEqual(normal);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/graphql");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${CREDENTIAL}`);
    expect(JSON.parse(String(init.body))).toEqual({
      query: GITHUB_QUERY,
      variables: { login: "FritzDev" },
    });
    // The login is never spliced into the query text.
    expect(GITHUB_QUERY).not.toContain("FritzDev");
  });

  it.each([
    ["an empty name", ""],
    ["a name with a quote", 'a"b'],
    ["a name with a space", "a b"],
    ["a name starting with a hyphen", "-abc"],
    ["a name over 39 characters", "a".repeat(40)],
  ])("refuses %s before calling GitHub", async (_label, username) => {
    const fetchImpl = vi.fn();

    await expect(
      requestGitHubData({ username, token: CREDENTIAL, fetchImpl: fetchImpl as never }),
    ).rejects.toThrow(/username is not valid/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([401, 403, 404, 500, 502])("rejects HTTP status %i", async (status) => {
    const fetchImpl = vi.fn(async () => jsonResponse({ message: "no" }, status));

    await expect(
      requestGitHubData({ username: "FritzDev", token: CREDENTIAL, fetchImpl }),
    ).rejects.toThrow(`status ${status}`);
  });

  it("rejects a network failure without repeating its message", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError(`fetch failed for Bearer ${CREDENTIAL}`);
    });

    const error = await requestGitHubData({
      username: "FritzDev",
      token: CREDENTIAL,
      fetchImpl,
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GitHubDataError);
    expect((error as Error).message).toContain("TypeError");
    expect((error as Error).message).not.toContain(CREDENTIAL);
  });

  it("gives up on a GitHub that never answers", async () => {
    const fetchImpl = vi.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );

    await expect(
      requestGitHubData({
        username: "FritzDev",
        token: CREDENTIAL,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        timeoutMs: 20,
      }),
    ).rejects.toThrow(/TimeoutError/);
  });

  it("rejects an answer that is not JSON", async () => {
    const fetchImpl = vi.fn(async () => new Response("<html>oops</html>", { status: 200 }));

    await expect(
      requestGitHubData({ username: "FritzDev", token: CREDENTIAL, fetchImpl }),
    ).rejects.toThrow(/not JSON/);
  });
});
