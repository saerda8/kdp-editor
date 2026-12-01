import type { TextAlign } from "./types";

const SAFE_BLOCK_STYLE_VALUE = /^[#(),.%\w\s'-]+$/;

function safeBlockStyleValue(value: string): boolean {
  return Boolean(value && SAFE_BLOCK_STYLE_VALUE.test(value) && !/url\s*\(|expression\s*\(/i.test(value));
}

export function normalizeFirstLineIndent(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

export function normalizeLineHeight(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 && safeBlockStyleValue(value) ? value : undefined;
}

export function normalizeTextAlign(value: unknown): TextAlign | undefined {
  return value === "left" || value === "center" || value === "right" ? value : undefined;
}
