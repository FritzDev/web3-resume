// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { getResumeContent } from "@/content";
import { routing } from "@/i18n/routing";
import { ExperienceSection } from "./experience-section";

const companies = [
  {
    company: "Acme",
    meta: "Paris · 2020 – Present",
    roles: [
      {
        title: "Staff Engineer",
        period: "2022 – Present",
        bullets: ["Shipped the thing.", "Taught the team."],
      },
      { title: "Engineer", period: "", bullets: ["Learned the craft."] },
    ],
  },
  {
    company: "Beta",
    meta: "Remote · 2019",
    roles: [{ title: "Developer", period: "", bullets: ["Wrote the API."] }],
  },
];

const copy = { number: "07", title: "Career", command: "cd ~/career" };

afterEach(cleanup);

describe("ExperienceSection", () => {
  it("renders one section anchored at #experience and labelled by its heading", () => {
    const { container } = render(<ExperienceSection companies={companies} {...copy} />);
    const section = container.querySelector("section#experience");
    // No aria-label: the name follows the visible span, whichever personality shows it.
    const heading = screen.getByRole("heading", { level: 2, name: new RegExp(copy.title) });

    expect(container.querySelectorAll("section#experience")).toHaveLength(1);
    expect(heading.getAttribute("aria-label")).toBeNull();
    expect(section?.getAttribute("aria-labelledby")).toBe(heading.id);
  });

  it("takes the heading, command and every role from its props", () => {
    const { container } = render(<ExperienceSection companies={companies} {...copy} />);
    const text = container.textContent ?? "";
    const command = container.querySelector(".tcmd");

    expect(text).toContain(copy.title);
    expect(text).toContain(copy.command);
    expect(text).toContain(copy.number);
    expect(command?.getAttribute("style")).toContain(`--n: ${copy.command.length}`);

    // The kit's English headings must not leak into a component.
    expect(text).not.toContain("Experience");
    expect(text).not.toContain("cd ~/experience");
  });

  it("renders every company, role, period and bullet in order", () => {
    const { container } = render(<ExperienceSection companies={companies} {...copy} />);
    const articles = Array.from(container.querySelectorAll(".xp-co"));

    expect(articles).toHaveLength(2);
    expect(articles[0]?.querySelector("h3")?.textContent).toBe("Acme");
    expect(articles[1]?.querySelector("h3")?.textContent).toBe("Beta");

    expect(articles[0]?.querySelectorAll(".xp-role")).toHaveLength(2);
    expect(articles[1]?.querySelectorAll(".xp-role")).toHaveLength(1);

    const roles = Array.from(container.querySelectorAll(".xp-role"));
    expect(roles.map((role) => role.querySelector("h4")?.textContent)).toEqual([
      "Staff Engineer",
      "Engineer",
      "Developer",
    ]);

    // An absent period is omitted, not rendered as an empty line.
    expect(container.querySelectorAll(".xp-period")).toHaveLength(1);
    expect(container.querySelector(".xp-period")?.textContent).toBe("2022 – Present");

    const bullets = Array.from(container.querySelectorAll(".bul li"));
    expect(bullets.map((bullet) => bullet.textContent)).toEqual([
      "Shipped the thing.",
      "Taught the team.",
      "Learned the craft.",
      "Wrote the API.",
    ]);
  });

  it.each(routing.locales)("renders the kit's %s experience without adding to it", (locale) => {
    const content = getResumeContent(locale);
    const { container } = render(
      <ExperienceSection
        companies={content.experience}
        number="01"
        title="Heading"
        command="cd ~/experience"
      />,
    );

    expect(container.querySelectorAll(".xp-co")).toHaveLength(content.experience.length);
    expect(container.querySelectorAll(".xp-role")).toHaveLength(
      content.experience.flatMap((company) => company.roles).length,
    );

    for (const company of content.experience) {
      const article = within(container).getByText(company.company).closest(".xp-co");
      expect(article).not.toBeNull();
      expect(article?.textContent).toContain(company.meta);

      for (const role of company.roles) {
        expect(article?.textContent).toContain(role.title);
        if (role.period !== "") {
          expect(article?.textContent).toContain(role.period);
        }
        for (const bullet of role.bullets) {
          expect(article?.textContent).toContain(bullet);
        }
      }
    }
  });

  it("marks the travelling head and prompt as decoration", () => {
    const { container } = render(<ExperienceSection companies={companies} {...copy} />);

    expect(container.querySelector(".xp-now")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".sec-n")?.getAttribute("aria-hidden")).toBe("true");
    expect(
      container
        .querySelector(".tcmd")
        ?.parentElement?.querySelector(".ps")
        ?.getAttribute("aria-hidden"),
    ).toBe("true");
    expect(container.querySelector(".caret")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("renders no email address or phone number", () => {
    const { container } = render(<ExperienceSection companies={companies} {...copy} />);
    const text = container.textContent ?? "";

    expect(text).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    expect(text).not.toMatch(/(?:\+?\d[\s().-]?){9,}\d/);
  });
});
