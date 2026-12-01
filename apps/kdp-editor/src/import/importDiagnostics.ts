import { countChapterWords, countWords } from "../domain/wordCount";
import type { Chapter, ContentBlock, ImageAsset, ImportDiagnosticIssue, ImportDiagnostics } from "../domain/types";

function issueId(index: number): string {
  return `issue-${index + 1}`;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function tableRows(block: Extract<ContentBlock, { type: "table" }>): string[][] {
  return Array.isArray(block.rows) ? block.rows.filter(Array.isArray).map((row) => row.filter((cell) => typeof cell === "string")) : [];
}

function contentBlocks(chapter: Chapter): ContentBlock[] {
  return Array.isArray(chapter.content) ? chapter.content.filter((block): block is ContentBlock => Boolean(block && typeof block === "object")) : [];
}

function blockText(block: ContentBlock): string {
  switch (block.type) {
    case "paragraph":
    case "heading":
    case "blockquote":
    case "verse":
      return stringValue(block.text);
    case "ordered-list":
    case "unordered-list":
      return Array.isArray(block.items) ? block.items.filter((item) => typeof item === "string").join(" ") : "";
    case "table":
      return tableRows(block).flat().join(" ");
    case "written-note":
      return [stringValue(block.title), stringValue(block.text)].filter(Boolean).join(" ");
    case "text-message":
      return (Array.isArray(block.entries) ? block.entries : [])
        .map((entry) => (typeof entry?.text === "string" ? entry.text : ""))
        .join(" ");
    case "image":
      return [stringValue(block.alt), stringValue(block.caption)].filter(Boolean).join(" ");
    case "page-break":
    case "divider":
    case "scene-break":
    case "ornamental-break":
      return "";
  }
}

function hasMeaningfulContent(chapter: Chapter): boolean {
  return contentBlocks(chapter).some((block) => {
    if (block.type === "image" || block.type === "table") return true;
    return blockText(block).trim().length > 0;
  });
}

function chapterNarrativeWords(chapter: Chapter): number {
  return contentBlocks(chapter).reduce((sum, block) => {
    if (block.type === "image" || block.type === "table") return sum;
    return sum + countWords(blockText(block));
  }, 0);
}

function isPageArtifact(text: string): boolean {
  return /^page\s+\d+$/i.test(text.trim()) || /^[-–—]?\s*\d+\s*[-–—]?$/.test(text.trim());
}

function isComplexTable(block: ContentBlock): boolean {
  if (block.type !== "table") return false;
  const rows = tableRows(block);
  return rows.some((row) => row.length > 4) || rows.flat().join(" ").length > 240;
}

export function converterMessagesToDiagnosticIssues(messages: string[] = []): ImportDiagnosticIssue[] {
  return (Array.isArray(messages) ? messages : [])
    .map((message) => stringValue(message).trim())
    .filter(Boolean)
    .map((message, index) => ({
      id: `converter-${index + 1}`,
      severity: "warning",
      type: "converter-message",
      title: "DOCX conversion note",
      message
    }));
}

export function createImportDiagnostics(
  chapters: Chapter[],
  assets: ImageAsset[] = [],
  extraIssues: ImportDiagnosticIssue[] = []
): ImportDiagnostics {
  const safeChapters = Array.isArray(chapters) ? chapters.filter((chapter): chapter is Chapter => Boolean(chapter && typeof chapter === "object")) : [];
  const safeAssets = Array.isArray(assets) ? assets.filter((asset): asset is ImageAsset => hasStringId(asset)) : [];
  const issues: ImportDiagnosticIssue[] = Array.isArray(extraIssues) ? extraIssues.filter(Boolean) : [];
  const assetIds = new Set(safeAssets.map((asset) => asset.id));

  safeChapters.forEach((chapter) => {
    const content = contentBlocks(chapter);
    const words = chapterNarrativeWords(chapter);
    if (!hasMeaningfulContent(chapter)) {
      issues.push({
        id: issueId(issues.length),
        severity: "warning",
        type: "empty-chapter",
        title: "Empty chapter",
        message: `${stringValue(chapter.title)} has no readable manuscript content.`,
        chapterId: chapter.id
      });
    } else if (words > 0 && words < 2) {
      issues.push({
        id: issueId(issues.length),
        severity: "info",
        type: "short-chapter",
        title: "Very short chapter",
        message: `${stringValue(chapter.title)} has very little manuscript text.`,
        chapterId: chapter.id
      });
    }

    content.forEach((block) => {
      const text = blockText(block);
      if (text && isPageArtifact(text)) {
        issues.push({
          id: issueId(issues.length),
          severity: "warning",
          type: "page-artifact",
          title: "Possible page artifact",
          message: `"${text}" looks like page furniture imported as manuscript text.`,
          chapterId: chapter.id,
          blockId: block.id
        });
      }

      if (block.type === "image") {
        if (!assetIds.has(block.assetId)) {
          issues.push({
            id: issueId(issues.length),
            severity: "warning",
            type: "missing-image-asset",
            title: "Image file not embedded",
            message: `${block.assetId} is referenced by the manuscript but is not stored in this project.`,
            chapterId: chapter.id,
            blockId: block.id
          });
        }
        if (!stringValue(block.alt).trim()) {
          issues.push({
            id: issueId(issues.length),
            severity: "info",
            type: "image-missing-alt",
            title: "Image alt text missing",
            message: "This image has no alt text.",
            chapterId: chapter.id,
            blockId: block.id
          });
        }
      }

      if (isComplexTable(block)) {
        issues.push({
          id: issueId(issues.length),
          severity: "info",
          type: "complex-table",
          title: "Wide or dense table",
          message: "This table may need manual review before KDP export.",
          chapterId: chapter.id,
          blockId: block.id
        });
      }
    });
  });

  return {
    summary: {
      chapterCount: safeChapters.length,
      imageCount: safeChapters.reduce((sum, chapter) => sum + contentBlocks(chapter).filter((block) => block.type === "image").length, 0),
      tableCount: safeChapters.reduce((sum, chapter) => sum + contentBlocks(chapter).filter((block) => block.type === "table").length, 0),
      wordCount: safeChapters.reduce((sum, chapter) => sum + countChapterWords({ ...chapter, content: contentBlocks(chapter) }), 0)
    },
    issues
  };
}
