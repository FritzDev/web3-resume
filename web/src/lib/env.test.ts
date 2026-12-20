import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RELAYER_MIN_BALANCE,
  DEFAULT_SITE_URL,
  EnvValidationError,
  envSchema,
  getContactConfig,
  getGitHubConfig,
  getLegalIdentifiers,
  getRelayerConfig,
  getReownProjectId,
  getSiteUrl,
  getTurnstileSecret,
  legalEnvSchema,
  parseE2EMockWalletFlag,
  parseEnv,
  parsePovStatesPageFlag,
} from "./env";

const INVALID_VALUE = "zzz";

function expectRejection(
  source: Record<string, string | undefined>,
  variable: string,
  nodeEnv?: string,
): EnvValidationError {
  try {
    parseEnv(source, nodeEnv);
  } catch (error) {
    expect(error).toBeInstanceOf(EnvValidationError);
    const rejection = error as EnvValidationError;
    expect(rejection.issues.map((issue) => issue.variable)).toContain(variable);
    return rejection;
  }
  throw new Error(`expected ${variable} to be rejected`);
}

describe("parseEnv", () => {
  it("accepts an empty environment", () => {
    expect(parseEnv({})).toEqual({ rpcUrls: {} });
  });

  it("requires the Reown project id only in production", () => {
    expect(parseEnv({}, "development")).toEqual({ rpcUrls: {} });
    expect(parseEnv({ NEXT_PUBLIC_REOWN_PROJECT_ID: "public-test-id" }, "production")).toEqual({
      NEXT_PUBLIC_REOWN_PROJECT_ID: "public-test-id",
      rpcUrls: {},
    });

    const error = expectRejection({}, "NEXT_PUBLIC_REOWN_PROJECT_ID", "production");
    expect(error.message).not.toContain("public-test-id");
  });

  it("reads the public Reown project id on its own, trimming an empty value", () => {
    expect(getReownProjectId({}, "development")).toBeUndefined();
    expect(
      getReownProjectId({ NEXT_PUBLIC_REOWN_PROJECT_ID: "  " }, "development"),
    ).toBeUndefined();
    expect(
      getReownProjectId({ NEXT_PUBLIC_REOWN_PROJECT_ID: " public-test-id " }, "development"),
    ).toBe("public-test-id");
    expect(() => getReownProjectId({}, "production")).toThrow(EnvValidationError);
  });

  it("reads the legal identifiers on their own, normalising spaces and case", () => {
    expect(getLegalIdentifiers({})).toEqual({ businessId: undefined, vatId: undefined });
    expect(getLegalIdentifiers({ LEGAL_BUSINESS_ID: "  ", LEGAL_VAT_ID: "" })).toEqual({
      businessId: undefined,
      vatId: undefined,
    });
    expect(
      getLegalIdentifiers({
        LEGAL_BUSINESS_ID: " 123 456 789 00012 ",
        LEGAL_VAT_ID: "fr 12 345 678 901",
      }),
    ).toEqual({ businessId: "12345678900012", vatId: "FR12345678901" });
  });

  it("leaves out a malformed legal identifier, logs its name and never its value", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      expect(
        getLegalIdentifiers({ LEGAL_BUSINESS_ID: "98765", LEGAL_VAT_ID: "FR987-secret" }),
      ).toEqual({ businessId: undefined, vatId: undefined });
      const logged = warn.mock.calls.map((call) => String(call[0])).join("\n");
      expect(logged).toContain("LEGAL_BUSINESS_ID");
      expect(logged).toContain("LEGAL_VAT_ID");
      expect(logged).not.toContain("98765");
      expect(logged).not.toContain("FR987");
      expect(logged).not.toContain("secret");

      // One bad row does not take the other with it.
      expect(
        getLegalIdentifiers({ LEGAL_BUSINESS_ID: "12345", LEGAL_VAT_ID: "FR12345678901" }),
      ).toEqual({ businessId: undefined, vatId: "FR12345678901" });
    } finally {
      warn.mockRestore();
    }
  });

  it.each([
    ["123-456-789-00012", "12345678900012"],
    ["123.456.789.00012", "12345678900012"],
  ])("accepts the SIRET written as %s", (written, canonical) => {
    expect(getLegalIdentifiers({ LEGAL_BUSINESS_ID: written }).businessId).toBe(canonical);
  });

  it.each([
    ["FR-12345678901", "FR12345678901"],
    ["fr 1a 123 456 789", "FR1A123456789"],
  ])("accepts the VAT number written as %s", (written, canonical) => {
    expect(getLegalIdentifiers({ LEGAL_VAT_ID: written }).vatId).toBe(canonical);
  });

  it.each(["FR123", "DE123456789", "FR1234567890", "FR123456789012"])(
    "rejects the VAT number %s",
    (written) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      try {
        expect(getLegalIdentifiers({ LEGAL_VAT_ID: written }).vatId).toBeUndefined();
      } finally {
        warn.mockRestore();
      }
    },
  );

  it("does not let a malformed legal identifier fail parseEnv", () => {
    expect(() =>
      parseEnv({ LEGAL_VAT_ID: "FR123", LEGAL_BUSINESS_ID: "!!" }, "development"),
    ).not.toThrow();
  });

  it("reads the Turnstile secret on its own and requires it in production", () => {
    expect(getTurnstileSecret({}, "development")).toBeUndefined();
    expect(getTurnstileSecret({ TURNSTILE_SECRET_KEY: "  " }, "test")).toBeUndefined();
    expect(getTurnstileSecret({ TURNSTILE_SECRET_KEY: " fake-secret " }, "production")).toBe(
      "fake-secret",
    );
    const error = (() => {
      try {
        getTurnstileSecret({ UNRELATED: "x" }, "production");
      } catch (caught) {
        return caught as EnvValidationError;
      }
      throw new Error("expected a rejection");
    })();
    expect(error).toBeInstanceOf(EnvValidationError);
    expect(error.issues.map((issue) => issue.variable)).toEqual(["TURNSTILE_SECRET_KEY"]);
  });

  it("treats empty and whitespace-only values as unset", () => {
    expect(
      parseEnv({
        RPC_URL_88882: "   ",
        POV_ADMIN: "",
        UPSTASH_REDIS_REST_URL: "",
      }),
    ).toEqual({ rpcUrls: {} });
  });

  it("accepts a complete valid environment", () => {
    const env = parseEnv({
      NEXT_PUBLIC_REOWN_PROJECT_ID: "test",
      NEXT_PUBLIC_POV_CHAIN_IDS: "88882,84532",
      RPC_URL_88882: "https://rpc.example.test/88882",
      RPC_URL_84532: "https://rpc.example.test/84532",
      POV_ADMIN: `0x${"1".repeat(40)}`,
      POV_MINTER: `0x${"2".repeat(40)}`,
      POV_TOKEN_URI: "ipfs://bafybeigdyrzt",
      POV_FORCE_REDEPLOY: "true",
      POV_CHAIN_NAME: "Base Sepolia",
      POV_DAILY_CAP: "100",
      ETHERSCAN_API_KEY: "test",
      RELAYER_PRIVATE_KEY: `0x${"3".repeat(64)}`,
      UPSTASH_REDIS_REST_URL: "https://redis.example.test",
      UPSTASH_REDIS_REST_TOKEN: "test",
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "test",
      TURNSTILE_SECRET_KEY: "test",
      POV_STATES_PAGE: "1",
      GITHUB_TOKEN: "test",
      RESEND_API_KEY: "test",
      CONTACT_FROM_EMAIL: "from@example.test",
      CONTACT_TO_EMAIL: "to@example.test",
    });

    expect(env.NEXT_PUBLIC_POV_CHAIN_IDS).toEqual([88882, 84532]);
    expect(env.POV_STATES_PAGE).toBe("1");
    expect(env.rpcUrls).toEqual({
      88882: "https://rpc.example.test/88882",
      84532: "https://rpc.example.test/84532",
    });
  });

  it("rejects a malformed RPC URL", () => {
    const error = expectRejection({ RPC_URL_88882: INVALID_VALUE }, "RPC_URL_88882");
    expect(error.message).not.toContain(INVALID_VALUE);
  });

  it("rejects a non-http RPC URL", () => {
    expectRejection({ RPC_URL_88882: "ftp://rpc.example.test" }, "RPC_URL_88882");
  });

  it("rejects an RPC URL key with a leading zero or a zero chain id", () => {
    expectRejection({ RPC_URL_088882: "https://rpc.example.test" }, "RPC_URL_088882");
    expectRejection({ RPC_URL_0: "https://rpc.example.test" }, "RPC_URL_0");
  });

  it("ignores RPC URL names that are not chain ids", () => {
    expect(
      parseEnv({
        RPC_URL_BASE_SEPOLIA: "https://rpc.example.test",
        RPC_URL_FOO: "https://rpc.example.test",
        RPC_URL_: "",
      }),
    ).toEqual({ rpcUrls: {} });
  });

  it("accepts ipfs, https and ar token URIs but only an http(s) Redis URL", () => {
    for (const uri of ["ipfs://bafybeigdyrzt", "https://example.test/token.json", "ar://abc123"]) {
      expect(parseEnv({ POV_TOKEN_URI: uri }).POV_TOKEN_URI).toBe(uri);
    }
    expectRejection({ UPSTASH_REDIS_REST_URL: "file:///etc/passwd" }, "UPSTASH_REDIS_REST_URL");
  });

  it("rejects a token URI whose scheme is not on the allowlist", () => {
    for (const uri of [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "data:text/plain,hello",
      "ftp://example.test/token.json",
    ]) {
      const error = expectRejection({ POV_TOKEN_URI: uri }, "POV_TOKEN_URI");
      expect(error.message).not.toContain(uri);
      expect(JSON.stringify(error.issues)).not.toContain(uri);
    }
  });

  it("rejects a token URI with an allowlisted scheme but no //", () => {
    expectRejection({ POV_TOKEN_URI: "https:example.test/token.json" }, "POV_TOKEN_URI");
  });

  it("rejects a malformed chain id list", () => {
    const error = expectRejection(
      { NEXT_PUBLIC_POV_CHAIN_IDS: INVALID_VALUE },
      "NEXT_PUBLIC_POV_CHAIN_IDS",
    );
    expect(error.message).not.toContain(INVALID_VALUE);
  });

  it("rejects a non-positive chain id", () => {
    expectRejection({ NEXT_PUBLIC_POV_CHAIN_IDS: "88882,0" }, "NEXT_PUBLIC_POV_CHAIN_IDS");
  });

  it("rejects a chain id with a leading zero", () => {
    expectRejection({ NEXT_PUBLIC_POV_CHAIN_IDS: "088882" }, "NEXT_PUBLIC_POV_CHAIN_IDS");
  });

  it("rejects a repeated chain id", () => {
    expectRejection(
      { NEXT_PUBLIC_POV_CHAIN_IDS: "88882,84532,88882" },
      "NEXT_PUBLIC_POV_CHAIN_IDS",
    );
  });

  it("rejects a malformed admin address", () => {
    expectRejection({ POV_ADMIN: INVALID_VALUE }, "POV_ADMIN");
  });

  it("rejects a malformed minter address", () => {
    expectRejection({ POV_MINTER: `0x${"z".repeat(40)}` }, "POV_MINTER");
  });

  it("rejects a malformed relayer private key", () => {
    const error = expectRejection({ RELAYER_PRIVATE_KEY: INVALID_VALUE }, "RELAYER_PRIVATE_KEY");
    expect(error.message).not.toContain(INVALID_VALUE);
  });

  it("rejects a malformed token URI", () => {
    expectRejection({ POV_TOKEN_URI: INVALID_VALUE }, "POV_TOKEN_URI");
  });

  it("accepts and rejects the same token URIs as the Solidity token-URI test", () => {
    // Mirrors contracts/test/ScriptInputs.t.sol and Deployments.isTokenUri,
    // plus the JSON-safety rule of ScriptInputs._requireJsonSafe.
    const accepted = [
      "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
      "https://example.com/metadata.json",
      "ar://lNn0SqQItW8Ttz8jGQ9GbnT2qfz0QkAJJlWtS31cJzg",
    ];
    for (const uri of accepted) {
      expect(parseEnv({ POV_TOKEN_URI: uri }).POV_TOKEN_URI).toBe(uri);
    }

    const rejected = [
      "ipfs://",
      "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
      "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi space",
      'ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"',
      "ipfs://bafy\\beig",
      "ipfs://bafy\nbeig",
      "IPFS://x",
      "HTTPS://example.test/token.json",
      "Ar://abc123",
      " ipfs://bafybeigdyrzt",
      "ipfs://bafybeigdyrzt ",
      "\tipfs://bafybeigdyrzt",
    ];
    for (const uri of rejected) {
      const error = expectRejection({ POV_TOKEN_URI: uri }, "POV_TOKEN_URI");
      expect(error.message).not.toContain(uri);
    }
  });

  it("accepts only true or unset for POV_FORCE_REDEPLOY, like the deploy script", () => {
    expect(parseEnv({ POV_FORCE_REDEPLOY: "true" }).POV_FORCE_REDEPLOY).toBe("true");
    expect(parseEnv({ POV_FORCE_REDEPLOY: "" }).POV_FORCE_REDEPLOY).toBeUndefined();
    // ScriptInputs.force compares against the exact string, so any other value
    // would be silently ignored and the recorded contract kept, not redeployed.
    expectRejection({ POV_FORCE_REDEPLOY: "TRUE" }, "POV_FORCE_REDEPLOY");
    expectRejection({ POV_FORCE_REDEPLOY: "yes" }, "POV_FORCE_REDEPLOY");
  });

  it("rejects a POV_CHAIN_NAME that would corrupt the deployment record's JSON", () => {
    expect(parseEnv({ POV_CHAIN_NAME: "" }).POV_CHAIN_NAME).toBeUndefined();
    for (const name of ['Test "Chain"', "Back\\slash", "New\nline"]) {
      const error = expectRejection({ POV_CHAIN_NAME: name }, "POV_CHAIN_NAME");
      expect(error.message).not.toContain(name);
      expect(JSON.stringify(error.issues)).not.toContain(name);
    }
  });

  it("accepts a plain decimal POV_DAILY_CAP, 0 included, like the SetDailyCap script", () => {
    expect(parseEnv({ POV_DAILY_CAP: "100" }).POV_DAILY_CAP).toBe("100");
    // 0 pauses minting and is a valid operator choice.
    expect(parseEnv({ POV_DAILY_CAP: "0" }).POV_DAILY_CAP).toBe("0");
    expect(parseEnv({ POV_DAILY_CAP: "" }).POV_DAILY_CAP).toBeUndefined();
    // ScriptInputs.dailyCap reads a plain decimal only, so anything else
    // would be silently unusable by the script that needs it. The value
    // is kept verbatim, like `POV_TOKEN_URI`: the script reverts on any
    // whitespace, so `" 100 "` fails here too instead of being trimmed
    // into a value the script would refuse.
    expectRejection({ POV_DAILY_CAP: "-1" }, "POV_DAILY_CAP");
    expectRejection({ POV_DAILY_CAP: "1e3" }, "POV_DAILY_CAP");
    expectRejection({ POV_DAILY_CAP: "0x10" }, "POV_DAILY_CAP");
    expectRejection({ POV_DAILY_CAP: " 100 " }, "POV_DAILY_CAP");
    expectRejection(
      {
        POV_DAILY_CAP:
          "115792089237316195423570985008687907853269984665640564039457584007913129639936",
      },
      "POV_DAILY_CAP",
    );
  });

  it("rejects a malformed Redis URL", () => {
    expectRejection({ UPSTASH_REDIS_REST_URL: INVALID_VALUE }, "UPSTASH_REDIS_REST_URL");
  });

  it("accepts only 1 or unset for POV_STATES_PAGE", () => {
    expect(parseEnv({ POV_STATES_PAGE: "1" }).POV_STATES_PAGE).toBe("1");
    expect(parseEnv({ POV_STATES_PAGE: "" }).POV_STATES_PAGE).toBeUndefined();
    expectRejection({ POV_STATES_PAGE: "true" }, "POV_STATES_PAGE");
  });

  it("reads the gallery switch alone, ignoring the rest of the environment", () => {
    // A malformed unrelated variable must not throw here: the dev page would
    // answer 500 instead of the 404 it owes in production.
    expect(parsePovStatesPageFlag({ POV_STATES_PAGE: "1", CONTACT_TO_EMAIL: INVALID_VALUE })).toBe(
      true,
    );
    expect(parsePovStatesPageFlag({})).toBe(false);
    expect(parsePovStatesPageFlag({ POV_STATES_PAGE: "true" })).toBe(false);
  });

  it("accepts only 1 or unset for E2E_MOCK_WALLET", () => {
    expect(parseEnv({ E2E_MOCK_WALLET: "1" }).E2E_MOCK_WALLET).toBe("1");
    expect(parseEnv({ E2E_MOCK_WALLET: "" }).E2E_MOCK_WALLET).toBeUndefined();
    expectRejection({ E2E_MOCK_WALLET: "true" }, "E2E_MOCK_WALLET");
  });

  it("reads the mock wallet switch alone and refuses it on a Vercel production deployment", () => {
    expect(parseE2EMockWalletFlag({ E2E_MOCK_WALLET: "1", CONTACT_TO_EMAIL: INVALID_VALUE })).toBe(
      true,
    );
    expect(parseE2EMockWalletFlag({ E2E_MOCK_WALLET: "1", VERCEL_ENV: "preview" })).toBe(true);
    expect(parseE2EMockWalletFlag({})).toBe(false);
    expect(parseE2EMockWalletFlag({ E2E_MOCK_WALLET: "true" })).toBe(false);

    // The mock connector approves itself, so a production deployment fails
    // instead of serving it.
    try {
      parseE2EMockWalletFlag({ E2E_MOCK_WALLET: "1", VERCEL_ENV: "production" });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const rejection = error as EnvValidationError;
      expect(rejection.issues.map((issue) => issue.variable)).toEqual(["E2E_MOCK_WALLET"]);
      return;
    }
    throw new Error("expected E2E_MOCK_WALLET to be refused in production");
  });

  it("rejects a malformed contact address", () => {
    const error = expectRejection({ CONTACT_TO_EMAIL: INVALID_VALUE }, "CONTACT_TO_EMAIL");
    expect(error.message).not.toContain(INVALID_VALUE);
  });

  it("reads SITE_URL for absolute links and falls back to localhost outside production", () => {
    expect(getSiteUrl({ SITE_URL: "https://resume.test" }, "production").origin).toBe(
      "https://resume.test",
    );
    expect(getSiteUrl({}, "development").toString()).toBe(`${DEFAULT_SITE_URL}/`);
  });

  it("reads SITE_URL alone, so a malformed unrelated variable cannot break it", () => {
    const source = { POV_ADMIN: INVALID_VALUE, RPC_URL_84532: INVALID_VALUE };

    expect(getSiteUrl(source, "development").origin).toBe(DEFAULT_SITE_URL);
    expect(getSiteUrl({ ...source, SITE_URL: "https://resume.test" }, "development").origin).toBe(
      "https://resume.test",
    );
  });

  it("names only SITE_URL when it is malformed itself", () => {
    try {
      getSiteUrl({ SITE_URL: INVALID_VALUE, POV_ADMIN: INVALID_VALUE }, "development");
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const rejection = error as EnvValidationError;
      expect([...new Set(rejection.issues.map((issue) => issue.variable))]).toEqual(["SITE_URL"]);
      return;
    }
    throw new Error("expected SITE_URL to be rejected");
  });

  it("refuses to guess the origin in production", () => {
    expect(() => getSiteUrl({}, "production")).toThrow(EnvValidationError);
    expect(
      getSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "resume.example.test" }, "production").origin,
    ).toBe("https://resume.example.test");
    expect(getSiteUrl({ VERCEL_URL: "preview.example.test" }, "production").origin).toBe(
      "https://preview.example.test",
    );
    // SITE_URL wins over the deployment host names Vercel provides.
    expect(
      getSiteUrl(
        { SITE_URL: "https://resume.test", VERCEL_URL: "preview.example.test" },
        "production",
      ).origin,
    ).toBe("https://resume.test");
  });

  it("rejects a SITE_URL that is not an http(s) URL or not a bare origin", () => {
    expectRejection({ SITE_URL: INVALID_VALUE }, "SITE_URL");
    expectRejection({ SITE_URL: "ftp://resume.test" }, "SITE_URL");
    expectRejection({ SITE_URL: "https://resume.test/resume" }, "SITE_URL");
    expectRejection({ SITE_URL: "https://resume.test/?a=1" }, "SITE_URL");
  });

  it("reports every invalid variable without leaking a value", () => {
    const error = expectRejection(
      {
        POV_ADMIN: INVALID_VALUE,
        CONTACT_FROM_EMAIL: INVALID_VALUE,
        RPC_URL_84532: INVALID_VALUE,
      },
      "POV_ADMIN",
    );

    expect(error.issues.map((issue) => issue.variable).sort()).toEqual([
      "CONTACT_FROM_EMAIL",
      "POV_ADMIN",
      "RPC_URL_84532",
    ]);
    expect(error.message).not.toContain(INVALID_VALUE);
    expect(JSON.stringify(error.issues)).not.toContain(INVALID_VALUE);
  });

  it("keeps every variable from .env.example in the schema", () => {
    const example = readFileSync(new URL("../../../.env.example", import.meta.url), "utf8");
    const names = example
      .split("\n")
      .map((line) => /^([A-Z0-9_]+)=/.exec(line)?.[1])
      .filter((name): name is string => name !== undefined);

    const schemaNames = new Set([
      ...Object.keys(envSchema.shape),
      ...Object.keys(legalEnvSchema.shape),
    ]);
    const missing = names.filter(
      (name) => !schemaNames.has(name) && !/^RPC_URL_[0-9]+$/.test(name),
    );

    expect(missing).toEqual([]);
  });
});

