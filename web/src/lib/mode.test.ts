import { describe, expect, it } from "vitest";
import { isMode, MODES, nextMode } from "./mode";

describe("mode", () => {
  it("lists the two personalities", () => {
    expect(MODES).toEqual(["default", "terminal"]);
  });

  it("recognises only the two personalities", () => {
    expect(isMode("default")).toBe(true);
    expect(isMode("terminal")).toBe(true);
    expect(isMode("connected")).toBe(false);
    expect(isMode("")).toBe(false);
    expect(isMode(undefined)).toBe(false);
    expect(isMode(null)).toBe(false);
    expect(isMode(1)).toBe(false);
  });

  it("switches between the personalities", () => {
    expect(nextMode("default")).toBe("terminal");
    expect(nextMode("terminal")).toBe("default");
  });
});
