// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type {
  GitHubCalendarLevel,
  GitHubData,
  GitHubRepository,
  GitHubSummary,
} from "@/lib/github";
import { type GitHubCopy, GitHubSection, repositoryColumns } from "./github-section";

const copy: GitHubCopy = {
  number: "07",
  title: "Code host",
  command: "cd ~/code",
  viewProfile: "OPEN PROFILE",
  newTab: "(opens elsewhere)",
  mainLanguages: "LANGUAGE MIX",
  contributions: "YEAR OF CONTRIBUTIONS",
  calendarAlt: "CALENDAR DESCRIPTION",
  less: "FEWER",
  more: "MORE",
  repositories: "PROJECT CARDS",
  open: "VISIT REPOSITORY",
};

const calendar = Array.from({ length: 53 * 7 }, (_, index) => (index % 5) as GitHubCalendarLevel);

function repository(index: number, overrides: Partial<GitHubRepository> = {}): GitHubRepository {
  return {
    name: `repo-${index}`,
    description: null,
    language: index % 2 === 0 ? "Solidity" : "Go",
    stars: index,
    url: `https://github.com/FritzDev/repo-${index}`,
    ...overrides,
  };
}

function summary(repositories: GitHubRepository[], data: Partial<GitHubData> = {}): GitHubSummary {
  return {
    username: "FritzDev",
    profileUrl: "https://github.com/FritzDev",
    data: {
      calendar,
      languages: [
        { name: "Solidity", share: 60 },
        { name: "Go", share: 40 },
      ],
      repositories,
      ...data,
    },
  };
}

const unavailable: GitHubSummary = {
  username: "FritzDev",
  profileUrl: "https://github.com/FritzDev",
  data: null,
};

afterEach(cleanup);

