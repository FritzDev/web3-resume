import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EnvValidationError } from "@/lib/env";
import { GitHubDataError } from "@/lib/github-data";
import {
  buildGitHubSummary,
  GITHUB_FAILURE_RETRY_MS,
  getGitHubSummary,
  githubCacheKey,
  loadGitHubData,
  loadWithFailureMemory,
} from "@/lib/github-live";
import normal from "./github-fixtures/normal.json";

const CREDENTIAL = "fixture-credential";
const FIXTURE = fileURLToPath(new URL("./github-fixtures/normal.json", import.meta.url));
const MISSING = fileURLToPath(new URL("./github-fixtures/missing.json", import.meta.url));

describe("loadGitHubData", () => {
  it("fetches from GitHub with the token", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(normal), { status: 200 }));

    const data = await loadGitHubData({
      username: "FritzDev",
      config: { token: CREDENTIAL, fixtureFile: undefined },
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(data.repositories).toHaveLength(4);
  });

  it("does not call GitHub when the token is missing", async () => {
    const fetchImpl = vi.fn();

    await expect(
      loadGitHubData({
        username: "FritzDev",
        config: { token: undefined, fixtureFile: undefined },
        fetchImpl: fetchImpl as never,
      }),
    ).rejects.toThrow(/GITHUB_TOKEN is not set/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reads the recorded response instead of the network when a fixture file is set", async () => {
    const fetchImpl = vi.fn();

    const data = await loadGitHubData({
      username: "FritzDev",
      config: { token: undefined, fixtureFile: FIXTURE },
      fetchImpl: fetchImpl as never,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(data.repositories[0]?.name).toBe("PepperFighter");
  });

  it("rejects a fixture file that is missing", async () => {
    await expect(
      loadGitHubData({
        username: "FritzDev",
        config: { token: undefined, fixtureFile: MISSING },
      }),
    ).rejects.toThrow(/fixture file could not be read/);
  });

  it("rejects a GitHub failure", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 502 }));

    await expect(
      loadGitHubData({
        username: "FritzDev",
        config: { token: CREDENTIAL, fixtureFile: undefined },
        fetchImpl,
      }),
    ).rejects.toThrow(GitHubDataError);
  });
});

describe("buildGitHubSummary", () => {
  it("carries the data and the profile link when GitHub answered", async () => {
    const warn = vi.fn();
    const data = { calendar: [], languages: [], repositories: [] };

    const summary = await buildGitHubSummary("FritzDev", async () => data, warn);

    expect(summary).toEqual({
      username: "FritzDev",
      profileUrl: "https://github.com/FritzDev",
      data,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("keeps the profile link and no data when GitHub failed", async () => {
    const warn = vi.fn();

    const summary = await buildGitHubSummary(
      "FritzDev",
      async () => {
        throw new GitHubDataError("GitHub answered with status 502");
      },
      warn,
    );

    expect(summary).toEqual({
      username: "FritzDev",
      profileUrl: "https://github.com/FritzDev",
      data: null,
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("status 502"));
  });

  it("never prints the text of an unexpected error", async () => {
    const warn = vi.fn();

    const summary = await buildGitHubSummary(
      "FritzDev",
      async () => {
        throw new Error(`boom with Bearer ${CREDENTIAL}`);
      },
      warn,
    );

    expect(summary.data).toBeNull();
    expect(JSON.stringify(warn.mock.calls)).not.toContain(CREDENTIAL);
  });
});

describe("githubCacheKey", () => {
  const live = { token: CREDENTIAL, fixtureFile: undefined };

  it("changes with the source of the data", () => {
    const fixture = { token: undefined, fixtureFile: FIXTURE };

    expect(githubCacheKey("FritzDev", live)).not.toEqual(githubCacheKey("FritzDev", fixture));
    expect(githubCacheKey("FritzDev", fixture)).not.toEqual(
      githubCacheKey("FritzDev", { token: undefined, fixtureFile: MISSING }),
    );
  });

  it("changes with the repository configuration and the username", () => {
    const base = { hide: [], order: [], max: 4 };

    expect(githubCacheKey("FritzDev", live, base)).not.toEqual(
      githubCacheKey("FritzDev", live, { ...base, max: 3 }),
    );
    expect(githubCacheKey("FritzDev", live, base)).not.toEqual(
      githubCacheKey("FritzDev", live, { ...base, hide: ["old"] }),
    );
    expect(githubCacheKey("FritzDev", live, base)).not.toEqual(githubCacheKey("Other", live, base));
  });

  it("does not contain the token", () => {
    expect(JSON.stringify(githubCacheKey("FritzDev", live))).not.toContain(CREDENTIAL);
  });
});

describe("loadWithFailureMemory", () => {
  it("asks once per window after a failure, then again", async () => {
    const store = new Map<string, number>();
    let clock = 1_000;
    const load = vi.fn(async () => {
      throw new GitHubDataError("GitHub answered with status 502");
    });

    await expect(loadWithFailureMemory("k", load, () => clock, store)).rejects.toThrow(/502/);
    clock += GITHUB_FAILURE_RETRY_MS - 1;
    await expect(loadWithFailureMemory("k", load, () => clock, store)).rejects.toThrow(
      /not asking again/,
    );
    expect(load).toHaveBeenCalledOnce();

    clock += 1;
    await expect(loadWithFailureMemory("k", load, () => clock, store)).rejects.toThrow(/502/);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("forgets the failure once GitHub answers", async () => {
    const store = new Map<string, number>([["k", 0]]);

    await expect(
      loadWithFailureMemory(
        "k",
        async () => "ok",
        () => 10,
        store,
      ),
    ).resolves.toBe("ok");
    expect(store.has("k")).toBe(false);
  });
});

describe("getGitHubSummary", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("fails loudly, naming the variable, when a fixture file is set on Vercel production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("GITHUB_FIXTURE_FILE", FIXTURE);

    const rejection = await getGitHubSummary("FritzDev").catch((error: unknown) => error);

    expect(rejection).toBeInstanceOf(EnvValidationError);
    expect((rejection as EnvValidationError).issues.map((issue) => issue.variable)).toEqual([
      "GITHUB_FIXTURE_FILE",
    ]);
  });
});
