// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RegisteredChain } from "@/lib/chains";
import type { WalletActions } from "@/lib/wallet/types";
import { type ClaimFlow, useClaimFlow } from "./use-claim-flow";
import { WalletContext, type WalletContextValue } from "./wallet-provider";

const widget = vi.hoisted(() => ({
  token: vi.fn(async () => "turnstile-token"),
  dispose: vi.fn(),
  create: vi.fn(),
}));

vi.mock("@/lib/pov/turnstile-widget", () => ({
  createTurnstileWidget: (...parameters: unknown[]) => {
    widget.create(...parameters);
    return { token: widget.token, dispose: widget.dispose };
  },
}));

const WALLET = "0x00000000000000000000000000000000000a11ce" as const;
const TX = `0x${"ab".repeat(32)}` as const;
const NONCE = `0x${"0".repeat(32)}${"1f".repeat(16)}`;

function chain(id: number, contractAddress: `0x${string}` | null): RegisteredChain {
  return {
    id,
    name: `Chain ${id}`,
    explorer: "Scan",
    explorerUrl: `https://scan.test/${id}`,
    badge: "var(--color-accent)",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrl: "https://rpc.test",
    contractAddress,
  };
}

const CONTRACT = "0x00000000000000000000000000000000000b0b00" as const;
const CHAINS = [chain(1001, CONTRACT), chain(1002, CONTRACT)] as const;
const NO_CONTRACT = [chain(1001, null)] as const;

function makeActions(overrides: Partial<WalletActions> = {}): WalletActions {
  return {
    switchChain: vi.fn(async () => undefined),
    signTypedData: vi.fn(async () => `0x${"11".repeat(65)}` as const),
    balanceOf: vi.fn(async () => 0n),
    ...overrides,
  };
}

function wallet(
  actions: WalletActions | null,
  chainId = 1001,
  connected = true,
): WalletContextValue {
  return {
    open: null,
    reason: null,
    actions,
    account: connected ? { address: WALLET, chainId, chainName: null, disconnect: vi.fn() } : null,
  };
}

const flowRef: { current: ClaimFlow | null } = { current: null };

function Probe({ chains = CHAINS }: { chains?: readonly [RegisteredChain, ...RegisteredChain[]] }) {
  flowRef.current = useClaimFlow({ chains, defaultChainId: chains[0].id });
  return <div ref={flowRef.current.challengeRef} />;
}

function flow(): ClaimFlow {
  if (flowRef.current === null) throw new Error("not rendered");
  return flowRef.current;
}

function mount(
  value: WalletContextValue,
  chains?: readonly [RegisteredChain, ...RegisteredChain[]],
) {
  const view = render(
    <WalletContext.Provider value={value}>
      <Probe chains={chains} />
    </WalletContext.Provider>,
  );
  return {
    ...view,
    update: (next: WalletContextValue) =>
      view.rerender(
        <WalletContext.Provider value={next}>
          <Probe chains={chains} />
        </WalletContext.Provider>,
      ),
  };
}

function route(handlers: Record<string, () => Response>) {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).split("?")[0] as string;
    const handler = handlers[path];
    if (handler === undefined) throw new Error(`unexpected request ${path}`);
    return handler();
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

