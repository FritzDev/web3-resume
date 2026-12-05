import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { buildPovChainSetup, readPovChainSetup } from "./src/lib/chains/registry";

const isBuild = process.argv.includes("build");
const isDevServer = process.argv.includes("dev");

// The registry reads `contracts/deployments/`, which sits outside the `web`
// workspace (and outside a Vercel function). Embed the client-safe result so the
// running server never reads the checkout. A production build fails here with a
// clear message when an enabled chain has no deployment file, or when the Reown
// project id is missing; `next typegen` also loads this config, so it is skipped.
let chainSetup: ReturnType<typeof readPovChainSetup> | undefined;
if (isBuild || isDevServer) {
  try {
    chainSetup = readPovChainSetup();
  } catch (error) {
    if (isBuild) throw error;
    console.warn(`[chains] ${(error as Error).message} Falling back to the design preview chains.`);
    chainSetup = buildPovChainSetup([]);
  }
}

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: chainSetup === undefined ? undefined : { POV_CHAIN_SETUP: JSON.stringify(chainSetup) },
};

export default withNextIntl(nextConfig);