describe("getRelayerConfig", () => {
  // A throwaway key made up for this test: 32 bytes, never funded or used.
  const KEY = `0x${"11".repeat(32)}`;

  it("defaults to no key, the default threshold and no webhook", () => {
    expect(getRelayerConfig({})).toEqual({
      privateKey: undefined,
      minBalance: DEFAULT_RELAYER_MIN_BALANCE,
      alertWebhookUrl: undefined,
    });
    expect(getRelayerConfig({ RELAYER_PRIVATE_KEY: "", RELAYER_MIN_BALANCE: "  " })).toEqual({
      privateKey: undefined,
      minBalance: DEFAULT_RELAYER_MIN_BALANCE,
      alertWebhookUrl: undefined,
    });
  });

  it("reads the three variables", () => {
    expect(
      getRelayerConfig({
        RELAYER_PRIVATE_KEY: KEY,
        RELAYER_MIN_BALANCE: "0.05",
        RELAYER_ALERT_WEBHOOK_URL: "https://hooks.test/services/abc",
      }),
    ).toEqual({
      privateKey: KEY,
      minBalance: "0.05",
      alertWebhookUrl: "https://hooks.test/services/abc",
    });
  });

  it.each(["abc", "-1", "1e3", "0.", ".5", "1.0000000000000000001", "1,5"])(
    "refuses the threshold %s",
    (value) => {
      expect(() => getRelayerConfig({ RELAYER_MIN_BALANCE: value })).toThrow(EnvValidationError);
    },
  );

  it("refuses a key that is not 32 bytes of hex, without echoing it", () => {
    const bad = `0x${"ab".repeat(31)}`;
    try {
      getRelayerConfig({ RELAYER_PRIVATE_KEY: bad });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const issues = (error as EnvValidationError).issues;
      expect(issues.map((issue) => issue.variable)).toEqual(["RELAYER_PRIVATE_KEY"]);
      expect(JSON.stringify(issues)).not.toContain(bad);
      expect((error as Error).message).not.toContain(bad);
    }
  });

  it("names every bad variable and refuses a webhook that is not an http(s) URL", () => {
    try {
      getRelayerConfig({
        RELAYER_MIN_BALANCE: "x",
        RELAYER_ALERT_WEBHOOK_URL: "javascript:alert(1)",
      });
      expect.unreachable();
    } catch (error) {
      expect((error as EnvValidationError).issues.map((issue) => issue.variable)).toEqual([
        "RELAYER_MIN_BALANCE",
        "RELAYER_ALERT_WEBHOOK_URL",
      ]);
    }
  });

  it("is not stopped by an unrelated malformed variable", () => {
    expect(() => getRelayerConfig({ POV_ADMIN: INVALID_VALUE })).not.toThrow();
  });

  it("is part of the full environment check too", () => {
    expectRejection({ RELAYER_MIN_BALANCE: INVALID_VALUE }, "RELAYER_MIN_BALANCE");
    expectRejection({ RELAYER_ALERT_WEBHOOK_URL: INVALID_VALUE }, "RELAYER_ALERT_WEBHOOK_URL");
  });
});

