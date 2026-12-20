import { z } from "zod";

/**
 * Server-side environment validation.
 *
 * Every variable listed in `.env.example` is validated here. All of them are
 * optional for now: a missing or empty value does not stop `dev` or `build`.
 * Later issues tighten the variables they need (drop `.optional()`, or add a
 * required check) as those features land.
 *
 * Errors only mention variable names and what is wrong. They never include a
 * value, because this module can hold secrets.
 */

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const PRIVATE_KEY_PATTERN = /^0x[0-9a-fA-F]{64}$/;
const CHAIN_ID_PATTERN = /^[1-9][0-9]*$/;
const CHAIN_ID_LIST_PATTERN = /^[1-9][0-9]*(,[1-9][0-9]*)*$/;
const RPC_URL_KEY_PATTERN = /^RPC_URL_([0-9]+)$/;

/**
 * Schemes a token URI may use. The URI is written on-chain at deploy time and
 * cannot be corrected afterwards, so anything else (file:, javascript:, ...)
 * is refused. Requiring `://` rejects forms such as `https:example.com`.
 */
const TOKEN_URI_PREFIXES = ["ipfs://", "https://", "ar://"] as const;
const TOKEN_URI_MESSAGE =
  "must start with ipfs://, https:// or ar:// and contain no whitespace, quotes, backslashes or control characters";

/**
 * Mirrors `Deployments.isTokenUri` and `ScriptInputs._requireJsonSafe` in
 * `contracts/script/`: a case-sensitive scheme with a non-empty rest, no
 * whitespace (0x20, 0x09, 0x0a, 0x0d), and nothing that would break the
 * deployment file's JSON. Keeping the rules identical means the site's env
 * check rejects what the deploy script would refuse.
 */
function isTokenUri(value: string): boolean {
  const prefix = TOKEN_URI_PREFIXES.find((candidate) => value.startsWith(candidate));
  if (prefix === undefined || value.length <= prefix.length) return false;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === " " || char === '"' || char === "\\" || code < 0x20) {
      return false;
    }
  }
  return true;
}

/** Treat an empty or whitespace-only value as "not set". */
function unsetIfEmpty(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * Like `unsetIfEmpty` but keeps other values verbatim: the deploy script reads
 * `POV_TOKEN_URI` untrimmed, so edge whitespace must stay visible to the check.
 */
function unsetIfBlank(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value.trim() === "" ? undefined : value;
}

const optionalText = z.preprocess(unsetIfEmpty, z.string().min(1).optional());
const optionalHttpUrl = z.preprocess(unsetIfEmpty, z.url({ protocol: /^https?$/ }).optional());
/**
 * The site origin must be a bare origin: absolute links are built from it, so a
 * path would be dropped by `pathUrl` or double up with `metadataBase`.
 */
const BARE_ORIGIN_PATTERN = /^https?:\/\/[^/?#]+\/?$/;
const optionalSiteUrl = z.preprocess(
  unsetIfEmpty,
  z
    .url({ protocol: /^https?$/ })
    .refine(
      (value) => BARE_ORIGIN_PATTERN.test(value),
      "must be a bare origin without a path, query or hash",
    )
    .optional(),
);
const optionalTokenUri = z.preprocess(
  unsetIfBlank,
  z.string().refine(isTokenUri, TOKEN_URI_MESSAGE).optional(),
);
/**
 * The chain name the deploy script writes to `deployments/<chainId>.json`.
 * It lands in a JSON file the deployment check parses, so a quote, a backslash
 * or a control character is refused outright — mirroring `_requireJsonSafe`
 * in `contracts/script/ScriptInputs.sol`, which rejects the same characters.
 */
function isJsonUnsafe(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '"' || char === "\\" || code < 0x20) {
      return true;
    }
  }
  return false;
}

const optionalChainName = z.preprocess(
  unsetIfEmpty,
  z
    .string()
    .min(1)
    .refine(
      (value) => !isJsonUnsafe(value),
      "must not contain quotes, backslashes or control characters",
    )
    .optional(),
);

