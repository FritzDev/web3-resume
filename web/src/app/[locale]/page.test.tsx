// @vitest-environment jsdom
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModeProvider } from "@/components/mode-provider";
import { formatChainNames, POV_CHAINS } from "@/lib/chains";
import { buildPovChainSetup, loadServerPovChains, type PovChainSetup } from "@/lib/chains/registry";
import { parseEnv } from "@/lib/env";
import en from "../../../messages/en.json";
import siteEn from "../../../messages/site/en.json";

const ADDRESS = `0x${"1".repeat(40)}`;

/** The launch chain ids, read from the documented configuration, not repeated here. */
function launchChainIds(): number[] {
  const example = readFileSync(join(process.cwd(), "..", ".env.example"), "utf8");
  const match = /^NEXT_PUBLIC_POV_CHAIN_IDS=(.*)$/m.exec(example);
  return (
    parseEnv({ NEXT_PUBLIC_POV_CHAIN_IDS: match?.[1]?.trim() }).NEXT_PUBLIC_POV_CHAIN_IDS ?? []
  );
}

function lookup(source: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>(
    (node, key) => (typeof node === "object" && node !== null ? Reflect.get(node, key) : undefined),
    source,
  );
}

/** `next-intl/server` needs a request; answer from the same message files the layout passes. */
const { translate } = vi.hoisted(() => ({
  translate: {
    current: null as ((namespace: string) => ((key: string) => string) | null) | null,
  },
}));

vi.mock("next-intl/server", () => ({
  getLocale: async () => "en",
  getTranslations: async (namespace: string) => translate.current?.(namespace) ?? (() => ""),
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: () => undefined }),
}));

let deployments: string;
let chainIds: number[];
let setup: PovChainSetup;

beforeEach(() => {
  chainIds = launchChainIds();
  deployments = mkdtempSync(join(tmpdir(), "pov-page-"));
  for (const chainId of chainIds) {
    writeFileSync(join(deployments, `${chainId}.json`), JSON.stringify({ address: ADDRESS }));
  }
  setup = buildPovChainSetup(loadServerPovChains({ chainIds, deploymentsDir: deployments }));
  // `getPovChainSetup` reads the checkout's `contracts/deployments`, which does
  // not exist yet; hand it the build-time value next.config embeds instead.
  vi.stubEnv("POV_CHAIN_SETUP", JSON.stringify(setup));
});

afterEach(() => {
  cleanup();
  rmSync(deployments, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("HomePage", () => {
  it("feeds the Proof of Visit section the configured chains, not the design preview", async () => {
    translate.current = (namespace) => {
      const isSite = namespace.startsWith("site");
      const base = isSite ? siteEn : en.ui;
      const prefix = isSite ? namespace.split(".").slice(1) : [];
      return (key) => String(lookup(base, [...prefix, ...key.split(".")]) ?? "");
    };

    const { default: HomePage } = await import("./page");
    const tree = await HomePage();
    const { container } = render(
      <ModeProvider>
        <NextIntlClientProvider locale="en" messages={{ site: siteEn, ui: en.ui }}>
          {tree}
        </NextIntlClientProvider>
      </ModeProvider>,
    );

    const facts = Array.from(container.querySelectorAll(".pov-facts li"));
    // The page must use the registry's setup, not the design-preview chains.
    expect(setup.chains.map((chain) => chain.id)).toEqual(chainIds);

    const chainNames = formatChainNames(setup.chains, "en");
    expect(facts.at(-1)?.querySelector("b")?.textContent).toBe(chainNames);
    // The card's disconnected body comes from the same chain list, so it matches the facts.
    expect(container.querySelector(".claim")?.textContent).toContain(chainNames);
    // A preview chain (Chiliz Chain, Base) would mean the page ignored the configuration.
    expect(container.querySelector(".claim")?.textContent).not.toContain(
      formatChainNames(POV_CHAINS, "en"),
    );
    for (const fact of facts) {
      expect(fact.textContent).not.toMatch(/[{}]/);
    }
  });
});