describe("GitHubSection", () => {
  it("renders one section anchored at #github and labelled by its heading", () => {
    const { container } = render(<GitHubSection summary={summary([repository(1)])} {...copy} />);
    const section = container.querySelector("section#github");
    const heading = screen.getByRole("heading", { level: 2, name: new RegExp(copy.title) });

    expect(container.querySelectorAll("section#github")).toHaveLength(1);
    expect(heading.getAttribute("aria-label")).toBeNull();
    expect(section?.getAttribute("aria-labelledby")).toBe(heading.id);
  });

  it("takes the heading, command and number from its props", () => {
    const { container } = render(<GitHubSection summary={summary([repository(1)])} {...copy} />);
    const text = container.textContent ?? "";
    const command = container.querySelector(".tcmd");

    expect(text).toContain(copy.title);
    expect(text).toContain(copy.command);
    expect(text).toContain(copy.number);
    expect(command?.getAttribute("style")).toContain(`--n: ${copy.command.length}`);

    // The kit's English copy must not leak into the component.
    expect(text).not.toContain("Main languages");
    expect(text).not.toContain("cd ~/github");
  });

  it("renders the profile link and no sample label", () => {
    const { container } = render(<GitHubSection summary={summary([repository(1)])} {...copy} />);
    const profile = screen.getByRole("link", { name: new RegExp(copy.viewProfile) });

    expect(profile.getAttribute("href")).toBe("https://github.com/FritzDev");
    expect(profile.getAttribute("target")).toBe("_blank");
    expect(profile.getAttribute("rel")).toContain("noopener");
    expect(container.querySelector(".sample")).toBeNull();
  });

  it("keeps only the profile link when GitHub could not be read", () => {
    const { container } = render(<GitHubSection summary={unavailable} {...copy} />);
    const profile = screen.getByRole("link", { name: new RegExp(copy.viewProfile) });

    expect(profile.getAttribute("href")).toBe("https://github.com/FritzDev");
    expect(container.querySelector(".gh-prof b")?.textContent).toBe("FritzDev");
    // No number, calendar, card or sample label stands in for the missing data.
    expect(container.querySelector(".gh-row")).toBeNull();
    expect(container.querySelector(".lang-bar")).toBeNull();
    expect(container.querySelector(".cal")).toBeNull();
    expect(container.querySelector(".repos")).toBeNull();
    expect(container.querySelector(".sample")).toBeNull();
    expect(container.textContent).not.toContain(copy.mainLanguages);
    expect(container.textContent).not.toContain(copy.contributions);
    expect(container.textContent).not.toContain(copy.repositories);
  });

  it("leaves out the language panel and the cards when there are none", () => {
    const { container } = render(
      <GitHubSection summary={summary([], { languages: [] })} {...copy} />,
    );

    expect(container.querySelector(".lang-bar")).toBeNull();
    expect(container.querySelector(".cal")).not.toBeNull();
    expect(container.querySelector(".repos")).toBeNull();
    expect(container.textContent).not.toContain(copy.repositories);
  });

  it("renders the language bar and list with their shares", () => {
    const { container } = render(<GitHubSection summary={summary([repository(1)])} {...copy} />);
    const bar = Array.from(container.querySelectorAll(".lang-bar i"));
    const items = Array.from(container.querySelectorAll(".lang-list li"));

    expect(bar).toHaveLength(2);
    expect(bar[0]?.getAttribute("style")).toContain("width: 60%");
    expect(bar[1]?.getAttribute("style")).toContain("width: 40%");
    expect(items.map((item) => item.textContent)).toEqual(["Solidity60%", "Go40%"]);
    expect(container.querySelector(".lang-bar")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("renders 53 weeks × 7 days with all five levels and their week index", () => {
    const { container } = render(<GitHubSection summary={summary([repository(1)])} {...copy} />);
    const cells = Array.from(container.querySelectorAll(".cal span"));

    expect(cells).toHaveLength(53 * 7);
    for (const level of [0, 1, 2, 3, 4]) {
      expect(cells.some((cell) => cell.classList.contains(`l${level}`))).toBe(true);
    }
    expect(cells[0]?.getAttribute("style")).toContain("--w: 0");
    expect(cells[6]?.getAttribute("style")).toContain("--w: 0");
    expect(cells[7]?.getAttribute("style")).toContain("--w: 1");
    expect(cells[370]?.getAttribute("style")).toContain("--w: 52");

    const calendarRegion = container.querySelector(".cal-scroll");
    expect(calendarRegion?.tagName).toBe("SECTION");
    expect(calendarRegion?.getAttribute("aria-label")).toBe(copy.calendarAlt);
    expect(calendarRegion?.getAttribute("tabindex")).toBe("0");
  });

  it("gives a repository outside the main languages a neutral swatch", () => {
    const repositories = [repository(1, { language: "Rust" })];
    const { container } = render(<GitHubSection summary={summary(repositories)} {...copy} />);
    const swatch = container.querySelector(".repo-f .lg .sw");

    expect(swatch?.getAttribute("style")).toContain("background: var(--color-muted)");
    expect(swatch?.getAttribute("style")).not.toContain("var(--lang-");
  });

  it.each([
    [2, 2],
    [3, 3],
    [4, 2],
    [5, 3],
    [6, 3],
  ])("renders %i repositories in %i columns", (count, expected) => {
    const repositories = Array.from({ length: count }, (_, index) => repository(index));
    const { container } = render(<GitHubSection summary={summary(repositories)} {...copy} />);
    const grid = container.querySelector(".repos");

    expect(repositoryColumns(count)).toBe(expected);
    expect(container.querySelectorAll(".repo")).toHaveLength(count);
    expect(grid?.getAttribute("data-columns")).toBe(String(expected));
    expect(grid?.getAttribute("style")).toContain(`--repo-cols: ${expected}`);
  });

  it("renders each repository as a link, with a description only when GitHub has one", () => {
    const repositories = [
      repository(1, { name: "PepperFighter", language: "Solidity", stars: 3 }),
      repository(2, {
        name: "etoile-gym",
        language: "TypeScript",
        stars: 1,
        description: "A real GitHub description.",
      }),
    ];
    const { container } = render(<GitHubSection summary={summary(repositories)} {...copy} />);
    const cards = Array.from(container.querySelectorAll(".repo"));

    expect(cards).toHaveLength(2);
    expect(cards[0]?.getAttribute("href")).toBe("https://github.com/FritzDev/repo-1");
    expect(cards[0]?.getAttribute("target")).toBe("_blank");
    expect(cards[0]?.getAttribute("rel")).toContain("noopener");

    expect(cards[0]?.querySelector(".repo-desc")).toBeNull();
    expect(cards[1]?.querySelector(".repo-desc")?.textContent).toBe("A real GitHub description.");

    expect(cards[0]?.textContent).toContain("Solidity");
    expect(cards[0]?.textContent).toContain("3");
    expect(cards[0]?.textContent).toContain(copy.open);
    expect(cards[0]?.textContent).toContain(copy.newTab);
  });

  it("shows no language mark for a repository GitHub detects none for", () => {
    const repositories = [repository(1, { language: null })];
    const { container } = render(<GitHubSection summary={summary(repositories)} {...copy} />);

    expect(container.querySelector(".repo")).not.toBeNull();
    expect(container.querySelector(".repo-f .lg")).toBeNull();
  });

  it("renders no email address or phone number", () => {
    const { container } = render(<GitHubSection summary={summary([repository(1)])} {...copy} />);
    const text = container.textContent ?? "";

    expect(text).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    expect(text).not.toMatch(/(?:\+?\d[\s().-]?){9,}\d/);
  });
});
