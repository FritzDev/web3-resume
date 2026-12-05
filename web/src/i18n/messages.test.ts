import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import fr from "../../messages/fr.json";
import siteEn from "../../messages/site/en.json";
import siteFr from "../../messages/site/fr.json";

type Leaf = { path: string; kind: string };

/**
 * Flatten a message tree to `path`/`typeof value` leaves. Arrays keep their
 * indexes so a missing or extra item in one language shows up as a key.
 */
function leaves(value: unknown, path = ""): Leaf[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => leaves(item, `${path}[${index}]`));
  }
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) =>
      leaves(child, path === "" ? key : `${path}.${key}`),
    );
  }
  return [{ path, kind: typeof value }];
}

function sortedLeaves(value: unknown): Leaf[] {
  return leaves(value).sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind));
}

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){9,}\d/;

describe("message files", () => {
  it("keeps the same keys in English and French", () => {
    expect(sortedLeaves(fr)).toEqual(sortedLeaves(en));
  });

  it("keeps the same site copy keys in English and French", () => {
    expect(sortedLeaves(siteFr)).toEqual(sortedLeaves(siteEn));
  });

  it.each(["en", "fr"] as const)("reserves the site namespace in the kit's %s.json", (locale) => {
    // `getMessagesForLocale` spreads the kit's catalog and then sets `site`, which would
    // silently replace kit copy that gained a top-level `site` key.
    expect(Object.keys(locale === "en" ? en : fr)).not.toContain("site");
  });

  it.each(["en", "fr"] as const)("copies the kit's %s.json verbatim", (locale) => {
    const messageFile = readFileSync(
      new URL(`../../messages/${locale}.json`, import.meta.url),
      "utf8",
    );
    const kitFile = readFileSync(
      new URL(`../../../design-kit/content/${locale}.json`, import.meta.url),
      "utf8",
    );

    expect(
      messageFile,
      `web/messages/${locale}.json must stay a verbatim copy of design-kit/content/${locale}.json`,
    ).toBe(kitFile);
  });

  it("never contains a personal email address or phone number", () => {
    const siteCopy = JSON.stringify({ siteEn, siteFr });

    expect(siteCopy).not.toMatch(EMAIL_PATTERN);
    expect(siteCopy).not.toMatch(PHONE_PATTERN);
  });

  it("keeps the Reown licence notice verbatim in both languages", () => {
    const notice = "Portions © 2025 Reown, Inc. All Rights Reserved";

    expect(siteEn.legal).toBe(notice);
    expect(siteFr.legal).toBe(notice);
  });
});
