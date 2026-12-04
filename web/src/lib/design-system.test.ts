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

/** The body of a rule, matched on its full selector so a different rule cannot leak in. */
function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);

  if (match?.[1] === undefined) {
    throw new Error(`missing rule ${selector}`);
  }

  return match[1];
}

function contrastPairs(mode: string, css: string): Array<[string, number]> {
  const background = declaredValue(css, "--color-bg");
  const pairs: Array<[string, number]> = [];

  for (const token of ["--color-text", "--color-muted", "--color-accent"]) {
    pairs.push([
      `${mode} ${token} on ${background}`,
      contrast(declaredValue(css, token), background),
    ]);
  }

  return pairs;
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

const DEFAULT_TOKENS = ruleBody(GLOBALS_CSS, ':root,\n[data-mode="default"]');
const TERMINAL_TOKENS = ruleBody(GLOBALS_CSS, '[data-mode="terminal"]');

describe("design tokens", () => {
  it("ports the palette instead of importing it from the design kit", () => {
    expect(GLOBALS_CSS).not.toMatch(/@import[^;]*design-kit/);
    expect(declaredValue(DEFAULT_TOKENS, "--color-bg")).toBe("#f6f4ee");
    expect(declaredValue(TERMINAL_TOKENS, "--color-bg")).toBe("#0a0f0c");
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
      expect(declaredValue(DEFAULT_TOKENS, token)).toBe(value);
    }

    for (const [token, value] of Object.entries(expected.terminal)) {
      expect(declaredValue(TERMINAL_TOKENS, token)).toBe(value);
    }
  });

  it("keeps the themeable text above a 4.5:1 contrast ratio", () => {
    // Built from the tokens themselves, so editing a colour in globals.css re-runs the check.
    const pairs = [
      ...contrastPairs("default", DEFAULT_TOKENS),
      ...contrastPairs("terminal", TERMINAL_TOKENS),
    ];

    expect(pairs).toHaveLength(6);

    for (const [name, ratio] of pairs) {
      expect(ratio, name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("switches fonts and corners with the personality", () => {
    expect(declaredValue(DEFAULT_TOKENS, "--font-display")).toContain("var(--font-newsreader)");
    expect(declaredValue(DEFAULT_TOKENS, "--font-body")).toContain("var(--font-inter)");
    expect(declaredValue(DEFAULT_TOKENS, "--font-mono")).toContain("var(--font-jetbrains-mono)");
    expect(declaredValue(TERMINAL_TOKENS, "--font-display")).toBe("var(--font-mono)");
    expect(declaredValue(TERMINAL_TOKENS, "--font-body")).toBe("var(--font-mono)");
    expect(declaredValue(TERMINAL_TOKENS, "--radius-lg")).toBe("4px");
    expect(declaredValue(TERMINAL_TOKENS, "--radius-pill")).toBe("3px");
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

/** Comments may mention an issue number or a colour without being a colour declaration. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("component colours", () => {
  it("contains no hex colour in a component or library file", () => {
    const offenders = sourceFiles(SRC).flatMap((path) => {
      const source = stripComments(readFileSync(path, "utf8"));
      const matches = source.match(HEX_COLOUR) ?? [];
      return matches.map((match) => `${path.slice(SRC.length)}: ${match}`);
    });

    expect(offenders).toEqual([]);
  });
});