/**
 * The deploy script's redeploy switch. Like `POV_STATES_PAGE` it is read on
 * its own, but by Foundry, never by the site: `ScriptInputs.force` compares
 * the value against the exact string "true", so nothing else is accepted — a
 * "TRUE" would otherwise be silently ignored and the old contract kept.
 */
const optionalForceRedeploy = z.preprocess(unsetIfEmpty, z.literal("true").optional());

const UINT256_MAX = 2n ** 256n - 1n;
/**
 * The day's mint cap the SetDailyCap script writes on-chain, read on its own
 * like the other Foundry inputs: `ScriptInputs.dailyCap` accepts a plain
 * decimal number only (0 pauses minting), so nothing else is accepted here.
 * The value is kept verbatim, like `POV_TOKEN_URI`: the script reads the raw
 * variable and reverts on any whitespace, so `" 100 "` must fail here too.
 */
const optionalDailyCap = z.preprocess(
  unsetIfBlank,
  z
    .string()
    .regex(/^[0-9]+$/, "must be a plain decimal number")
    // The refine still sees values the regex rejected, so the parse is
    // guarded: it never throws out of the schema.
    .refine((value) => {
      try {
        return BigInt(value) <= UINT256_MAX;
      } catch {
        return false;
      }
    }, "must fit in 256 bits")
    .optional(),
);

/**
 * A French SIRET is 14 digits, usually written in groups; spaces, dots and
 * hyphens are dropped so the page shows one canonical form.
 */
const optionalBusinessId = z.preprocess(
  (value) => (typeof value === "string" ? unsetIfEmpty(value.replace(/[\s.-]/g, "")) : value),
  z
    .string()
    .regex(/^[0-9]{14}$/, "must be a 14-digit SIRET number")
    .optional(),
);
/**
 * A French intra-community VAT number: `FR`, a two-character key, then the
 * nine-digit SIREN. Spaces, dots and hyphens are dropped.
 */
const optionalVatId = z.preprocess(
  (value) =>
    typeof value === "string" ? unsetIfEmpty(value.replace(/[\s.-]/g, "").toUpperCase()) : value,
  z
    .string()
    .regex(/^FR[A-Z0-9]{2}[0-9]{9}$/, "must look like FR12345678901")
    .optional(),
);

/**
 * The legal notice's registration numbers. Kept out of `envSchema` on purpose:
 * `parseEnv` validates every key of that schema and throws for the whole app,
 * and a mistyped public number must never break the claim routes or the build.
 */
export const legalEnvSchema = z.object({
  LEGAL_BUSINESS_ID: optionalBusinessId,
  LEGAL_VAT_ID: optionalVatId,
});

const optionalEmail = z.preprocess(unsetIfEmpty, z.email().optional());
const optionalAddress = z.preprocess(
  unsetIfEmpty,
  z.string().regex(ADDRESS_PATTERN, "must be a 0x-prefixed 40-hex-character address").optional(),
);
const optionalPrivateKey = z.preprocess(
  unsetIfEmpty,
  z.string().regex(PRIVATE_KEY_PATTERN, "must be a 0x-prefixed 32-byte hex private key").optional(),
);
const optionalChainIds = z.preprocess(
  unsetIfEmpty,
  z
    .string()
    .regex(CHAIN_ID_LIST_PATTERN, "must be a comma-separated list of positive chain ids")
    .transform((value) => value.split(",").map(Number))
    .refine(
      (ids) => ids.every((id) => Number.isSafeInteger(id)),
      "must list chain ids that fit in a safe integer",
    )
    .refine((ids) => new Set(ids).size === ids.length, "must not repeat a chain id")
    .optional(),
);

/**
 * A balance in the chain's native currency, as a plain decimal ("0.05"): the
 * relayer converts it with the chain's own decimals, so one number serves any
 * chain the registry lists.
 */
const optionalBalance = z.preprocess(
  unsetIfEmpty,
  z
    .string()
    .regex(/^[0-9]{1,12}(\.[0-9]{1,18})?$/, "must be a plain decimal number such as 0.05")
    .optional(),
);

