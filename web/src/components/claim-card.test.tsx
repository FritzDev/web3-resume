// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PovChain } from "@/lib/chains";
import { ClaimCard, type ClaimCardCopy, type ClaimCardState } from "./claim-card";

const CHAINS = [
  {
    id: 1,
    name: "Alpha",
    explorer: "AlphaScan",
    explorerUrl: "https://alpha.example",
    badge: "var(--chain-alpha)",
  },
  {
    id: 2,
    name: "Beta",
    explorer: "BetaScan",
    explorerUrl: "https://beta.example",
    badge: "var(--chain-beta)",
  },
] as const satisfies readonly [PovChain, ...PovChain[]];

const COPY: ClaimCardCopy = {
  title: "Card title",
  artAlt: "Artwork alt",
  sub: "Card subtitle",
  chainLabel: "Chain label",
  connect: "Connect here",
  newTab: "(new tab)",
  txLabel: "tx",
  disconnected: { title: "Disconnected title", body: "Disconnected body" },
  wrong: { title: "Wrong title", body: "Wrong body", action: "Switch action" },
  ready: { badge: "Free badge", hint: "Ready hint", action: "Claim action", checking: "Checking" },
  signing: {
    sign: "Sign step",
    mint: "Mint step",
    done: "Done step",
    message: "Message to sign",
    hint: "Signing hint",
    cancel: "Cancel action",
  },
  rejected: { title: "Rejected title", body: "Rejected body", action: "Retry action" },
  minting: {
    signed: "Signed step",
    minting: "Minting step",
    done: "Done step",
    hint: "Minting hint",
  },
  claimed: { token: "Token label", body: "Claimed body", viewOn: "View on BetaScan" },
  already: {
    title: "Already title",
    body: "Already body",
    viewOn: "View on BetaScan",
    claimOther: "Claim on Alpha instead",
  },
  rate: { title: "Rate title", body: "Rate body", action: "Rate action" },
  daily: { title: "Daily title", body: "Daily body", action: "Daily action" },
  error: { title: "Error title", body: "Error body", action: "Error action" },
};

const STATES: ClaimCardState[] = [
  "disconnected",
  "wrong",
  "ready",
  "signing",
  "rejected",
  "minting",
  "claimed",
  "already",
  "rate",
  "daily",
  "error",
];

const SELECTOR_STATES = new Set<ClaimCardState>([
  "wrong",
  "ready",
  "rejected",
  "already",
  "rate",
  "daily",
  "error",
]);

const ALERT_STATES = new Set<ClaimCardState>(["wrong", "rejected", "rate", "daily", "error"]);

type CardProps = Parameters<typeof ClaimCard>[0];

function renderCard(state: ClaimCardState, overrides: Partial<CardProps> = {}) {
  return render(
    <ClaimCard state={state} chains={CHAINS} selectedChainId={2} copy={COPY} {...overrides} />,
  );
}

afterEach(cleanup);

