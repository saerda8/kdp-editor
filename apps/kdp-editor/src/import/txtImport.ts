import type { Chapter, ContentBlock } from "../domain/types";
import { createImportBatch, type ImportResult } from "./importBatch";
import { createImportDiagnostics } from "./importDiagnostics";

const chapterPattern =
  /^(chapter\s+\d+|book\s+\d+|part\s+\d+|序章|終章|终章|最终章|最終章|第[零〇一二三四五六七八九十百千万兩两0-9]+\s*[章节節节話话回卷部篇幕].*|[0-9]+[.)]\s+.+)$/i;

function paragraph(text: string): ContentBlock {
  return { id: `block-${crypto.randomUUID()}`, type: "paragraph", text };
}

export function importTxt(text: string, sourceName: string): ImportResult {
  const lines = text.split(/\r?\n/);
  const chapters: Chapter[] = [];
  let current: Chapter | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (chapterPattern.test(line)) {
      current = { id: `chapter-${crypto.randomUUID()}`, title: line, content: [] };
      chapters.push(current);
    } else {
      if (!current) {
        current = { id: `chapter-${crypto.randomUUID()}`, title: "Imported Text", content: [] };
        chapters.push(current);
      }
      current.content.push(paragraph(line));
    }
  }

  const diagnostics = createImportDiagnostics(chapters);

  return {
    chapters,
    assets: [],
    batch: createImportBatch(sourceName, "txt", chapters, [], diagnostics)
  };
}
