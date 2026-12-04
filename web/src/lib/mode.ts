export const MODES = ["default", "terminal"] as const;

export type Mode = (typeof MODES)[number];

export function isMode(value: unknown): value is Mode {
  return typeof value === "string" && MODES.some((mode) => mode === value);
}

/** The personality a click on the dev toggle should switch to. */
export function nextMode(mode: Mode): Mode {
  return mode === "default" ? "terminal" : "default";
}
