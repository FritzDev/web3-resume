import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { cache } from "react";
import type { Chain } from "viem";
import * as viemChains from "viem/chains";
import { EnvValidationError, parseEnv } from "../env";
import { DEFAULT_POV_CHAIN_ID, POV_CHAINS, type RegisteredChain } from "./index";

/**
 * Reads the site's chain registry from `NEXT_PUBLIC_POV_CHAIN_IDS`,
 * `RPC_URL_<chainId>` and `contracts/deployments/<chainId>.json`.
 *
 * Server only: it reads files and server RPC overrides. `getPovChainSetup`
 * strips the overrides before the chains reach a client component.
 *
 * Adding a chain is configuration only: its id in the environment, a deployment
 * file, and an RPC override if its public RPC is not good enough. Chains viem
 * knows keep viem's name, currency and explorer; others are defined from the
 * deployment file's optional metadata.
 */

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const HTTP_URL_PATTERN = /^https?:\/\/[^/?#]+/i;

/** Chain ids a deployment file may enrich. The badge is presentation only. */
const CHAIN_BADGES: Readonly<Record<number, string>> = {
  88882: "var(--chain-chiliz)",
  88888: "var(--chain-chiliz)",
  8453: "var(--chain-base)",
  84532: "var(--chain-base)",
};

const DEFAULT_NATIVE_CURRENCY = {
  name: "Ether",
  symbol: "ETH",
  decimals: 18,
} as const;

/** The contract address and optional metadata in `contracts/deployments/<id>.json`. */
export type ChainDeployment = {
  address: `0x${string}`;
  /** Used only when viem has no definition for the chain. */
  name?: string;
  nativeCurrency?: {
    name: string;
    symbol: string;
    decimals: number;
  };
  /** Used only when viem has no definition for the chain. */
  explorer?: {
    name: string;
    url: string;
  };
  /** Public RPC for a chain viem does not know. */
  rpcUrl?: string;
  badge?: string;
};

/** A registry entry carrying the server-only RPC override. */
export type ServerPovChain = RegisteredChain & {
  /** `RPC_URL_<chainId>` when set, otherwise the public endpoint. Never sent to the browser. */
  serverRpcUrl: string;
};

export type PovChainSetup = {
  chains: readonly [RegisteredChain, ...RegisteredChain[]];
  defaultChainId: number;
  /** False when no chain id is configured and the design preview is shown. */
  configured: boolean;
};

export class ChainRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChainRegistryError";
  }
}

type LoadOptions = {
  chainIds: readonly number[];
  /** From the validated environment (`RPC_URL_<chainId>`). */
  rpcUrls?: Readonly<Record<number, string>>;
  /** Defaults to `<repository>/contracts/deployments`. */
  deploymentsDir?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown, file: string, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    throw new ChainRegistryError(`Deployment file ${file} has an invalid "${field}" value.`);
  }
  return value.trim();
}

function optionalHttpUrl(value: unknown, file: string, field: string): string | undefined {
  const text = optionalString(value, file, field);
  if (text !== undefined && !HTTP_URL_PATTERN.test(text)) {
    throw new ChainRegistryError(
      `Deployment file ${file} field "${field}" must be an http(s) URL.`,
    );
  }
  return text;
}

function optionalNativeCurrency(value: unknown, file: string): ChainDeployment["nativeCurrency"] {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    throw new ChainRegistryError(`Deployment file ${file} has an invalid "nativeCurrency" value.`);
  }
  const { name, symbol, decimals } = value;
  if (
    typeof name !== "string" ||
    name.trim() === "" ||
    typeof symbol !== "string" ||
    symbol.trim() === "" ||
    typeof decimals !== "number" ||
    !Number.isSafeInteger(decimals) ||
    decimals < 0
  ) {
    throw new ChainRegistryError(`Deployment file ${file} has an invalid "nativeCurrency" value.`);
  }
  return { name, symbol, decimals };
}

