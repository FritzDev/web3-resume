// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOOT_DURATION_MS, BOOT_STEP_MS, BootSequence } from "./boot-sequence";

const lines = ["one", "two", "three", "four", "five"];
const values = ["ok", "read-only", "ok", "ok", "ok"];

function renderBoot(overrides: Partial<Parameters<typeof BootSequence>[0]> = {}) {
  const onDone = vi.fn();
  const onSkip = vi.fn();

  render(
    <BootSequence
      title="SWITCHING TO TERMINAL MODE"
      lines={lines}
      values={values}
      skipLabel="Skip"
      onDone={onDone}
      onSkip={onSkip}
      {...overrides}
    />,
  );

  return { onDone, onSkip };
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
  it("is a polite status region with the title and the first line", () => {
    renderBoot();

    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toContain("SWITCHING TO TERMINAL MODE");
    expect(renderedLines()).toEqual(["one"]);
  });

  it("adds one line every 200 ms and finishes after 1.15 s", () => {
    const { onDone } = renderBoot();

    act(() => vi.advanceTimersByTime(BOOT_STEP_MS));
    expect(renderedLines()).toEqual(["one", "two"]);

    act(() => vi.advanceTimersByTime(BOOT_STEP_MS * 2));
    expect(renderedLines()).toEqual(["one", "two", "three", "four"]);

    act(() => vi.advanceTimersByTime(BOOT_STEP_MS));
    expect(renderedLines()).toEqual(lines);

    expect(onDone).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(BOOT_DURATION_MS));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("shows the translated value column and the step count", () => {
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
});
