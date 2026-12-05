import { describe, expect, it } from "vitest";
import { activeSectionId, isAtPageBottom, isInViewport, sectionIdFromHref } from "./sections";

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

describe("isInViewport", () => {
  it("accepts a section that overlaps the viewport", () => {
    expect(isInViewport({ top: 0, bottom: 560 }, 800)).toBe(true);
    expect(isInViewport({ top: -400, bottom: 40 }, 800)).toBe(true);
    expect(isInViewport({ top: 700, bottom: 900 }, 800)).toBe(true);
  });

  it("rejects a section scrolled past or still below", () => {
    expect(isInViewport({ top: -600, bottom: 0 }, 800)).toBe(false);
    expect(isInViewport({ top: 800, bottom: 1400 }, 800)).toBe(false);
  });
});

describe("isAtPageBottom", () => {
  it("is true only at the end of a page taller than the viewport", () => {
    expect(isAtPageBottom(3439, 800, 4239)).toBe(true);
    expect(isAtPageBottom(1953, 800, 4239)).toBe(false);
    expect(isAtPageBottom(0, 800, 800)).toBe(false);
    expect(isAtPageBottom(0, 800, 600)).toBe(false);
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
    expect(activeSectionId(POSITIONS, 268, { atBottom: true })).toBe("contact");
    expect(activeSectionId([], 268, { atBottom: true })).toBeNull();
  });

  it("prefers the followed anchor when two short sections share the page bottom", () => {
    expect(activeSectionId(POSITIONS, 268, { anchor: "proof-of-visit", atBottom: true })).toBe(
      "proof-of-visit",
    );
    // Without the page bottom, the reading line still decides.
    expect(activeSectionId(POSITIONS, 268, { anchor: "proof-of-visit" })).toBe("github");
  });

  it("ignores an anchor that is not mounted", () => {
    expect(activeSectionId(POSITIONS, 268, { anchor: "contact", atBottom: true })).toBe("contact");
    expect(activeSectionId(POSITIONS, 268, { anchor: "missing", atBottom: true })).toBe("contact");
    expect(activeSectionId(POSITIONS, 268, { anchor: null, atBottom: true })).toBe("contact");
  });

  it("ignores sections that are not mounted yet", () => {
    expect(activeSectionId([{ id: "experience", top: -10 }], 100)).toBe("experience");
    expect(activeSectionId([], 100)).toBeNull();
  });
});
