import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // The Anvil suite needs Foundry and the compiled contracts: it has its own
    // config and its own CI job (`pnpm test:integration`).
    exclude: [...configDefaults.exclude, "src/**/*.integration.test.ts"],
  },
});