const ok = (body: unknown) => () => Response.json(body);
const failing = (status: number, body: unknown) => () => Response.json(body, { status });

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
  widget.token.mockClear();
  widget.dispose.mockClear();
  widget.create.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("useClaimFlow", () => {
  it("is disconnected without a wallet", async () => {
    mount(wallet(null, 1001, false));
    await settle();

    expect(flow().state).toBe("disconnected");
  });

  it("starts ready on the wallet's chain when it is one of the site's", async () => {
    mount(wallet(makeActions(), 1002));
    await settle();

    expect(flow().selectedChainId).toBe(1002);
    expect(flow().state).toBe("ready");
  });

  it("keeps the default chain when the wallet is on another network", async () => {
    mount(wallet(makeActions(), 999));
    await settle();

    expect(flow().selectedChainId).toBe(1001);
    expect(flow().state).toBe("wrong");
  });

  it("shows wrong for a chain the wallet is not on, and asks the wallet to switch", async () => {
    const actions = makeActions();
    mount(wallet(actions, 1001));
    await settle();

    act(() => flow().selectChain(1002));
    await settle();
    expect(flow().state).toBe("wrong");

    act(() => flow().switchChain());
    expect(actions.switchChain).toHaveBeenCalledWith(1002);
  });

  it("leaves the card on wrong when the wallet refuses to switch", async () => {
    const actions = makeActions({
      switchChain: vi.fn(async () => {
        throw new Error("refused");
      }),
    });
    mount(wallet(actions, 999));
    await settle();

    act(() => flow().switchChain());
    await settle();

    expect(flow().state).toBe("wrong");
  });

  it("shows already, with the wallet's explorer page, when balanceOf is above zero", async () => {
    const actions = makeActions({ balanceOf: vi.fn(async () => 1n) });
    mount(wallet(actions));
    await settle();

    expect(actions.balanceOf).toHaveBeenCalledWith(1001, CONTRACT, WALLET);
    expect(flow().state).toBe("already");
    expect(flow().explorerUrl).toBe(`https://scan.test/1001/address/${WALLET}`);
  });

  it("stays ready when the balance cannot be read", async () => {
    const actions = makeActions({
      balanceOf: vi.fn(async () => {
        throw new Error("rpc down");
      }),
    });
    mount(wallet(actions));
    await settle();

    expect(flow().state).toBe("ready");
  });

  it("does not read the balance of a chain without a contract", async () => {
    const actions = makeActions();
    mount(wallet(actions), NO_CONTRACT);
    await settle();

    expect(actions.balanceOf).not.toHaveBeenCalled();
  });

  it("claims end to end and reports the token with the transaction link", async () => {
    let polls = 0;
    const fetcher = route({
      "/api/pov/nonce": ok({ nonce: NONCE, deadline: 4_000_000_000 }),
      "/api/pov/claim": ok({ txHash: TX }),
      "/api/pov/status": () =>
        polls++ === 0
          ? Response.json({ status: "pending", txHash: TX })
          : Response.json({ status: "confirmed", txHash: TX, tokenId: "128" }),
    });
    const actions = makeActions();
    mount(wallet(actions));
    await settle();

    act(() => flow().claim());
    await settle();
    expect(widget.create).toHaveBeenCalledTimes(1);
    expect(flow().state).toBe("minting");
    expect(flow().txHash).toBe(TX);

    await settle(2000);
    await settle(2000);

    expect(flow().state).toBe("claimed");
    expect(flow().tokenId).toBe("128");
    expect(flow().explorerUrl).toBe(`https://scan.test/1001/tx/${TX}`);
    expect(actions.signTypedData).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(String((fetcher.mock.calls as unknown as [string, RequestInit][])[0]?.[1]?.body)),
    ).toMatchObject({
      address: WALLET,
      chainId: 1001,
      turnstileToken: "turnstile-token",
    });
    // One widget serves every attempt.
    act(() => flow().claim());
    await settle();
    expect(widget.create).toHaveBeenCalledTimes(1);
  });

  it("shows the checking state while the bot check runs", async () => {
    let release: (token: string) => void = () => undefined;
    widget.token.mockImplementationOnce(
      () => new Promise<string>((resolve) => (release = resolve)),
    );
    route({ "/api/pov/nonce": failing(500, { error: "error" }) });
    mount(wallet(makeActions()));
    await settle();

    act(() => flow().claim());
    await settle();
    expect(flow()).toMatchObject({ state: "ready", busy: true });

    await act(async () => release("late"));
    await settle();
    expect(flow()).toMatchObject({ state: "error", busy: false });
  });

  it("builds a fresh widget after a failed bot check, so Retry can succeed", async () => {
    route({ "/api/pov/nonce": failing(500, { error: "error" }) });
    widget.token.mockRejectedValueOnce(new Error("turnstile script failed"));
    mount(wallet(makeActions()));
    await settle();

    act(() => flow().claim());
    await settle();
    expect(flow().state).toBe("error");
    expect(widget.dispose).toHaveBeenCalledTimes(1);

    act(() => flow().claim());
    await settle();
    expect(widget.create).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith("/api/pov/nonce", expect.anything());
  });

  it("ends the run when the wallet changes network during the bot check", async () => {
    let release: (token: string) => void = () => undefined;
    widget.token.mockImplementationOnce(
      () => new Promise<string>((resolve) => (release = resolve)),
    );
    const actions = makeActions();
    route({ "/api/pov/nonce": ok({ nonce: NONCE, deadline: 4_000_000_000 }) });
    const view = mount(wallet(actions));
    await settle();

    act(() => flow().claim());
    await settle();
    expect(flow()).toMatchObject({ state: "ready", busy: true });

    view.update(wallet(actions, 1002));
    await settle();
    expect(flow().state).toBe("wrong");

    await act(async () => release("late"));
    await settle();
    expect(flow().state).toBe("wrong");
    expect(actions.signTypedData).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("cancels a signature and ignores the answer that comes later", async () => {
    route({
      "/api/pov/nonce": ok({ nonce: NONCE, deadline: 4_000_000_000 }),
      "/api/pov/claim": ok({ txHash: TX }),
    });
    let sign: (signature: `0x${string}`) => void = () => undefined;
    const actions = makeActions({
      signTypedData: vi.fn(() => new Promise<`0x${string}`>((resolve) => (sign = resolve))),
    });
    mount(wallet(actions));
    await settle();

    act(() => flow().claim());
    await settle();
    expect(flow().state).toBe("signing");
    expect(flow().nonce).toBe(NONCE);

    act(() => flow().cancel());
    expect(flow().state).toBe("ready");

    await act(async () => sign(`0x${"11".repeat(65)}`));
    await settle();
    expect(flow().state).toBe("ready");
    expect(fetch).not.toHaveBeenCalledWith("/api/pov/claim", expect.anything());
  });

  it("shows rejected when the signature is refused", async () => {
    route({ "/api/pov/nonce": ok({ nonce: NONCE, deadline: 4_000_000_000 }) });
    const actions = makeActions({
      signTypedData: vi.fn(async () => {
        throw Object.assign(new Error("denied"), { code: 4001 });
      }),
    });
    mount(wallet(actions));
    await settle();

    act(() => flow().claim());
    await settle();

    expect(flow().state).toBe("rejected");
  });

  it("marks the chain as held when the API says already_claimed", async () => {
    route({
      "/api/pov/nonce": ok({ nonce: NONCE, deadline: 4_000_000_000 }),
      "/api/pov/claim": failing(409, { error: "already_claimed" }),
    });
    mount(wallet(makeActions()));
    await settle();

    act(() => flow().claim());
    await settle();

    expect(flow().state).toBe("already");
    // Another chain is still free.
    act(() => flow().selectChain(1002));
    expect(flow().state).toBe("wrong");
  });

  it("counts a rate limit down and then offers the claim again", async () => {
    route({ "/api/pov/nonce": failing(429, { error: "rate_limited", retryAfter: 3 }) });
    mount(wallet(makeActions()));
    await settle();

    act(() => flow().claim());
    await settle();
    expect(flow()).toMatchObject({ state: "rate", rateSeconds: 3 });

    await settle(1000);
    expect(flow()).toMatchObject({ state: "rate", rateSeconds: 2 });

    await settle(2000);
    expect(flow().state).toBe("ready");
  });

  it("shows the daily limit", async () => {
    route({
      "/api/pov/nonce": ok({ nonce: NONCE, deadline: 4_000_000_000 }),
      "/api/pov/claim": failing(429, { error: "daily_limit" }),
    });
    mount(wallet(makeActions()));
    await settle();

    act(() => flow().claim());
    await settle();

    expect(flow().state).toBe("daily");
  });

  it("shows error without a bot check key, and for a chain without a contract", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    route({});
    mount(wallet(makeActions()));
    await settle();

    act(() => flow().claim());
    await settle();
    expect(flow().state).toBe("error");

    cleanup();
    mount(wallet(makeActions()), NO_CONTRACT);
    await settle();
    act(() => flow().claim());
    await settle();
    expect(flow().state).toBe("error");
  });

  it("does nothing when claimed without a wallet action", async () => {
    const fetcher = route({});
    mount(wallet(null));
    await settle();

    act(() => flow().claim());
    await settle();

    expect(fetcher).not.toHaveBeenCalled();
    expect(flow().state).toBe("ready");
  });

  it("resets the card when the wallet disconnects or changes", async () => {
    route({
      "/api/pov/nonce": ok({ nonce: NONCE, deadline: 4_000_000_000 }),
      "/api/pov/claim": failing(429, { error: "daily_limit" }),
    });
    const actions = makeActions();
    const view = mount(wallet(actions));
    await settle();
    act(() => flow().claim());
    await settle();
    expect(flow().state).toBe("daily");

    view.update(wallet(actions, 1001, false));
    await settle();
    expect(flow().state).toBe("disconnected");

    view.update(wallet(actions));
    await settle();
    expect(flow().state).toBe("ready");
  });

  it("disposes the widget when the card goes away", async () => {
    route({ "/api/pov/nonce": failing(500, { error: "error" }) });
    const view = mount(wallet(makeActions()));
    await settle();
    act(() => flow().claim());
    await settle();

    view.unmount();

    expect(widget.dispose).toHaveBeenCalled();
  });
});