describe("getContactConfig", () => {
  const complete = {
    RESEND_API_KEY: "re_fake_key_for_tests",
    CONTACT_FROM_EMAIL: "site@example.test",
    CONTACT_TO_EMAIL: "inbox@example.test",
  };

  it("reads the three variables", () => {
    expect(getContactConfig(complete)).toEqual({
      apiKey: "re_fake_key_for_tests",
      from: "site@example.test",
      to: "inbox@example.test",
    });
  });

  it("is undefined while any of them is unset or blank", () => {
    expect(getContactConfig({})).toBeUndefined();
    for (const name of Object.keys(complete)) {
      expect(getContactConfig({ ...complete, [name]: undefined })).toBeUndefined();
      expect(getContactConfig({ ...complete, [name]: "  " })).toBeUndefined();
    }
  });

  it("names the variable it refuses and never its value", () => {
    try {
      getContactConfig({ ...complete, CONTACT_TO_EMAIL: "not-an-address" });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const issues = (error as EnvValidationError).issues;
      expect(issues.map((issue) => issue.variable)).toEqual(["CONTACT_TO_EMAIL"]);
      expect(JSON.stringify(issues)).not.toContain("not-an-address");
      return;
    }
    throw new Error("expected the address to be refused");
  });

  it("is not stopped by a malformed unrelated variable", () => {
    expect(getContactConfig({ ...complete, SITE_URL: "zzz" })).toBeDefined();
  });
});

