import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { GitHubDataError } from "@/lib/github-data";
import { buildGitHubSummary, loadGitHubData } from "@/lib/github-live";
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
