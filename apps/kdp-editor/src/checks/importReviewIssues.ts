import type { Book, Chapter, ImportBatch, ImportDiagnosticIssue } from "../domain/types";

export interface ImportReviewIssue {
  id: string;
  severity: "warning" | "info";
  title: string;
  message: string;
  fixHint: string;
  sourceName: string;
  locationLabel: string;
  target?: { type: "chapter"; chapterId: string; blockId?: string };
  includeInKdpCockpit: boolean;
}

const kdpCockpitImportIssueTypes = new Set<ImportDiagnosticIssue["type"]>([
  "converter-message",
  "short-chapter"
]);

const importIssueTypes = new Set<ImportDiagnosticIssue["type"]>([
  "converter-message",
  "short-chapter",
  "empty-chapter",
  "page-artifact",
  "missing-image-asset",
  "image-missing-alt",
  "complex-table"
]);

const importedFileFallback = "Imported file";

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function isImportBatch(value: unknown): value is ImportBatch {
  return hasStringId(value);
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function isImportDiagnosticIssue(value: unknown): value is ImportDiagnosticIssue {
  if (!value || typeof value !== "object") return false;
  const issue = value as { id?: unknown; severity?: unknown; type?: unknown; title?: unknown; message?: unknown };
  return (
    typeof issue.id === "string" &&
    (issue.severity === "warning" || issue.severity === "info") &&
    typeof issue.type === "string" &&
    importIssueTypes.has(issue.type as ImportDiagnosticIssue["type"]) &&
    typeof issue.title === "string" &&
    typeof issue.message === "string"
  );
}

function chapterById(book: Book): Map<string, Chapter> {
  return new Map(
    (Array.isArray(book.chapters) ? book.chapters : [])
      .filter((chapter): chapter is Chapter => hasStringId(chapter))
      .map((chapter) => [chapter.id, chapter])
  );
}

function chapterHasBlock(chapter: Chapter, blockId: string): boolean {
  return Array.isArray(chapter.content) && chapter.content.some((block) => Boolean(block && typeof block === "object" && block.id === blockId));
}

function locationForIssue(sourceName: string, chapter?: Chapter): string {
  return (typeof chapter?.title === "string" ? chapter.title.trim() : "") || sourceName;
}

function targetForIssue(
  issue: ImportDiagnosticIssue,
  chapters: Map<string, Chapter>
): { chapter?: Chapter; target?: ImportReviewIssue["target"]; stale: boolean } {
  if (!issue.chapterId) return { stale: false };

  const chapter = chapters.get(issue.chapterId);
  if (!chapter) return { stale: true };

  if (issue.blockId && !chapterHasBlock(chapter, issue.blockId)) {
    return { stale: true };
  }

  return {
    chapter,
    target: {
      type: "chapter",
      chapterId: issue.chapterId,
      ...(issue.blockId ? { blockId: issue.blockId } : {})
    },
    stale: false
  };
}

function fixHint(issue: ImportDiagnosticIssue): string {
  switch (issue.type) {
    case "converter-message":
      return "Review this DOCX conversion note and confirm the imported manuscript looks right.";
    case "short-chapter":
      return "Review this imported note and decide whether the manuscript needs editing.";
    case "empty-chapter":
      return "Add manuscript content or remove the empty imported chapter.";
    case "page-artifact":
      return "Review the highlighted block and remove print-only page furniture if it is still present.";
    case "missing-image-asset":
      return "Replace or remove the missing imported image reference.";
    case "image-missing-alt":
      return "Add concise alt text if the image remains in the manuscript.";
    case "complex-table":
      return "Review the table on a small preview and simplify it if needed.";
  }
}

export function importDiagnosticsToReviewIssues(book: Book): ImportReviewIssue[] {
  const chapters = chapterById(book);
  const reviewIssues: ImportReviewIssue[] = [];

  const importBatches = Array.isArray(book.importBatches) ? book.importBatches.filter(isImportBatch) : [];
  for (const batch of importBatches) {
    const sourceName = stringValue(batch.sourceName, importedFileFallback);
    const issues = Array.isArray(batch.diagnostics?.issues) ? batch.diagnostics.issues.filter(isImportDiagnosticIssue) : [];
    for (const issue of issues) {
      const resolved = targetForIssue(issue, chapters);
      if (resolved.stale) continue;

      reviewIssues.push({
        id: `import-${batch.id}-${issue.id}`,
        severity: issue.severity,
        title: issue.title,
        message: issue.message,
        fixHint: fixHint(issue),
        sourceName,
        locationLabel: locationForIssue(sourceName, resolved.chapter),
        target: resolved.target,
        includeInKdpCockpit: kdpCockpitImportIssueTypes.has(issue.type)
      });
    }
  }

  return reviewIssues;
}
