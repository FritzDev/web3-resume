import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import { base, chiliz } from "viem/chains";
import { connectWallet, waitForHydration } from "./helpers";

/**
 * The claim card, end to end, with the wallet and the network mocked: the wagmi
 * mock connector (which signs, refuses or hangs on request), a stand-in for
 * Cloudflare's Turnstile script, the chains' RPC and the three claim routes. The
 * chains and their fake contracts come from `e2e/fixtures/deployments`.
 */

const FIRST_CHAIN = chiliz;
const SECOND_CHAIN = base;
const TX_HASH = `0x${"ab".repeat(32)}`;
const ONE = `0x${"0".repeat(63)}1`;
const ZERO = `0x${"0".repeat(64)}`;

type Api = {
  nonce: (route: Route, body: Record<string, unknown>) => Promise<void> | void;
  claim: (route: Route, body: Record<string, unknown>) => Promise<void> | void;
  status: (route: Route) => Promise<void> | void;
};

type Mocks = {
  balance: { value: string };
  nonceBodies: Record<string, unknown>[];
  claimBodies: Record<string, unknown>[];
  api: Api;
};

function json(route: Route, status: number, body: unknown, headers: Record<string, string> = {}) {
  return route.fulfill({
    status,
    contentType: "application/json",
    headers: { "cache-control": "no-store", ...headers },
    body: JSON.stringify(body),
  });
}

const fail =
  (status: number, error: string, extra: Record<string, unknown> = {}) =>
  (route: Route) =>
    json(route, status, { error, ...extra });

/** Pending once, then confirmed: the minting state is visible for one poll. */
function mintingApi(): { api: Api; polls: { count: number } } {
  const polls = { count: 0 };
  return {
    polls,
    api: {
      nonce: (route) =>
        json(route, 200, {
          nonce: `0x${"0".repeat(32)}${"1f".repeat(16)}`,
          deadline: 4_000_000_000,
        }),
      claim: (route) => json(route, 200, { txHash: TX_HASH }),
      status: (route) => {
        polls.count += 1;
        return polls.count === 1
          ? json(route, 200, { status: "pending", txHash: TX_HASH })
          : json(route, 200, { status: "confirmed", txHash: TX_HASH, tokenId: "128" });
      },
    },
  };
}

