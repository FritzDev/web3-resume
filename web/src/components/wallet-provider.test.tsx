// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POV_CHAINS } from "@/lib/chains";
import { useWallet, WalletProvider } from "./wallet-provider";

const modalOpen = vi.hoisted(() => vi.fn(async () => undefined));
const runtimeState = vi.hoisted(() => ({ shouldThrow: false }));

vi.mock("./wallet-runtime", async () => {
  const React = await import("react");
  return {
    default: function FakeWalletRuntime({
      onReady,
    }: {
      onReady: (modal: { open: () => Promise<unknown> }) => void;
    }) {
      if (runtimeState.shouldThrow) {
        throw new Error("wallet runtime failed after ready");
      }
      React.useEffect(() => {
        onReady({ open: modalOpen });
      }, [onReady]);
      return React.createElement("span", { "data-testid": "wallet-runtime" });
    },
  };
});

function Probe() {
  const wallet = useWallet();

  return (
    <button
      type="button"
      onClick={wallet.open ?? undefined}
      aria-disabled={wallet.open === null || undefined}
      title={wallet.reason ?? undefined}
    >
      Open wallet
    </button>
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
