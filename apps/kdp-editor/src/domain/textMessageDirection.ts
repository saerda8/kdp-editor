import type { TextMessageDirection } from "./types";

export function normalizeTextMessageDirection(value: unknown): TextMessageDirection {
  return value === "outgoing" ? "outgoing" : "incoming";
}
