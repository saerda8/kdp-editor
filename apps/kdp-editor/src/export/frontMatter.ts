import type { Book, FrontMatterItem } from "../domain/types";

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

export function exportedFrontMatterItems(book: Book): FrontMatterItem[] {
  return Array.isArray(book.frontMatter)
    ? book.frontMatter.filter((item): item is FrontMatterItem => hasStringId(item) && Boolean(item.includeInExport))
    : [];
}
