import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * The tests that run against a real chain: Anvil from Foundry, with the
 * `ProofOfVisit` artifact compiled by `forge build` in `contracts/`. Run them
 * with `pnpm test:integration`; CI does, in its own job.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.integration.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
