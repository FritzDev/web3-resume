import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { E2E_SITE_URL } from "./e2e/site";

// Overridable so a worktree or a stale server already on 3100 does not block
// the whole suite; `PLAYWRIGHT_PORT=3101 pnpm test:e2e` uses a spare port.
// An empty, non-numeric or out-of-range value would otherwise become a broken
// URL and a `--port` the server rejects, discovered only after a full build.
const rawPort = process.env.PLAYWRIGHT_PORT?.trim() || "3100";
if (!/^\d+$/.test(rawPort) || Number(rawPort) < 1 || Number(rawPort) > 65535) {
  throw new Error(
    `PLAYWRIGHT_PORT must be a port number between 1 and 65535, got "${process.env.PLAYWRIGHT_PORT}".`,
  );
}
const PORT = rawPort;
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: {
        browserName: "chromium",
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      // Between the phone and desktop projects, where the section nav gives way
      // to the menu button (@container 1240px) and some grids drop a column
      // (@container 1000px): a layout that only fits the two extremes overflows
      // here without failing anything.
      name: "tablet-900",
      use: {
        browserName: "chromium",
        viewport: { width: 900, height: 800 },
      },
    },
    {
      name: "phone-360",
      use: {
        browserName: "chromium",
        viewport: { width: 360, height: 800 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    // CI builds the app in its own step, so serve that exact build instead of rebuilding.
    // Locally, build first so `pnpm test:e2e` works from a fresh clone.
    command: process.env.CI
      ? `pnpm start --hostname 127.0.0.1 --port ${PORT}`
      : `pnpm build && pnpm start --hostname 127.0.0.1 --port ${PORT}`,
    url: baseURL,
    env: {
      // Expose the development-only claim-state gallery to the tests. A normal
      // production deployment never sets this, so the page stays absent there.
      POV_STATES_PAGE: "1",
      // Canonical, sitemap and robots URLs must be absolute and stable across checkouts.
      SITE_URL: E2E_SITE_URL,
      // A production build requires a public project id. This one is fake.
      NEXT_PUBLIC_REOWN_PROJECT_ID: "e2e-public-test-project-id",
      // Tells the server to pass the mock connector the wallet-mode tests drive.
      E2E_MOCK_WALLET: "1",
      // The claim card needs chains with a contract: these fixture deployments hold fake
      // addresses, and the tests answer the chains' RPC calls and the claim API themselves.
      NEXT_PUBLIC_POV_CHAIN_IDS: "88888,8453",
      POV_DEPLOYMENTS_DIR: fileURLToPath(new URL("./e2e/fixtures/deployments", import.meta.url)),
      // The GitHub section reads this recorded response instead of calling GitHub.
      GITHUB_FIXTURE_FILE: fileURLToPath(
        new URL("./src/lib/github-fixtures/normal.json", import.meta.url),
      ),
      // A public site key (fake): the tests replace Cloudflare's script with a stub.
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "e2e-public-site-key",
      // Fake registration numbers, so the legal notice's optional rows are covered.
      LEGAL_BUSINESS_ID: "12345678900012",
      LEGAL_VAT_ID: "FRAB123456789",
    },
    // Never let a leftover dev or stale server on the e2e port answer these tests.
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
