// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POV_CHAINS } from "@/lib/chains";
import { useWallet, WalletProvider } from "./wallet-provider";

vi.mock("./wallet-runtime", () => ({
  default: function BrokenWalletRuntime() {
    throw new Error("wallet chunk failed");
  },
}));

function Probe() {
  const wallet = useWallet();
  return <p>{wallet.reason}</p>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("WalletProvider when the AppKit chunk fails", () => {
  it("keeps the resume and reports the wallet as unavailable", async () => {
    // React logs the caught error; the test is about the surviving page, not that log.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <WalletProvider
        projectId="public-test-id"
        chains={POV_CHAINS}
        cookies={null}
        initialMode="default"
        siteUrl="https://resume.test"
        appName="Resume"
        appDescription="A resume"
      >
        <Probe />
      </WalletProvider>,
    );

    expect(screen.getByText("Wallet connection is starting.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/could not load/)).toBeTruthy());
    expect(screen.getByText(/The resume works without it/)).toBeTruthy();

    consoleError.mockRestore();
  });
});