describe("ClaimCard", () => {
  it("is a polite live region that only renders the copy it is given", () => {
    const { container } = renderCard("ready");
    const card = container.querySelector(".claim");
    const text = container.textContent ?? "";

    expect(card?.getAttribute("aria-live")).toBe("polite");
    expect(card?.getAttribute("data-state")).toBe("ready");
    expect(text).toContain(COPY.ready.badge);
    expect(text).toContain(COPY.ready.hint);
    expect(text).toContain(COPY.ready.action);

    // Neither the kit's English nor a chain name may leak from the component itself.
    expect(text).not.toContain("Claim for free");
    expect(text).not.toContain("Chiliz");
    expect(text).not.toContain("Base");
  });

  it("shows the chain selector only in the states that let the visitor pick a chain", () => {
    for (const state of STATES) {
      renderCard(state);
      const group = screen.queryByRole("group", { name: COPY.chainLabel });

      if (SELECTOR_STATES.has(state)) {
        expect(group, state).not.toBeNull();
      } else {
        expect(group, state).toBeNull();
      }

      cleanup();
    }
  });

  it("marks the states that need the visitor's attention as alerts", () => {
    for (const state of STATES) {
      renderCard(state);
      const alerts = screen.queryAllByRole("alert");

      expect(alerts, state).toHaveLength(ALERT_STATES.has(state) ? 1 : 0);
      cleanup();
    }
  });

  it("renders both chains with the selected one pressed", () => {
    renderCard("ready");
    const group = screen.getByRole("group", { name: COPY.chainLabel });
    const buttons = within(group).getAllByRole("button");

    expect(buttons).toHaveLength(2);
    expect(within(group).getByRole("button", { name: "Alpha" })).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Beta" })).toBeTruthy();
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("false");
    expect(buttons[1]?.getAttribute("aria-pressed")).toBe("true");
  });

  it("reports the picked chain and the other chain's action", () => {
    const onSelectChain = vi.fn();
    renderCard("ready", { onSelectChain });

    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    expect(onSelectChain).toHaveBeenCalledWith(1);

    cleanup();
    renderCard("already", { onSelectChain });
    const otherLabel = COPY.already.claimOther;
    expect(otherLabel).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: otherLabel ?? "" }));
    expect(onSelectChain).toHaveBeenLastCalledWith(1);
  });

  it.each([
    ["disconnected", COPY.connect, "onConnect"],
    ["wrong", COPY.wrong.action, "onSwitchChain"],
    ["ready", COPY.ready.action, "onClaim"],
    ["signing", COPY.signing.cancel, "onCancel"],
    ["rejected", COPY.rejected.action, "onClaim"],
    ["error", COPY.error.action, "onRetry"],
  ] as const)("wires the %s action to %s", (state, label, callback) => {
    const handler = vi.fn();
    renderCard(state, { [callback]: handler });

    fireEvent.click(screen.getByRole("button", { name: label }));

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("keeps the retry buttons disabled while a limit is in force", () => {
    for (const state of ["rate", "daily"] as const) {
      renderCard(state);
      const action = COPY[state].action;
      expect(screen.getByRole("button", { name: action }).hasAttribute("disabled")).toBe(true);
      cleanup();
    }
  });

  it("marks the connect button disabled and titled when the wallet is unavailable", () => {
    renderCard("disconnected", { connectUnavailableReason: "Wallet connection is unavailable." });
    const button = screen.getByRole("button", { name: COPY.connect });

    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("title")).toBe("Wallet connection is unavailable.");
  });

  it("links a pending mint to the selected chain's explorer with a shortened hash", () => {
    const hash = "0x4be1c0ffee09af";
    renderCard("minting", { txHash: hash });
    const link = screen.getByRole("link");

    expect(link.getAttribute("href")).toBe(`https://beta.example/tx/${hash}`);
    expect(link.textContent).toContain("0x4be1…09af");
    // The visual hash is truncated; the accessible name keeps all of it.
    expect(link.textContent).toContain(hash);
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it("shows the token and the explorer once the claim is confirmed", () => {
    const { container } = renderCard("claimed", { tokenId: "128" });
    const link = screen.getByRole("link");

    expect(container.textContent).toContain("Token label #128");
    expect(container.textContent).toContain(COPY.claimed.body);
    expect(link.getAttribute("href")).toBe("https://beta.example");
    expect(link.textContent).toContain(COPY.claimed.viewOn);

    // The header image already carries the description; the larger one is
    // decorative, so the live region does not announce it twice.
    const alts = [...container.querySelectorAll("img")].map((image) => image.getAttribute("alt"));
    expect(alts).toEqual([COPY.artAlt, ""]);
  });

  it("links the confirmed claim and the pending mint to a given explorer URL", () => {
    const url = "https://beta.example/tx/0x4be1c0ffee09af";

    renderCard("claimed", { tokenId: "128", txHash: "0x4be1c0ffee09af", explorerUrl: url });
    expect(screen.getByRole("link").getAttribute("href")).toBe(url);

    cleanup();
    renderCard("minting", { txHash: "0x4be1c0ffee09af", explorerUrl: url });
    expect(screen.getByRole("link").getAttribute("href")).toBe(url);
  });

  it("renders no email address or phone number", () => {
    for (const state of STATES) {
      const { container } = renderCard(state);
      const text = container.textContent ?? "";

      expect(text, state).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      expect(text, state).not.toMatch(/(?:\+?\d[\s().-]?){9,}\d/);
      cleanup();
    }
  });
});
