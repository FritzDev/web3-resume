import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { base, baseSepolia } from "viem/chains";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toViemChain } from "./index";
import {
  buildPovChainSetup,
  ChainRegistryError,
  defaultDeploymentsDir,
  loadServerPovChains,
  readDeployment,
  toPovChain,
} from "./registry";

const ADDRESS = `0x${"1".repeat(40)}`;
const BASE_SEPOLIA_RPC = baseSepolia.rpcUrls.default.http[0];

let directory: string;

function deployment(chainId: number, value: unknown): void {
  writeFileSync(join(directory, `${chainId}.json`), JSON.stringify(value));
}

function load(chainIds: readonly number[], rpcUrls: Readonly<Record<number, string>> = {}) {
  return loadServerPovChains({ chainIds, rpcUrls, deploymentsDir: directory });
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "pov-chains-"));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe("loadServerPovChains", () => {
  it("returns no chains when none is configured", () => {
    const setup = buildPovChainSetup(load([]));

    expect(setup.configured).toBe(false);
    expect(setup.chains.map((chain) => chain.name)).toEqual(["Chiliz Chain", "Base"]);
    expect(setup.defaultChainId).toBe(8453);
  });

  it("builds a chain viem knows from its definition and the deployment file", () => {
    deployment(84532, { address: ADDRESS });

    const [chain] = load([84532]);

    expect(chain).toMatchObject({
      id: 84532,
      name: "Base Sepolia",
      explorer: "Basescan",
      explorerUrl: "https://sepolia.basescan.org",
      rpcUrl: BASE_SEPOLIA_RPC,
      contractAddress: ADDRESS,
      nativeCurrency: baseSepolia.nativeCurrency,
    });
    expect(chain?.id).toBe(baseSepolia.id);
    expect(toViemChain(chain as NonNullable<typeof chain>).rpcUrls.default.http).toEqual([
      BASE_SEPOLIA_RPC,
    ]);
    expect(chain?.serverRpcUrl).toBe(BASE_SEPOLIA_RPC);
  });

  it("keeps the server RPC override out of the client setup", () => {
    deployment(84532, { address: ADDRESS });
    const privateRpc = "https://private-rpc.example.test";

    const [chain] = load([84532], { 84532: privateRpc });
    const setup = buildPovChainSetup(load([84532], { 84532: privateRpc }));

    expect(chain?.serverRpcUrl).toBe(privateRpc);
    expect(chain?.rpcUrl).toBe(BASE_SEPOLIA_RPC);
    expect(toViemChain(chain as NonNullable<typeof chain>).rpcUrls.default.http[0]).toBe(
      BASE_SEPOLIA_RPC,
    );
    expect(JSON.stringify(setup)).not.toContain(privateRpc);
    expect(toPovChain(chain as NonNullable<typeof chain>)).not.toHaveProperty("serverRpcUrl");
  });

  it("defines a chain viem lacks from the deployment metadata", () => {
    deployment(777_777, {
      address: ADDRESS,
      name: "Test Chain",
      nativeCurrency: { name: "Test Coin", symbol: "TST", decimals: 18 },
      explorer: { name: "TestScan", url: "https://scan.example.test/" },
      rpcUrl: "https://rpc.example.test",
      badge: "#123456",
    });

    const [chain] = load([777_777]);

    expect(chain).toMatchObject({
      id: 777_777,
      name: "Test Chain",
      nativeCurrency: { name: "Test Coin", symbol: "TST", decimals: 18 },
      explorer: "TestScan",
      explorerUrl: "https://scan.example.test",
      rpcUrl: "https://rpc.example.test",
      badge: "#123456",
      contractAddress: ADDRESS,
    });
    expect(toViemChain(chain as NonNullable<typeof chain>).rpcUrls.default.http).toEqual([
      "https://rpc.example.test",
    ]);
  });

  it("rejects a chain without a deployment file and names the file to add", () => {
    expect(() => load([84532])).toThrowError(
      /No contract deployment for chain 84532\. Expected .*84532\.json\./,
    );
  });

  it("rejects a deployment file that is not valid JSON", () => {
    writeFileSync(join(directory, "84532.json"), "{ nope");

    expect(() => load([84532])).toThrowError(/Deployment file .*84532\.json is not valid JSON\./);
  });

  it("rejects a deployment without a valid address", () => {
    deployment(84532, { address: "0x1234" });
    expect(() => load([84532])).toThrowError(/0x-prefixed 40-hex address/);

    deployment(84532, {});
    expect(() => load([84532])).toThrowError(/0x-prefixed 40-hex address/);
  });

  it("rejects malformed optional metadata instead of defining a chain with it", () => {
    deployment(777_777, {
      address: ADDRESS,
      nativeCurrency: { name: "Test Coin", symbol: "TST", decimals: 1.5 },
    });
    expect(() => load([777_777])).toThrowError(/invalid "nativeCurrency"/);

    deployment(777_777, {
      address: ADDRESS,
      explorer: { name: "TestScan", url: "ftp://scan.example.test" },
    });
    expect(() => load([777_777])).toThrowError(/field "explorer.url" must be an http\(s\) URL/);
  });

  it("rejects a viem-unknown chain with no public RPC and no explorer", () => {
    deployment(777_777, { address: ADDRESS });
    expect(() => load([777_777])).toThrowError(/has no public RPC endpoint/);

    deployment(777_777, { address: ADDRESS, rpcUrl: "https://rpc.example.test" });
    expect(() => load([777_777])).toThrowError(/has no block explorer/);
  });

  it("rejects a deployment that is not an object", () => {
    writeFileSync(join(directory, "84532.json"), "[]");

    expect(() => load([84532])).toThrowError(/must contain a JSON object/);
  });

  it("reads the address on its own through readDeployment", () => {
    deployment(84532, { address: ADDRESS, name: "ignored for a known chain" });

    expect(readDeployment(84532, directory)).toEqual({
      address: ADDRESS,
      name: "ignored for a known chain",
    });
  });

  it("names the chain registry error class", () => {
    expect(() => load([84532])).toThrow(ChainRegistryError);
  });

  it("offers exactly the configured chains, in their configured order", () => {
    deployment(88882, { address: ADDRESS });
    deployment(84532, { address: ADDRESS });

    const setup = buildPovChainSetup(load([84532, 88882]));

    expect(setup.configured).toBe(true);
    expect(setup.chains.map((chain) => chain.id)).toEqual([84532, 88882]);
    for (const chain of setup.chains) {
      expect(chain.contractAddress).toBe(ADDRESS);
      expect(chain.explorerUrl).toMatch(/^https?:\/\/[^/]+/);
    }
  });

  it("keeps the design badge for a known testnet and falls back to the accent", () => {
    deployment(84532, { address: ADDRESS });
    deployment(777_777, {
      address: ADDRESS,
      rpcUrl: "https://rpc.example.test",
      explorer: { name: "TestScan", url: "https://scan.example.test" },
    });

    expect(load([84532])[0]?.badge).toBe("var(--chain-base)");
    expect(load([777_777])[0]?.badge).toBe("var(--color-accent)");
  });
});