function optionalExplorer(value: unknown, file: string): ChainDeployment["explorer"] {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    throw new ChainRegistryError(`Deployment file ${file} has an invalid "explorer" value.`);
  }
  const name = optionalString(value.name, file, "explorer.name");
  const url = optionalHttpUrl(value.url, file, "explorer.url");
  if (name === undefined || url === undefined) {
    throw new ChainRegistryError(
      `Deployment file ${file} field "explorer" needs both "name" and "url".`,
    );
  }
  return { name, url };
}

/** Read and validate one deployment file. Every failure names the file and the fix. */
export function readDeployment(chainId: number, deploymentsDir: string): ChainDeployment {
  const file = resolve(deploymentsDir, `${chainId}.json`);
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    throw new ChainRegistryError(
      `No contract deployment for chain ${chainId}. Expected ${file}. ` +
        `Add the file, or remove ${chainId} from NEXT_PUBLIC_POV_CHAIN_IDS.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    // Never echo the file: it is configuration and could grow a secret later.
    throw new ChainRegistryError(`Deployment file ${file} is not valid JSON.`);
  }

  if (!isRecord(parsed)) {
    throw new ChainRegistryError(`Deployment file ${file} must contain a JSON object.`);
  }
  if (typeof parsed.address !== "string" || !ADDRESS_PATTERN.test(parsed.address)) {
    throw new ChainRegistryError(
      `Deployment file ${file} must contain a 0x-prefixed 40-hex address in "address".`,
    );
  }

  return {
    address: parsed.address as `0x${string}`,
    name: optionalString(parsed.name, file, "name"),
    nativeCurrency: optionalNativeCurrency(parsed.nativeCurrency, file),
    explorer: optionalExplorer(parsed.explorer, file),
    rpcUrl: optionalHttpUrl(parsed.rpcUrl, file, "rpcUrl"),
    badge: optionalString(parsed.badge, file, "badge"),
  };
}

function isViemChain(value: unknown): value is Chain {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.name === "string" &&
    isRecord(value.rpcUrls)
  );
}

const VIEM_CHAINS_BY_ID = new Map<number, Chain>();
for (const value of Object.values(viemChains)) {
  // viem exports aliases (e.g. a preconf RPC variant) for some ids. The first
  // definition is the canonical one; keep it instead of letting the alias win.
  if (isViemChain(value) && !VIEM_CHAINS_BY_ID.has(value.id)) {
    VIEM_CHAINS_BY_ID.set(value.id, value);
  }
}

function publicRpcFor(chain: Chain | undefined, deployment: ChainDeployment): string | undefined {
  return chain?.rpcUrls.default.http[0] ?? deployment.rpcUrl;
}

function buildChain(
  chainId: number,
  deployment: ChainDeployment,
  configuredRpc: string | undefined,
): ServerPovChain {
  const known = VIEM_CHAINS_BY_ID.get(chainId);
  const publicRpc = publicRpcFor(known, deployment);
  if (publicRpc === undefined || publicRpc === "") {
    throw new ChainRegistryError(
      `Chain ${chainId} has no public RPC endpoint. Add "rpcUrl" to its deployment file; ` +
        `RPC_URL_${chainId} stays on the server and is never sent to the browser.`,
    );
  }

  const explorer = known?.blockExplorers?.default ?? deployment.explorer;
  if (explorer === undefined) {
    throw new ChainRegistryError(
      `Chain ${chainId} has no block explorer. Add "explorer": {"name", "url"} to its deployment file.`,
    );
  }

  return {
    id: chainId,
    name: known?.name ?? deployment.name ?? `Chain ${chainId}`,
    nativeCurrency: known?.nativeCurrency ?? deployment.nativeCurrency ?? DEFAULT_NATIVE_CURRENCY,
    explorer: explorer.name,
    explorerUrl: explorer.url.replace(/\/+$/, ""),
    rpcUrl: publicRpc,
    badge: deployment.badge ?? CHAIN_BADGES[chainId] ?? "var(--color-accent)",
    contractAddress: deployment.address,
    serverRpcUrl: configuredRpc ?? publicRpc,
  };
}

/** Build every server registry entry, or throw on the first invalid one. */
export function loadServerPovChains({
  chainIds,
  rpcUrls = {},
  deploymentsDir = defaultDeploymentsDir(),
}: LoadOptions): ServerPovChain[] {
  return chainIds.map((chainId) => {
    const deployment = readDeployment(chainId, deploymentsDir);
    return buildChain(chainId, deployment, rpcUrls[chainId]);
  });
}

/** Strip server RPC overrides before an entry becomes a client prop. */
export function toPovChain({
  serverRpcUrl: _serverRpcUrl,
  ...chain
}: ServerPovChain): RegisteredChain {
  return chain;
}

/** The page's non-empty chain tuple, falling back to the design preview. */
export function buildPovChainSetup(chains: readonly ServerPovChain[]): PovChainSetup {
  const clientChains = chains.map(toPovChain);
  const [first, ...rest] = clientChains;

  if (first === undefined) {
    return {
      chains: POV_CHAINS,
      defaultChainId: DEFAULT_POV_CHAIN_ID,
      configured: false,
    };
  }

  return {
    chains: [first, ...rest],
    defaultChainId: first.id,
    configured: true,
  };
}

/**
 * `contracts/deployments`, next to the `web` workspace. `POV_DEPLOYMENTS_DIR`
 * points the build at another folder: the end-to-end suite uses it for fixture
 * deployments, so it never needs a real contract.
 */
export function defaultDeploymentsDir(): string {
  const override = process.env.POV_DEPLOYMENTS_DIR;
  if (override !== undefined && override !== "") {
    // Fixture deployments hold fake addresses: a production deployment must not read them.
    if (process.env.VERCEL_ENV === "production") {
      throw new EnvValidationError([
        { variable: "POV_DEPLOYMENTS_DIR", reason: "must stay unset on a production deployment" },
      ]);
    }
    return resolve(override);
  }
  const cwd = process.cwd();
  const repositoryRoot = basename(cwd) === "web" ? resolve(cwd, "..") : cwd;
  return resolve(repositoryRoot, "contracts", "deployments");
}

function readSetup(): PovChainSetup {
  const env = parseEnv();
  const chains = loadServerPovChains({
    chainIds: env.NEXT_PUBLIC_POV_CHAIN_IDS ?? [],
    rpcUrls: env.rpcUrls,
  });
  return buildPovChainSetup(chains);
}

/**
 * Build-time entry point: validates the environment and every configured
 * deployment file, then returns the client-safe setup.
 */
export function readPovChainSetup(): PovChainSetup {
  return readSetup();
}

/**
 * The chain setup Next embedded at build time from `contracts/deployments/`.
 * Running the server never needs the repository checkout, so a Vercel project
 * rooted at `web/` can serve it.
 */
function embeddedSetup(): PovChainSetup | null {
  const value = process.env.POV_CHAIN_SETUP;
  if (value === undefined || value === "") return null;
  try {
    return JSON.parse(value) as PovChainSetup;
  } catch {
    return null;
  }
}

/**
 * The chains to render and offer to AppKit, read once per server request.
 *
 * A missing deployment fails a production build. In development it warns and
 * shows the design preview instead, so the resume stays editable before the
 * contracts are deployed.
 */
export const getPovChainSetup = cache((): PovChainSetup => {
  const embedded = embeddedSetup();
  if (embedded !== null) {
    return embedded;
  }

  try {
    return readSetup();
  } catch (error) {
    if (process.env.NODE_ENV === "production" || !(error instanceof ChainRegistryError)) {
      throw error;
    }

    console.warn(`[chains] ${error.message} Falling back to the design preview chains.`);
    return buildPovChainSetup([]);
  }
});

/** The server registry, with RPC overrides, for server routes and the claim API. */
export const getServerPovChains = cache((): ServerPovChain[] => {
  const env = parseEnv();
  const { chains } = getPovChainSetup();

  return chains.map((chain) => ({
    ...chain,
    serverRpcUrl: env.rpcUrls[chain.id] ?? chain.rpcUrl,
  }));
});