export const envSchema = z.object({
  /** Public origin of the site: canonical links, sitemap.xml and robots.txt. */
  SITE_URL: optionalSiteUrl,
  NEXT_PUBLIC_REOWN_PROJECT_ID: optionalText,
  NEXT_PUBLIC_POV_CHAIN_IDS: optionalChainIds,
  POV_ADMIN: optionalAddress,
  POV_MINTER: optionalAddress,
  POV_TOKEN_URI: optionalTokenUri,
  /** Foundry script inputs: reread by the scripts, never by the site. */
  POV_FORCE_REDEPLOY: optionalForceRedeploy,
  POV_CHAIN_NAME: optionalChainName,
  POV_DAILY_CAP: optionalDailyCap,
  ETHERSCAN_API_KEY: optionalText,
  /** Foundry's Routescan (Chiliscan) verifier key; unused by the site itself. */
  CHILIZ_VERIFIER_API_KEY: optionalText,
  RELAYER_PRIVATE_KEY: optionalPrivateKey,
  /** Refuse claims, and alert, while the relayer holds less than this on a chain. */
  RELAYER_MIN_BALANCE: optionalBalance,
  /** Where the low-balance alert is POSTed; a secret, like any webhook URL. */
  RELAYER_ALERT_WEBHOOK_URL: optionalHttpUrl,
  UPSTASH_REDIS_REST_URL: optionalHttpUrl,
  UPSTASH_REDIS_REST_TOKEN: optionalText,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: optionalText,
  TURNSTILE_SECRET_KEY: optionalText,
  /** Playwright only: reads the chain deployments from another folder. */
  POV_DEPLOYMENTS_DIR: optionalText,
  POV_STATES_PAGE: z.preprocess(unsetIfEmpty, z.literal("1").optional()),
  /** Playwright only: adds the self-approving mock wallet to the build. */
  E2E_MOCK_WALLET: z.preprocess(unsetIfEmpty, z.literal("1").optional()),
  GITHUB_TOKEN: optionalText,
  /** Playwright only: a recorded GitHub response read instead of the network. */
  GITHUB_FIXTURE_FILE: optionalText,
  RESEND_API_KEY: optionalText,
  CONTACT_FROM_EMAIL: optionalEmail,
  CONTACT_TO_EMAIL: optionalEmail,
});

/**
 * The development-only gallery switch, read on its own: no other variable can
 * make this page fail, and an invalid value simply keeps the page off.
 */
export function parsePovStatesPageFlag(
  source: Record<string, string | undefined> = process.env,
): boolean {
  const result = envSchema.shape.POV_STATES_PAGE.safeParse(source.POV_STATES_PAGE);
  return result.success && result.data === "1";
}

/**
 * The Playwright-only mock wallet, read on its own like the gallery switch.
 *
 * It adds a connector that approves itself and a window bridge the tests drive,
 * so a real deployment must never serve it. A Vercel production deployment
 * refuses the value loudly instead of shipping the mock to visitors.
 */
export function parseE2EMockWalletFlag(
  source: Record<string, string | undefined> = process.env,
): boolean {
  const result = envSchema.shape.E2E_MOCK_WALLET.safeParse(source.E2E_MOCK_WALLET);
  const enabled = result.success && result.data === "1";

  if (!enabled) {
    return false;
  }

  if (source.VERCEL_ENV === "production") {
    throw new EnvValidationError([
      {
        variable: "E2E_MOCK_WALLET",
        reason: "must stay unset on a production deployment",
      },
    ]);
  }

  return true;
}

export type EnvIssue = {
  variable: string;
  reason: string;
};

export class EnvValidationError extends Error {
  readonly issues: EnvIssue[];

  constructor(issues: EnvIssue[]) {
    super(`Invalid environment configuration: ${issues.map((issue) => issue.variable).join(", ")}`);
    this.name = "EnvValidationError";
    this.issues = issues;
  }
}