describe("getGitHubConfig", () => {
  it("is empty when nothing is set: the section then shows the profile link only", () => {
    expect(getGitHubConfig({})).toEqual({ token: undefined, fixtureFile: undefined });
    expect(getGitHubConfig({ GITHUB_TOKEN: "  ", GITHUB_FIXTURE_FILE: "" })).toEqual({
      token: undefined,
      fixtureFile: undefined,
    });
  });

  it("reads the token and the Playwright fixture file", () => {
    expect(
      getGitHubConfig({ GITHUB_TOKEN: " fixture-credential ", GITHUB_FIXTURE_FILE: "/tmp/a.json" }),
    ).toEqual({ token: "fixture-credential", fixtureFile: "/tmp/a.json" });
  });

  it("refuses the fixture file on a Vercel production deployment, naming no value", () => {
    try {
      getGitHubConfig({
        GITHUB_TOKEN: "fixture-credential",
        GITHUB_FIXTURE_FILE: "/tmp/a.json",
        VERCEL_ENV: "production",
      });
      throw new Error("expected the fixture file to be refused");
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const rejection = error as EnvValidationError;
      expect(rejection.issues.map((issue) => issue.variable)).toEqual(["GITHUB_FIXTURE_FILE"]);
      expect(JSON.stringify(rejection.issues)).not.toContain("fixture-credential");
      expect(JSON.stringify(rejection.issues)).not.toContain("/tmp/a.json");
    }
  });

  it("allows the fixture file on a preview deployment and in development", () => {
    for (const VERCEL_ENV of ["preview", "development", undefined]) {
      expect(getGitHubConfig({ GITHUB_FIXTURE_FILE: "/tmp/a.json", VERCEL_ENV }).fixtureFile).toBe(
        "/tmp/a.json",
      );
    }
  });
});
