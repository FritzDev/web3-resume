// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EMAIL_PATTERN, findPhoneNumber } from "@/lib/pii";
import { LegalDocument, type LegalDocumentCopy } from "./legal-document";

const copy: LegalDocumentCopy = {
  title: "Sentinel title",
  command: "cat ~/sentinel.md",
  lede: "Sentinel lede",
  updatedLabel: "Sentinel updated",
  updated: "1 January 2030",
  newTab: "Sentinel new tab",
  back: { label: "Sentinel back", href: "/en" },
  sections: [
    {
      id: "first",
      title: "Sentinel first section",
      paragraphs: ["Sentinel paragraph one", "Sentinel paragraph two"],
      items: ["Sentinel item one", "Sentinel item two"],
    },
    {
      id: "second",
      title: "Sentinel second section",
      fields: [
        { label: "Sentinel plain label", value: "Sentinel plain value" },
        { label: "Sentinel local label", value: "Sentinel local value", href: "/en#contact" },
        {
          label: "Sentinel external label",
          value: "Sentinel external value",
          href: "https://example.test",
          external: true,
        },
      ],
      link: { label: "Sentinel pointer", href: "/en/privacy" },
    },
  ],
};

afterEach(cleanup);

describe("LegalDocument", () => {
  it("renders one main with the title as its only h1 and each section as a labelled region", () => {
    render(<LegalDocument copy={copy} />);

    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // Both personalities' headings are in the DOM; CSS shows one. The name holds both.
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(copy.title);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(copy.command);

    for (const section of copy.sections) {
      const region = screen.getByRole("region", { name: section.title });
      expect(within(region).getByRole("heading", { level: 2 }).textContent).toBe(section.title);
    }
  });

  it("renders the date, the lede, the paragraphs and the items from the copy", () => {
    render(<LegalDocument copy={copy} />);

    expect(screen.getByText("Sentinel updated: 1 January 2030")).toBeTruthy();
    expect(screen.getByText(copy.lede)).toBeTruthy();
    expect(screen.getByText("Sentinel paragraph two")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Sentinel item one",
      "Sentinel item two",
    ]);
  });

  it("renders fields as a definition list and links only the ones with an href", () => {
    render(<LegalDocument copy={copy} />);

    expect(screen.getByText("Sentinel plain value").closest("a")).toBeNull();

    const local = screen.getByRole("link", { name: "Sentinel local value" });
    expect(local.getAttribute("href")).toBe("/en#contact");
    expect(local.getAttribute("target")).toBeNull();

    const external = screen.getByRole("link", { name: /Sentinel external value/ });
    expect(external.getAttribute("href")).toBe("https://example.test");
    expect(external.getAttribute("target")).toBe("_blank");
    expect(external.getAttribute("rel")).toBe("noopener noreferrer");
    expect(external.querySelector(".sr-only")?.textContent).toBe(` ${copy.newTab}`);
  });

  it("links back to the resume and to the section's pointer as 44 px block links", () => {
    render(<LegalDocument copy={copy} />);

    const back = screen.getByRole("link", { name: /Sentinel back/ });
    expect(back.getAttribute("href")).toBe("/en");
    expect(back.className).toContain("doc-link-block");

    const pointer = screen.getByRole("link", { name: "Sentinel pointer" });
    expect(pointer.getAttribute("href")).toBe("/en/privacy");
    expect(pointer.className).toContain("doc-link-block");
  });

  it("renders no email address or phone number", () => {
    const { container } = render(<LegalDocument copy={copy} />);
    const text = container.textContent ?? "";

    expect(text).not.toMatch(EMAIL_PATTERN);
    expect(findPhoneNumber(text)).toBeNull();
  });
});
