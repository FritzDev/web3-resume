// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Education, type EducationCopy } from "./education";
import { Expertise, type ExpertiseCopy } from "./expertise";
import { SectionHeading } from "./section-heading";

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

const expertiseCopy: ExpertiseCopy = {
  heading: {
    id: "h-expertise",
    number: "02",
    title: "Sentinel expertise title",
    command: "cd ~/sentinel",
  },
  groups: [
    { name: "Sentinel group one", items: ["Sentinel skill A", "Sentinel skill B"] },
    { name: "Sentinel group two", items: ["Sentinel skill C"] },
    { name: "Sentinel group three", items: ["Sentinel skill D"] },
  ],
};

const educationCopy: EducationCopy = {
  heading: {
    id: "h-education",
    number: "04",
    title: "Sentinel education title",
    command: "cd ~/formation",
  },
  labels: {
    education: "Sentinel education label",
    languages: "Sentinel languages label",
    interests: "Sentinel interests label",
  },
  education: [{ a: "Sentinel degree", b: "Sentinel school" }],
  languages: [{ a: "Sentinel language", b: "Sentinel level" }],
  interests: [{ a: "Sentinel interest", b: "Sentinel detail" }],
};

afterEach(cleanup);

describe("SectionHeading", () => {
  it("renders both personalities and the typed command length", () => {
    const { container } = render(<SectionHeading {...expertiseCopy.heading} />);

    expect(container.querySelector(".sec-n")?.textContent).toBe("02");
    // The section number is decoration; the heading carries the name.
    expect(container.querySelector(".sec-n")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector("h2")?.id).toBe("h-expertise");
    expect(container.querySelector(".sec-h h2 .d-only")?.textContent).toBe(
      "Sentinel expertise title",
    );

    const command = container.querySelector(".tcmd") as HTMLElement | null;
    expect(command?.textContent).toBe("cd ~/sentinel");
    expect(command?.style.getPropertyValue("--n")).toBe("13");
    expect(command?.style.animationTimingFunction).toMatch(/^steps\(13(?:, end)?\)$/);

    const prompt = container.querySelector(".t-only .ps");
    expect(prompt?.textContent).toBe("$");
    expect(prompt?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".caret-sm")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("Expertise", () => {
  it("anchors the section at #expertise and labels it with the heading", () => {
    const { container } = render(<Expertise {...expertiseCopy} />);
    const section = container.querySelector("section#expertise");

    expect(section).not.toBeNull();
    expect(section?.getAttribute("aria-labelledby")).toBe("h-expertise");
  });

  it("renders every group and tag from the copy, and no other wording", () => {
    const { container } = render(<Expertise {...expertiseCopy} />);
    const text = container.textContent ?? "";

    for (const group of expertiseCopy.groups) {
      expect(screen.getByRole("heading", { level: 3, name: group.name })).toBeTruthy();
      for (const item of group.items) {
        expect(text).toContain(item);
      }
    }

    expect(container.querySelectorAll(".skill")).toHaveLength(3);
    expect(container.querySelectorAll(".tags li")).toHaveLength(4);
    expect(text).not.toContain("Technical expertise");
    expect(text).not.toContain("Blockchain & Web3");
  });

  it("keeps the tags in a real list", () => {
    render(<Expertise {...expertiseCopy} />);

    expect(screen.getAllByRole("list")).toHaveLength(3);
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
  });
});

describe("Education", () => {
  it("anchors the section at #education and labels it with the heading", () => {
    const { container } = render(<Education {...educationCopy} />);
    const section = container.querySelector("section#education");

    expect(section).not.toBeNull();
    expect(section?.getAttribute("aria-labelledby")).toBe("h-education");
  });

  it("renders the three labelled columns from the copy", () => {
    const { container } = render(<Education {...educationCopy} />);
    const text = container.textContent ?? "";

    expect(
      screen.getByRole("heading", { level: 3, name: educationCopy.labels.education }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 3, name: educationCopy.labels.languages }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 3, name: educationCopy.labels.interests }),
    ).toBeTruthy();

    for (const pair of [
      ...educationCopy.education,
      ...educationCopy.languages,
      ...educationCopy.interests,
    ]) {
      expect(text).toContain(pair.a);
      expect(text).toContain(pair.b);
    }

    expect(container.querySelectorAll(".trio > div")).toHaveLength(3);
    expect(container.querySelectorAll(".plain li")).toHaveLength(3);
    expect(text).not.toContain("Education, languages & interests");
  });

  it("renders no email address or phone number", () => {
    const { container } = render(<Education {...educationCopy} />);
    const text = container.textContent ?? "";

    expect(text).not.toMatch(EMAIL_PATTERN);
    expect(text).not.toMatch(PHONE_PATTERN);
  });
});
