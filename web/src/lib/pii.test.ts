import { describe, expect, it } from "vitest";
import { EMAIL_PATTERN, findPhoneNumber } from "./pii";

describe("EMAIL_PATTERN", () => {
  it("matches an email address", () => {
    expect("Write to francois@example.com.").toMatch(EMAIL_PATTERN);
    expect("you@company.com").toMatch(EMAIL_PATTERN);
  });

  it("does not match words or a bare domain", () => {
    expect("hello at example.com").not.toMatch(EMAIL_PATTERN);
    expect("version 1.2.3").not.toMatch(EMAIL_PATTERN);
  });
});

describe("findPhoneNumber", () => {
  it.each([
    "+33 6 12 34 56 78",
    "+1 (555) 123-4567",
    "0033 6 12 34 56 78",
    "06 12 34 56 78",
    "06.12.34.56.78",
    "06-12-34-56-78",
    "0612345678",
    "(555) 123-4567",
    "555-123-4567",
    "555.123.4567",
    "02 1234 5678",
  ])("matches %s", (value) => {
    expect(findPhoneNumber(value)).not.toBeNull();
  });

  it.each([
    "2019 2021 2023",
    "2019 2021 2023 2024",
    "2019-2021",
    "05.12.2026 10:30",
    "12 34 56 78",
    "Build 42, 3 projects, 7 years",
    "Node 24.15 or newer",
    "0x4be1c0ffee09af4be1c0ffee09af",
    "123456789",
  ])("does not match %s", (value) => {
    expect(findPhoneNumber(value)).toBeNull();
  });
});
