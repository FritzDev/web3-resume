// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POV_CHAINS } from "@/lib/chains";
import type { WalletAccount } from "@/lib/wallet/types";
import { useWallet, WalletProvider } from "./wallet-provider";

const modalOpen = vi.hoisted(() => vi.fn(async () => undefined));
const runtimeState = vi.hoisted(() => ({
  shouldThrow: false,
  account: null as WalletAccount | null,
}));

vi.mock("./wallet-runtime", async () => {
  const React = await import("react");
  return {
    default: function FakeWalletRuntime({
      onReady,
      onAccount,
    }: {
      onReady: (modal: { open: () => Promise<unknown> }) => void;
      onAccount: (account: WalletAccount | null) => void;
    }) {
      if (runtimeState.shouldThrow) {
        throw new Error("wallet runtime failed after ready");
      }
      React.useEffect(() => {
        onReady({ open: modalOpen });
      }, [onReady]);
      React.useEffect(() => {
        onAccount(runtimeState.account);
      }, [onAccount, runtimeState.account]);
      return React.createElement("span", { "data-testid": "wallet-runtime" });
    },
  };
});

function Probe() {
  const wallet = useWallet();

  return (
    <div>
      <p data-testid="account">{wallet.account?.chainName ?? "none"}</p>
      <button
        type="button"
        onClick={wallet.open ?? undefined}
        aria-disabled={wallet.open === null || undefined}
        title={wallet.reason ?? undefined}
      >
        Open wallet
      </button>
      <button type="button" onClick={() => wallet.account?.disconnect()}>
        Disconnect
      </button>
    </div>
  );
}

function provider(projectId: string | null) {
  return (
    <WalletProvider
      projectId={projectId}
      chains={POV_CHAINS}
      cookies={null}
      initialMode="default"
      siteUrl="https://resume.test"
      appName="Resume"
      appDescription="A resume"
    >
      <Probe />
    </WalletProvider>
  );
}

function renderProvider(projectId: string | null) {
  return render(provider(projectId));
}

afterEach(() => {
  cleanup();
  modalOpen.mockClear();
  runtimeState.shouldThrow = false;
  runtimeState.account = null;
});

describe("WalletProvider", () => {
  it("renders the page and opens the modal once the runtime is ready", async () => {
    renderProvider("public-test-id");

    const button = screen.getByRole("button", { name: "Open wallet" });
    await waitFor(() => expect(button.getAttribute("aria-disabled")).toBeNull());
    fireEvent.click(button);

    expect(modalOpen).toHaveBeenCalledTimes(1);
  });

  it("keeps the page and disables the button with a clear reason without a project id", async () => {
    renderProvider(null);

    expect(screen.getByRole("button", { name: "Open wallet" })).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Open wallet" }).getAttribute("aria-disabled"),
      ).toBe("true"),
    );
    expect(screen.queryByTestId("wallet-runtime")).toBeNull();
    expect(screen.getByRole("button", { name: "Open wallet" }).getAttribute("title")).toContain(
      "NEXT_PUBLIC_REOWN_PROJECT_ID",
    );
  });

  it("publishes the connected account and clears it when the runtime reports none", async () => {
    const disconnect = vi.fn();
    runtimeState.account = {
      address: "0x7a3F0000000000000000000000000000000091cB",
      chainId: POV_CHAINS[0].id,
      chainName: "Chiliz Chain",
      disconnect,
    };
    const { rerender } = renderProvider("public-test-id");

    await waitFor(() => expect(screen.getByTestId("account").textContent).toBe("Chiliz Chain"));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(disconnect).toHaveBeenCalledTimes(1);

    runtimeState.account = null;
    rerender(provider("public-test-id"));

    await waitFor(() => expect(screen.getByTestId("account").textContent).toBe("none"));
  });

  it("stops answering when the runtime fails after it was ready", async () => {
    // React logs the caught error; this test is about the button, not the log.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { rerender } = renderProvider("public-test-id");
    const button = screen.getByRole("button", { name: "Open wallet" });
    await waitFor(() => expect(button.getAttribute("aria-disabled")).toBeNull());

    runtimeState.shouldThrow = true;
    rerender(provider("public-test-id"));

    await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("true"));
    expect(button.getAttribute("title")).toContain("could not load");
    fireEvent.click(button);
    expect(modalOpen).not.toHaveBeenCalled();

    consoleError.mockRestore();
  });
});