describe("preview setup", () => {
  it("uses the design's default chain and both design chains", () => {
    const setup = buildPovChainSetup([]);

    expect(setup.chains[0]?.id).toBe(88888);
    expect(setup.chains[1]?.id).toBe(base.id);
    expect(setup.defaultChainId).toBe(8453);
    expect(setup.chains.every((chain) => chain.contractAddress === null)).toBe(true);
  });
});

describe("defaultDeploymentsDir", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is contracts/deployments of the repository", () => {
    vi.stubEnv("POV_DEPLOYMENTS_DIR", "");

    expect(defaultDeploymentsDir()).toMatch(/contracts[\\/]deployments$/);
  });

  it("refuses POV_DEPLOYMENTS_DIR on a production deployment", () => {
    vi.stubEnv("POV_DEPLOYMENTS_DIR", directory);
    vi.stubEnv("VERCEL_ENV", "production");

    expect(() => defaultDeploymentsDir()).toThrow(/POV_DEPLOYMENTS_DIR/);

    vi.stubEnv("VERCEL_ENV", "preview");
    expect(defaultDeploymentsDir()).toBe(resolve(directory));
  });

  it("follows POV_DEPLOYMENTS_DIR, which the end-to-end suite uses for its fixtures", () => {
    vi.stubEnv("POV_DEPLOYMENTS_DIR", directory);

    expect(defaultDeploymentsDir()).toBe(directory);
  });
});
