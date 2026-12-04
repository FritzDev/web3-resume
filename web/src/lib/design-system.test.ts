import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../", import.meta.url));
const GLOBALS_CSS = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const FONTS_TS = readFileSync(new URL("../app/fonts.ts", import.meta.url), "utf8");

// #rgb, #rgba, #rrggbb or #rrggbbaa. Colours belong in tokens, not in components.
const HEX_COLOUR = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;

    if (entry.isDirectory()) {
      return sourceFiles(path);
    }

    if (!/\.(ts|tsx)$/.test(entry.name) || /\.test\.(ts|tsx)$/.test(entry.name)) {
      return [];
    }

    return [path];
  });
}

function declaredValue(css: string, name: string): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(css);

  if (match?.[1] === undefined) {
    throw new Error(`missing token ${name}`);
  }

  return match[1].trim();
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((part) => part + part)
          .join("")
      : value;

  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`not a solid colour: ${hex}`);
  }

  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function luminance(hex: string): number {
  const channels = hexToRgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

  const [red = 0, green = 0, blue = 0] = channels;

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string): number {
  const light = Math.max(luminance(foreground), luminance(background));
  const dark = Math.min(luminance(foreground), luminance(background));

  return (light + 0.05) / (dark + 0.05);
}

const terminalCss = GLOBALS_CSS.slice(GLOBALS_CSS.indexOf('[data-mode="terminal"]'));

describe("design tokens", () => {
  it("ports the palette instead of importing it from the design kit", () => {
    expect(GLOBALS_CSS).not.toMatch(/@import[^;]*design-kit/);
    expect(declaredValue(GLOBALS_CSS, "--color-bg")).toBe("#f6f4ee");
    expect(declaredValue(terminalCss, "--color-bg")).toBe("#0a0f0c");
  });

  it("includes the PLAN §3 palette for both personalities", () => {
    const expected = {
      default: {
        "--color-bg": "#f6f4ee",
        "--color-text": "#1d241f",
        "--color-muted": "#5f665f",
        "--color-accent": "#1f6b4a",
        "--color-on-accent": "#ffffff",
      },
      terminal: {
        "--color-bg": "#0a0f0c",
        "--color-text": "#e3f2e8",
        "--color-muted": "#84998b",
        "--color-accent": "#4ade80",
        "--color-on-accent": "#07130b",
      },
    };

    for (const [token, value] of Object.entries(expected.default)) {
      expect(declaredValue(GLOBALS_CSS, token)).toBe(value);
    }

    for (const [token, value] of Object.entries(expected.terminal)) {
      expect(declaredValue(terminalCss, token)).toBe(value);
    }
  });

  it("keeps the themeable text above a 4.5:1 contrast ratio", () => {
    const pairs: Array<[string, string, string]> = [
      ["default text", "#1d241f", "#f6f4ee"],
      ["default muted", "#5f665f", "#f6f4ee"],
      ["default accent", "#1f6b4a", "#f6f4ee"],
      ["terminal text", "#e3f2e8", "#0a0f0c"],
      ["terminal muted", "#84998b", "#0a0f0c"],
      ["terminal accent", "#4ade80", "#0a0f0c"],
    ];

    for (const [name, foreground, background] of pairs) {
      expect(contrast(foreground, background), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("switches fonts and corners with the personality", () => {
    expect(declaredValue(GLOBALS_CSS, "--font-display")).toContain("var(--font-newsreader)");
    expect(declaredValue(GLOBALS_CSS, "--font-body")).toContain("var(--font-inter)");
    expect(declaredValue(GLOBALS_CSS, "--font-mono")).toContain("var(--font-jetbrains-mono)");
    expect(declaredValue(terminalCss, "--font-display")).toBe("var(--font-mono)");
    expect(declaredValue(terminalCss, "--font-body")).toBe("var(--font-mono)");
    expect(declaredValue(terminalCss, "--radius-lg")).toBe("4px");
    expect(declaredValue(terminalCss, "--radius-pill")).toBe("3px");
  });

  it("disables animation and transitions when reduced motion is requested", () => {
    expect(GLOBALS_CSS).toContain("@media (prefers-reduced-motion: reduce)");
    expect(GLOBALS_CSS).toContain('[data-motion="reduced"]');
    expect(GLOBALS_CSS).toMatch(/animation:\s*none\s*!important/);
    expect(GLOBALS_CSS).toMatch(/transition:\s*none\s*!important/);
  });
});

describe("fonts", () => {
  it("loads every family with the latin and latin-ext subsets", () => {
    for (const family of ["Inter", "Newsreader", "JetBrains_Mono"]) {
      const block = new RegExp(`export const \\w+ = ${family}\\(\\{([^}]*)\\}`).exec(FONTS_TS);

      expect(block?.[1], family).toBeDefined();
      expect(block?.[1]).toContain('subsets: ["latin", "latin-ext"]');
    }
  });
});

describe("component colours", () => {
  it("contains no hex colour in a component or library file", () => {
    const offenders = sourceFiles(SRC).flatMap((path) => {
      const source = readFileSync(path, "utf8");
      const matches = source.match(HEX_COLOUR) ?? [];
      return matches.map((match) => `${path.slice(SRC.length)}: ${match}`);
    });

    expect(offenders).toEqual([]);
  });
});