/** Validated environment plus the RPC endpoints discovered by chain id. */
export type ServerEnv = z.infer<typeof envSchema> & {
  rpcUrls: Readonly<Record<number, string>>;
};

function toIssue(issue: z.ZodIssue): EnvIssue {
  const variable = issue.path.length > 0 ? issue.path.join(".") : "environment";
  return { variable, reason: issue.message };
}

/**
 * Validate the environment. Pass a source to test it without touching
 * `process.env`.
 *
 * A production build must know its Reown project id: without it the connect
 * buttons would ship disabled. The id is public (it reaches the browser), but
 * failing here is clearer than a site silently missing its wallet.
 */
export function parseEnv(
  source: Record<string, string | undefined> = process.env,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): ServerEnv {
  const input: Record<string, string | undefined> = {};
  for (const name of Object.keys(envSchema.shape)) {
    input[name] = source[name];
  }

  const issues: EnvIssue[] = [];
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    issues.push(...parsed.error.issues.map(toIssue));
  } else if (nodeEnv === "production" && parsed.data.NEXT_PUBLIC_REOWN_PROJECT_ID === undefined) {
    issues.push({
      variable: "NEXT_PUBLIC_REOWN_PROJECT_ID",
      reason: "is required in a production build; it is public and safe to set in the environment",
    });
  }

  const rpcUrls: Record<number, string> = {};
  for (const [name, value] of Object.entries(source)) {
    const match = RPC_URL_KEY_PATTERN.exec(name);
    // Names that merely look related (RPC_URL_BASE_SEPOLIA, ...) are not chain-id keys.
    if (match === null) continue;

    const chainIdText = match[1] ?? "";
    const chainId = Number(chainIdText);
    if (!CHAIN_ID_PATTERN.test(chainIdText) || !Number.isSafeInteger(chainId)) {
      issues.push({
        variable: name,
        reason: "must be RPC_URL_<positive chain id> with no leading zeros",
      });
      continue;
    }

    const result = optionalHttpUrl.safeParse(value);
    if (!result.success) {
      const [issue] = result.error.issues;
      issues.push({ variable: name, reason: issue?.message ?? "is invalid" });
      continue;
    }
    if (result.data !== undefined) {
      rpcUrls[chainId] = result.data;
    }
  }

  if (!parsed.success || issues.length > 0) {
    throw new EnvValidationError(issues);
  }

  return { ...parsed.data, rpcUrls };
}

/**
 * The Turnstile secret, read on its own like the Reown id so a malformed
 * unrelated variable cannot decide whether the bot check runs. `undefined`
 * means the check cannot run: only a non-production process may carry on
 * without it (local dev and tests); a production one refuses, because a claim
 * route with no bot check would be open to scripts.
 */
