// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOOT_DURATION_MS, BOOT_STEP_MS, type BootLine, BootSequence } from "./boot-sequence";

const lines: BootLine[] = [
  { text: "one", value: "ok" },
  { text: "address 0x7a3F…91cB", value: "read-only" },
  { text: "three", value: "ok" },
  { text: "four", value: "ok" },
  { text: "five", value: "ok" },
];

function renderBoot(overrides: Partial<Parameters<typeof BootSequence>[0]> = {}) {
  const onDone = vi.fn();
  const onSkip = vi.fn();

  const result = render(
    <BootSequence
      title="SWITCHING TO TERMINAL MODE"
      lines={lines}
      skipLabel="Skip"
      onDone={onDone}
      onSkip={onSkip}
      {...overrides}
    />,
  );

  return { onDone, onSkip, ...result };
}

function renderedLines() {
  return Array.from(document.querySelectorAll(".boot-line .k")).map((line) => line.textContent);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("BootSequence", () => {
  it("is a named, polite status region with the title and the first line", () => {
    renderBoot();

    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.getAttribute("aria-label")).toBe("SWITCHING TO TERMINAL MODE");
    expect(status.textContent).toContain("SWITCHING TO TERMINAL MODE");
    expect(renderedLines()).toEqual(["one"]);
  });

  it("adds one line every 200 ms and finishes after 1.15 s", () => {
    const { onDone } = renderBoot();

    act(() => vi.advanceTimersByTime(BOOT_STEP_MS));
    expect(renderedLines()).toEqual(["one", "address 0x7a3F…91cB"]);

    act(() => vi.advanceTimersByTime(BOOT_STEP_MS * 3));
    expect(renderedLines()).toEqual(lines.map((line) => line.text));

    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(BOOT_DURATION_MS));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("shows each line's own value and the step count", () => {
    renderBoot();

    act(() => vi.advanceTimersByTime(BOOT_STEP_MS));
    expect(document.querySelectorAll(".boot-line .v")[1]?.textContent).toBe("read-only");
    expect(document.querySelector(".boot-foot")?.textContent).toContain("2/5");
  });

  it("skips with a real button and cancels the remaining timers", () => {
    const { onDone, onSkip } = renderBoot();

    fireEvent.click(screen.getByRole("button", { name: /skip/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(BOOT_DURATION_MS * 2));
    expect(onDone).not.toHaveBeenCalled();
  });

  it("moves focus to Skip, makes the page inert, and restores both on unmount", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Connect wallet";
    document.body.append(trigger);
    trigger.focus();

    const { unmount } = renderBoot();
    const skip = screen.getByRole("button", { name: /skip/i });

    expect(document.activeElement).toBe(skip);
    // Everything the overlay covers stops answering, so Tab cannot leave it.
    for (const child of Array.from(document.body.children)) {
      if (child.classList.contains("boot")) {
        expect(child.hasAttribute("inert")).toBe(false);
      } else {
        expect(child.hasAttribute("inert")).toBe(true);
      }
    }

    unmount();

    expect(document.body.querySelector(".boot")).toBeNull();
    expect(trigger.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(trigger);

    trigger.remove();
  });
});
