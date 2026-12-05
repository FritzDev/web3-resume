// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POV_CHAINS } from "@/lib/chains";
import { useWallet, WalletProvider } from "./wallet-provider";

const modalOpen = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("./wallet-runtime", async () => {
  const React = await import("react");
  return {
    default: function FakeWalletRuntime({
      onReady,
    }: {
      onReady: (modal: { open: () => Promise<unknown> }) => void;
    }) {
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

function renderProvider(projectId: string | null) {
  return render(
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
    </WalletProvider>,
  );
}

afterEach(() => {
  cleanup();
  modalOpen.mockClear();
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
});
