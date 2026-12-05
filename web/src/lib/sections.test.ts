import { describe, expect, it } from "vitest";
import { activeSectionId, sectionIdFromHref } from "./sections";

const POSITIONS = [
  { id: "experience", top: -800 },
  { id: "expertise", top: -200 },
  { id: "github", top: 120 },
  { id: "education", top: 900 },
  { id: "proof-of-visit", top: 1600 },
  { id: "contact", top: 2300 },
];

describe("sectionIdFromHref", () => {
  it("strips the anchor marker of the kit's nav links", () => {
    expect(sectionIdFromHref("#proof-of-visit")).toBe("proof-of-visit");
  });

  it("keeps an id that has no marker", () => {
    expect(sectionIdFromHref("contact")).toBe("contact");
  });
});

describe("activeSectionId", () => {
  it("returns no section while the reading line is above the first one", () => {
    expect(activeSectionId(POSITIONS, -900)).toBeNull();
  });

  it("returns the last section whose top is above the reading line", () => {
    expect(activeSectionId(POSITIONS, 0)).toBe("expertise");
    expect(activeSectionId(POSITIONS, 120)).toBe("github");
    expect(activeSectionId(POSITIONS, 500)).toBe("github");
    expect(activeSectionId(POSITIONS, 1000)).toBe("education");
  });

  it("keeps the last section once the reading line reaches the page bottom", () => {
    expect(activeSectionId(POSITIONS, 5000)).toBe("contact");
  });

  it("highlights the last section at the page bottom, below the reading line", () => {
    expect(activeSectionId(POSITIONS, 268)).toBe("github");
    expect(activeSectionId(POSITIONS, 268, true)).toBe("contact");
    expect(activeSectionId([], 268, true)).toBeNull();
  });

  it("ignores sections that are not mounted yet", () => {
    expect(activeSectionId([{ id: "experience", top: -10 }], 100)).toBe("experience");
    expect(activeSectionId([], 100)).toBeNull();
  });
});
