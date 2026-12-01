import type { ImageDisplayWidth } from "./types";

export function normalizeImageDisplayWidth(value: unknown): ImageDisplayWidth | undefined {
  return value === "small" || value === "medium" || value === "full" ? value : undefined;
}