async function mockNetwork(page: Page, api: Api): Promise<Mocks> {
  const mocks: Mocks = { balance: { value: ZERO }, nonceBodies: [], claimBodies: [], api };

  // Cloudflare's script: renders nothing and answers `execute` with a fixed token.
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.turnstile = {
        callbacks: {},
        render(container, options) { this.callbacks.w1 = options; return "w1"; },
        reset() {},
        remove() {},
        execute(id) { setTimeout(() => this.callbacks[id].callback("e2e-token"), 0); },
      };`,
    }),
  );

  // The chains' public RPC: `balanceOf` answers with whatever the test set; anything else is empty.
  for (const chain of [FIRST_CHAIN, SECOND_CHAIN]) {
    await page.route(`${chain.rpcUrls.default.http[0]}**`, async (route) => {
      const request = route.request();
      if (request.method() !== "POST") return route.fulfill({ status: 204 });
      const body = request.postDataJSON() as
        | { id: number; method: string }
        | { id: number; method: string }[];
      const answer = ({ id, method }: { id: number; method: string }) => ({
        jsonrpc: "2.0",
        id,
        result:
          method === "eth_call" ? mocks.balance.value : method === "eth_chainId" ? "0x1" : "0x",
      });
      return json(route, 200, Array.isArray(body) ? body.map(answer) : answer(body));
    });
  }

  await page.route("**/api/pov/nonce", (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    mocks.nonceBodies.push(body);
    return api.nonce(route, body);
  });
  await page.route("**/api/pov/claim", (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    mocks.claimBodies.push(body);
    return api.claim(route, body);
  });
  await page.route("**/api/pov/status**", (route) => api.status(route));

  return mocks;
}

async function open(page: Page, path = "/en"): Promise<Locator> {
  await page.goto(path);
  await waitForHydration(page);
  await connectWallet(page);
  return page.locator("section#proof-of-visit .claim");
}

async function setMode(page: Page, mode: "default" | "terminal") {
  await page.locator("html").evaluate((element, value) => {
    element.setAttribute("data-mode", value);
  }, mode);
}

const state = (card: Locator, value: string, timeout = 10_000) =>
  expect(card).toHaveAttribute("data-state", value, { timeout });

test.describe("claim flow", () => {
  test("offers the chains, defaults to the wallet's chain and starts ready", async ({ page }) => {
    await mockNetwork(page, mintingApi().api);
    const card = await open(page);

    await state(card, "ready");
    await expect(card.getByRole("button", { name: FIRST_CHAIN.name })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(card.getByRole("button", { name: SECOND_CHAIN.name })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(card).toContainText("You only sign a message");
    await expect(card.getByRole("button", { name: "Claim for free" })).toBeEnabled();
  });

  test("walks ready → signing → minting → claimed and sends what the API needs", async ({
    page,
  }) => {
    const { api } = mintingApi();
    const mocks = await mockNetwork(page, api);
    const card = await open(page);
    await state(card, "ready");

    await page.evaluate(() => {
      if (window.__povE2E) window.__povE2E.signing = "hang";
    });
    await card.getByRole("button", { name: "Claim for free" }).click();

    await state(card, "signing");
    await expect(card.locator(".sig")).toContainText(`Claim Proof of Visit on ${FIRST_CHAIN.name}`);
    await expect(card.locator(".sig")).toContainText("Wallet: 0xf39F…2266");
    await expect(card.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(mocks.nonceBodies).toEqual([
      {
        address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
        chainId: FIRST_CHAIN.id,
        turnstileToken: "e2e-token",
      },
    ]);

    // Cancel gives the card back; claiming again, now signed, goes through.
    await card.getByRole("button", { name: "Cancel" }).click();
    await state(card, "ready");
    await page.evaluate(() => {
      if (window.__povE2E) window.__povE2E.signing = "approve";
    });
    await card.getByRole("button", { name: "Claim for free" }).click();

    await state(card, "minting");
    const txLink = card.locator(".tx a");
    await expect(txLink).toHaveAttribute("href", new RegExp(`/tx/${TX_HASH}$`));
    await expect(txLink).toHaveAttribute("target", "_blank");
    expect(mocks.claimBodies).toHaveLength(1);
    expect(mocks.claimBodies[0]).toMatchObject({
      chainId: FIRST_CHAIN.id,
      address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      signature: `0x${"11".repeat(65)}`,
    });

    await state(card, "claimed", 15_000);
    await expect(card.locator(".tok-n")).toHaveText("Token #128");
    const explorer = card.getByRole("link", { name: /^View on/ });
    await expect(explorer).toHaveAttribute("href", new RegExp(`/tx/${TX_HASH}$`));
    await expect(explorer).toHaveAttribute("target", "_blank");
  });

  test("shows wrong for another chain and switches the wallet", async ({ page }) => {
    await mockNetwork(page, mintingApi().api);
    const card = await open(page);
    await state(card, "ready");

    await card.getByRole("button", { name: SECOND_CHAIN.name }).click();
    await state(card, "wrong");
    await expect(card.getByRole("alert")).toContainText("Wrong network");

    await card.getByRole("button", { name: `Switch to ${SECOND_CHAIN.name}` }).click();
    await state(card, "ready");
    await expect(card.getByRole("button", { name: SECOND_CHAIN.name })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("shows rejected when the wallet refuses, and tries again", async ({ page }) => {
    const { api } = mintingApi();
    await mockNetwork(page, api);
    const card = await open(page);
    await state(card, "ready");

    await page.evaluate(() => {
      if (window.__povE2E) window.__povE2E.signing = "reject";
    });
    await card.getByRole("button", { name: "Claim for free" }).click();
    await state(card, "rejected");
    await expect(card.getByRole("alert")).toContainText("Nothing was sent");
    await expect(card.getByRole("button", { name: FIRST_CHAIN.name })).toBeVisible();

    await page.evaluate(() => {
      if (window.__povE2E) window.__povE2E.signing = "approve";
    });
    await card.getByRole("button", { name: "Try again" }).click();
    await state(card, "claimed", 15_000);
  });

  test("shows already before any signature when the wallet holds the token", async ({ page }) => {
    const mocks = await mockNetwork(page, mintingApi().api);
    mocks.balance.value = ONE;
    const card = await open(page);

    await state(card, "already");
    await expect(card).toContainText(`already holds Proof of Visit on ${FIRST_CHAIN.name}`);
    await expect(card.getByRole("link", { name: /^View on/ })).toHaveAttribute(
      "href",
      /\/address\/0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266$/,
    );
    expect(mocks.nonceBodies).toHaveLength(0);

    // The other chain is free to claim.
    mocks.balance.value = ZERO;
    await card.getByRole("button", { name: `Claim on ${SECOND_CHAIN.name} instead` }).click();
    await state(card, "wrong");
  });

  test("maps already_claimed from the API to already", async ({ page }) => {
    const { api } = mintingApi();
    await mockNetwork(page, { ...api, claim: fail(409, "already_claimed") });
    const card = await open(page);
    await state(card, "ready");

    await card.getByRole("button", { name: "Claim for free" }).click();
    await state(card, "already");
    await expect(card.getByRole("button", { name: /instead$/ })).toBeVisible();
  });

  test("counts a rate limit down, disables the button, then hands the card back", async ({
    page,
  }) => {
    const { api } = mintingApi();
    await mockNetwork(page, { ...api, nonce: fail(429, "rate_limited", { retryAfter: 3 }) });
    const card = await open(page);
    await state(card, "ready");

    await card.getByRole("button", { name: "Claim for free" }).click();
    await state(card, "rate");
    await expect(card.getByRole("alert")).toContainText("wait 3 seconds");
    const wait = card.getByRole("button", { name: /^Try again in \d s$/ });
    await expect(wait).toBeDisabled();

    await state(card, "ready", 8_000);
    await expect(card.getByRole("button", { name: "Claim for free" })).toBeEnabled();
  });

  test("maps the daily limit to daily with a disabled button", async ({ page }) => {
    const { api } = mintingApi();
    await mockNetwork(page, { ...api, claim: fail(429, "daily_limit") });
    const card = await open(page);
    await state(card, "ready");

    await card.getByRole("button", { name: "Claim for free" }).click();
    await state(card, "daily");
    await expect(card.getByRole("alert")).toContainText("Daily limit reached");
    await expect(card.getByRole("button", { name: "Claim for free" })).toBeDisabled();
  });

  test("shows error for any other failure, and Retry runs the claim again", async ({ page }) => {
    const { api } = mintingApi();
    let attempts = 0;
    await mockNetwork(page, {
      ...api,
      nonce: (route, body) => {
        attempts += 1;
        return attempts === 1 ? json(route, 502, { error: "error" }) : api.nonce(route, body);
      },
    });
    const card = await open(page);
    await state(card, "ready");

    await card.getByRole("button", { name: "Claim for free" }).click();
    await state(card, "error");
    await expect(card.getByRole("alert")).toContainText("Something went wrong");

    await card.getByRole("button", { name: "Retry" }).click();
    await state(card, "claimed", 15_000);
  });

  test("shows error when the mint fails on chain", async ({ page }) => {
    const { api } = mintingApi();
    await mockNetwork(page, {
      ...api,
      status: (route) => json(route, 200, { status: "failed", txHash: TX_HASH }),
    });
    const card = await open(page);
    await state(card, "ready");

    await card.getByRole("button", { name: "Claim for free" }).click();
    await state(card, "error", 15_000);
  });

  test("disconnect resets the card, whatever state it was in", async ({ page }) => {
    const { api } = mintingApi();
    await mockNetwork(page, { ...api, claim: fail(429, "daily_limit") });
    const card = await open(page);
    await state(card, "ready");
    await card.getByRole("button", { name: "Claim for free" }).click();
    await state(card, "daily");

    await page.evaluate(() => window.__povE2E?.disconnect());
    await state(card, "disconnected");
    await expect(card.locator(".seg")).toHaveCount(0);

    await page.evaluate(() => window.__povE2E?.connect());
    await state(card, "ready");
  });

  test("serves the claim states in French", async ({ page }) => {
    const { api } = mintingApi();
    await mockNetwork(page, { ...api, nonce: fail(429, "rate_limited", { retryAfter: 20 }) });
    const card = await open(page, "/fr");
    await state(card, "ready");
    await expect(card.getByRole("button", { name: "Réclamer gratuitement" })).toBeVisible();

    await card.getByRole("button", { name: "Réclamer gratuitement" }).click();
    await state(card, "rate");
    await expect(card.getByRole("alert")).toContainText("Patientez");
    await expect(card.getByRole("button", { name: /^Réessayer dans \d+ s$/ })).toBeDisabled();
  });

  for (const mode of ["default", "terminal"] as const) {
    test(`keeps 44 px targets and a readable card while minting in the ${mode} personality`, async ({
      page,
    }) => {
      const { api } = mintingApi();
      await mockNetwork(page, api);
      const card = await open(page);
      await setMode(page, mode);
      await state(card, "ready");

      await card.getByRole("button", { name: "Claim for free" }).click();
      await state(card, "minting");

      const heights = await card
        .locator("a, button:not([disabled])")
        .evaluateAll((controls) =>
          controls.map((control) => control.getBoundingClientRect().height),
        );
      expect(heights.length).toBeGreaterThan(0);
      for (const height of heights) {
        expect(height).toBeGreaterThanOrEqual(44);
      }

      const box = await card.boundingBox();
      const viewport = page.viewportSize();
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((viewport?.width ?? 0) + 0.5);
      await expect(card.locator(".tx")).toBeVisible();
    });
  }
});

test.describe("claim flow, reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("shows the final state without animation", async ({ page }) => {
    const { api } = mintingApi();
    await mockNetwork(page, api);
    const card = await open(page);
    await state(card, "ready");
    await card.getByRole("button", { name: "Claim for free" }).click();
    await state(card, "claimed", 15_000);

    const animations = await card
      .locator("*")
      .evaluateAll((elements) =>
        elements
          .map((element) => getComputedStyle(element).animationName)
          .filter((name) => name !== "none"),
      );
    expect(animations).toEqual([]);
  });
});