export function getTurnstileSecret(
  source: Record<string, string | undefined> = process.env,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string | undefined {
  const parsed = envSchema.shape.TURNSTILE_SECRET_KEY.safeParse(source.TURNSTILE_SECRET_KEY);
  if (!parsed.success) {
    throw new EnvValidationError([
      { variable: "TURNSTILE_SECRET_KEY", reason: parsed.error.issues[0]?.message ?? "is invalid" },
    ]);
  }
  if (parsed.data === undefined && nodeEnv === "production") {
    throw new EnvValidationError([
      {
        variable: "TURNSTILE_SECRET_KEY",
        reason: "is required in production: the nonce route refuses requests it cannot bot-check",
      },
    ]);
  }
  return parsed.data;
}

/** The balance below which the relayer refuses claims, when `RELAYER_MIN_BALANCE` is unset. */
export const DEFAULT_RELAYER_MIN_BALANCE = "0.01";

export type RelayerConfig = {
  /** The relayer wallet's key. Server only: never log it, never return it. */
  privateKey: `0x${string}` | undefined;
  /** Native-currency units, e.g. "0.01". */
  minBalance: string;
  alertWebhookUrl: string | undefined;
};

/**
 * The relayer's three variables, read on their own like the Turnstile secret
 * so a malformed unrelated variable cannot stop a mint. The issues name the
 * variable and what is wrong, never the value (one of them is a key).
 */
export function getRelayerConfig(
  source: Record<string, string | undefined> = process.env,
): RelayerConfig {
  const issues: EnvIssue[] = [];
  const read = <
    K extends "RELAYER_PRIVATE_KEY" | "RELAYER_MIN_BALANCE" | "RELAYER_ALERT_WEBHOOK_URL",
  >(
    name: K,
  ) => {
    const parsed = envSchema.shape[name].safeParse(source[name]);
    if (!parsed.success) {
      issues.push({ variable: name, reason: parsed.error.issues[0]?.message ?? "is invalid" });
      return undefined;
    }
    return parsed.data;
  };
  const privateKey = read("RELAYER_PRIVATE_KEY") as `0x${string}` | undefined;
  const minBalance = read("RELAYER_MIN_BALANCE");
  const alertWebhookUrl = read("RELAYER_ALERT_WEBHOOK_URL");
  if (issues.length > 0) {
    throw new EnvValidationError(issues);
  }
  return {
    privateKey,
    minBalance: minBalance ?? DEFAULT_RELAYER_MIN_BALANCE,
    alertWebhookUrl,
  };
}

export type ContactConfig = {
  /** Server only: never log it, never return it. */
  apiKey: string;
  from: string;
  to: string;
};

/**
 * The contact form's three variables, read on their own like the relayer's so
 * a malformed unrelated variable cannot stop a message. `undefined` when any
 * is unset: the route then answers with its plain error state. The issues
 * name the variable and what is wrong, never the value (one is a key, and the
 * destination address is private).
 */
export function getContactConfig(
  source: Record<string, string | undefined> = process.env,
): ContactConfig | undefined {
  const issues: EnvIssue[] = [];
  const read = <K extends "RESEND_API_KEY" | "CONTACT_FROM_EMAIL" | "CONTACT_TO_EMAIL">(
    name: K,
  ) => {
    const parsed = envSchema.shape[name].safeParse(source[name]);
    if (!parsed.success) {
      issues.push({ variable: name, reason: parsed.error.issues[0]?.message ?? "is invalid" });
      return undefined;
    }
    return parsed.data;
  };
  const apiKey = read("RESEND_API_KEY");
  const from = read("CONTACT_FROM_EMAIL");
  const to = read("CONTACT_TO_EMAIL");
  if (issues.length > 0) {
    throw new EnvValidationError(issues);
  }
  if (apiKey === undefined || from === undefined || to === undefined) {
    return undefined;
  }
  return { apiKey, from, to };
}

/** Validated environment, read once per call. Only use on the server. */
export function getServerEnv(): ServerEnv {
  return parseEnv();
}

export type GitHubConfig = {
  /** Read-only token. Server only: never log it, never return it. */
  token: string | undefined;
  /** Playwright only: a recorded GraphQL response used instead of calling GitHub. */
  fixtureFile: string | undefined;
};

/**
 * The GitHub section's two variables, read on their own like the relayer's so a
 * malformed unrelated variable cannot take the page down. A missing token is
 * not an error: the section hides its numbers. The fixture file replaces the
 * network, so a Vercel production deployment refuses it loudly rather than
 * serve recorded data as the live account.
 */
export function getGitHubConfig(
  source: Record<string, string | undefined> = process.env,
): GitHubConfig {
  const issues: EnvIssue[] = [];
  const read = (name: "GITHUB_TOKEN" | "GITHUB_FIXTURE_FILE") => {
    const parsed = envSchema.shape[name].safeParse(source[name]);
    if (!parsed.success) {
      issues.push({ variable: name, reason: parsed.error.issues[0]?.message ?? "is invalid" });
      return undefined;
    }
    return parsed.data;
  };
  const token = read("GITHUB_TOKEN");
  const fixtureFile = read("GITHUB_FIXTURE_FILE");
  if (fixtureFile !== undefined && source.VERCEL_ENV === "production") {
    issues.push({
      variable: "GITHUB_FIXTURE_FILE",
      reason: "must stay unset on a production deployment",
    });
  }
  if (issues.length > 0) {
    throw new EnvValidationError(issues);
  }
  return { token, fixtureFile };
}

/**
 * The public Reown project id, read on its own so a malformed unrelated
 * variable cannot decide whether the wallet boots. Required in production.
 */
export function getReownProjectId(
  source: Record<string, string | undefined> = process.env,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string | undefined {
  const parsed = envSchema.shape.NEXT_PUBLIC_REOWN_PROJECT_ID.safeParse(
    source.NEXT_PUBLIC_REOWN_PROJECT_ID,
  );
  if (!parsed.success) {
    throw new EnvValidationError([
      {
        variable: "NEXT_PUBLIC_REOWN_PROJECT_ID",
        reason: parsed.error.issues[0]?.message ?? "is invalid",
      },
    ]);
  }
  if (parsed.data === undefined && nodeEnv === "production") {
    throw new EnvValidationError([
      {
        variable: "NEXT_PUBLIC_REOWN_PROJECT_ID",
        reason:
          "is required in a production build; it is public and safe to set in the environment",
      },
    ]);
  }
  return parsed.data;
}

export type LegalIdentifiers = {
  /** SIRET, 14 digits, or undefined while the owner has not set it. */
  businessId: string | undefined;
  /** Intra-community VAT number, or undefined while the owner has not set it. */
  vatId: string | undefined;
};

/**
 * The registration numbers the legal notice prints, read apart from `parseEnv`.
 * Both are public by nature (a SIRET is searchable in the national register).
 * A malformed value is never printed and never throws: its row is left out and
 * the variable's name (never its value) is logged, so a typo costs one row, not
 * the page.
 */
export function getLegalIdentifiers(
  source: Record<string, string | undefined> = process.env,
): LegalIdentifiers {
  const read = (variable: "LEGAL_BUSINESS_ID" | "LEGAL_VAT_ID"): string | undefined => {
    const parsed = legalEnvSchema.shape[variable].safeParse(source[variable]);
    if (parsed.success) {
      return parsed.data;
    }
    console.warn(
      `[legal] ${variable} ${parsed.error.issues[0]?.message ?? "is invalid"}; its row is left out of the legal notice.`,
    );
    return undefined;
  };

  return { businessId: read("LEGAL_BUSINESS_ID"), vatId: read("LEGAL_VAT_ID") };
}

/** Local fallback so a dev build has absolute URLs before SITE_URL is set. */
export const DEFAULT_SITE_URL = "http://localhost:3000";

/** Vercel's own host names, used when `SITE_URL` is not configured. */
const VERCEL_SITE_URL_VARIABLES = ["VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL"] as const;

/**
 * The public origin used by canonical links, the sitemap and robots.txt.
 *
 * Reads only `SITE_URL`, like `parsePovStatesPageFlag`: a malformed unrelated
 * variable must not stop every page from rendering. A production build that
 * knows no origin fails instead of shipping localhost URLs to crawlers.
 */
export function getSiteUrl(
  source: Record<string, string | undefined> = process.env,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): URL {
  const parsed = envSchema.shape.SITE_URL.safeParse(source.SITE_URL);
  if (!parsed.success) {
    // Parsing a single value has no field path, so name the variable here.
    throw new EnvValidationError(
      parsed.error.issues.map((issue) => ({ variable: "SITE_URL", reason: issue.message })),
    );
  }
  if (parsed.data !== undefined) {
    return new URL(parsed.data);
  }

  // Vercel publishes bare host names, so its deployments need no SITE_URL.
  for (const name of VERCEL_SITE_URL_VARIABLES) {
    const host = source[name]?.trim();
    if (host !== undefined && host !== "") {
      return new URL(`https://${host}`);
    }
  }

  if (nodeEnv === "production") {
    throw new EnvValidationError([
      { variable: "SITE_URL", reason: "is required to build the site's absolute URLs" },
    ]);
  }

  return new URL(DEFAULT_SITE_URL);
}
