// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LINKEDIN_URL } from "@/lib/links";
import { Hero, type HeroCopy } from "./hero";

const copy: HeroCopy = {
  name: "Test Name",
  role: "Test Role",
  pitch: "A pitch that comes from the message files.",
  location: "Test Location",
  locationLabel: "Location:",
  contact: "Contact label",
  newTab: "(new tab)",
  linkedin: "Test Network",
  photoAlt: "Sharp portrait alt",
  photoAltPx: "Pixel portrait alt",
  comment: "read-only comment",
  commands: {
    whoami: "whoami",
    role: "cat role.txt",
    about: "cat sentinel.md",
    location: "echo $LOCATION",
  },
  portrait: {
    file: "sentinel.png",
    size: "10 × 10 px",
  },
};

afterEach(cleanup);

describe("Hero", () => {
  it("renders one hero section anchored at #top with both layouts", () => {
    const { container } = render(<Hero copy={copy} />);

    expect(container.querySelectorAll("section#top")).toHaveLength(1);
    expect(container.querySelectorAll("h1")).toHaveLength(2);
    expect(container.querySelector(".hero-default")).not.toBeNull();
    expect(container.querySelector(".hero-terminal")).not.toBeNull();
  });

  it("takes every visible string from the copy", () => {
    const { container } = render(<Hero copy={copy} />);
    const text = container.textContent ?? "";

    for (const value of [
      copy.name,
      copy.role,
      copy.pitch,
      copy.location,
      copy.contact,
      copy.newTab,
      copy.linkedin,
      copy.comment,
      copy.commands.whoami,
      copy.commands.role,
      copy.commands.about,
      copy.commands.location,
      copy.portrait.file,
      copy.portrait.size,
    ]) {
      expect(text).toContain(value);
    }

    // The kit's English location must not leak into a component.
    expect(text).not.toContain("France");
  });

  it("points Contact at #contact and LinkedIn at a new tab", () => {
    const { container } = render(<Hero copy={copy} />);

    const contactLinks = container.querySelectorAll('a[href="#contact"]');
    expect(contactLinks).toHaveLength(2);

    const linkedinLinks = Array.from(container.querySelectorAll(`a[href="${LINKEDIN_URL}"]`));
    expect(linkedinLinks).toHaveLength(2);

    for (const link of linkedinLinks) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.textContent).toContain(copy.newTab);
    }

    for (const link of contactLinks) {
      expect(link.getAttribute("target")).toBeNull();
    }
  });

  it("gives the sharp portrait its alt text and hides the decorative layers", () => {
    const { container } = render(<Hero copy={copy} />);

    const defaultImage = container.querySelector(".photo img");
    expect(defaultImage?.getAttribute("alt")).toBe(copy.photoAlt);

    const pixelImage = container.querySelector(".t-img .l-px");
    expect(pixelImage?.getAttribute("alt")).toBe(copy.photoAltPx);
    expect(pixelImage?.getAttribute("aria-hidden")).toBeNull();

    for (const selector of [".t-img .l-mid", ".t-img .l-sharp"]) {
      const layer = container.querySelector(selector);
      expect(layer?.getAttribute("alt")).toBe("");
      expect(layer?.getAttribute("aria-hidden")).toBe("true");
    }

    expect(container.querySelector(".t-bar")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("renders the prompt markers as decoration only", () => {
    const { container } = render(<Hero copy={copy} />);

    const prompts = Array.from(container.querySelectorAll(".cmd .ps"));
    expect(prompts).toHaveLength(4);

    for (const prompt of prompts) {
      expect(prompt.getAttribute("aria-hidden")).toBe("true");
      expect(prompt.textContent).toBe("$");
    }
  });

  it("renders no email address or phone number", () => {
    const { container } = render(<Hero copy={copy} />);
    const text = container.textContent ?? "";

    expect(text).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    expect(text).not.toMatch(/(?:\+?\d[\s().-]?){9,}\d/);
  });

  it("uses real links for the two calls to action", () => {
    render(<Hero copy={copy} />);

    const heroLinks = screen.getAllByRole("link");

    expect(heroLinks).toHaveLength(4);
    for (const link of heroLinks) {
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBeTruthy();
    }
  });
});
