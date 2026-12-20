// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LINKEDIN_URL } from "@/lib/links";
import { type FooterCopy, SiteFooter } from "./site-footer";

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

const copy: FooterCopy = {
  name: "Sentinel name",
  role: "Sentinel role",
  location: "Sentinel location",
  linkedin: "Sentinel LinkedIn",
  newTab: "Sentinel new tab",
  privacyHeading: "Sentinel privacy heading",
  privacy: "Sentinel privacy note",
  linksLabel: "Sentinel links label",
  privacyLink: { label: "Sentinel privacy link", href: "/en/privacy" },
  legalLink: { label: "Sentinel legal link", href: "/en/legal" },
  copyright: "Sentinel copyright",
  legal: "Portions © 2025 Reown, Inc. All Rights Reserved",
};

afterEach(cleanup);

describe("SiteFooter", () => {
  it("renders the identity, privacy note and both legal lines from the copy", () => {
    render(<SiteFooter copy={copy} />);

    expect(screen.getByText(copy.name)).toBeTruthy();
    expect(screen.getByText(`${copy.role} · ${copy.location}`)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: copy.privacyHeading })).toBeTruthy();
    expect(screen.getByText(copy.privacy)).toBeTruthy();
    expect(screen.getByText(copy.copyright)).toBeTruthy();
    expect(screen.getByText(copy.legal)).toBeTruthy();
  });

  it("links to LinkedIn in a new tab and names that in the accessible text", () => {
    render(<SiteFooter copy={copy} />);
    const link = screen.getByRole("link", { name: /Sentinel LinkedIn/ });

    expect(link.getAttribute("href")).toBe(LINKEDIN_URL);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.querySelector(".sr-only")?.textContent).toBe(` ${copy.newTab}`);
  });

  it("links to the privacy policy and the legal notice in a labelled navigation", () => {
    render(<SiteFooter copy={copy} />);
    const nav = screen.getByRole("navigation", { name: copy.linksLabel });

    expect(
      within(nav).getByRole("link", { name: copy.privacyLink.label }).getAttribute("href"),
    ).toBe(copy.privacyLink.href);
    expect(within(nav).getByRole("link", { name: copy.legalLink.label }).getAttribute("href")).toBe(
      copy.legalLink.href,
    );
  });

  it("renders no email address or phone number", () => {
    const { container } = render(<SiteFooter copy={copy} />);
    const text = container.textContent ?? "";

    expect(text).not.toMatch(EMAIL_PATTERN);
    expect(text).not.toMatch(PHONE_PATTERN);
  });
});
