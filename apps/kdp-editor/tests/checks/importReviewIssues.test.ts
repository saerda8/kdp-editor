import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import type { Book, ImportBatch } from "../../src/domain/types";
import { importDiagnosticsToReviewIssues } from "../../src/checks/importReviewIssues";

function bookWithBatch(batch: ImportBatch): Book {
  const book = createBlankBook();
  return {
    ...book,
    chapters: [
      {
        ...book.chapters[0],
        id: "chapter-imported",
        title: "Imported Chapter",
        content: [
          { id: "block-short", type: "paragraph", text: "Hi" },
          { id: "block-page", type: "paragraph", text: "Page 12" }
        ]
      }
    ],
    importBatches: [batch]
  };
}

describe("importDiagnosticsToReviewIssues", () => {
  it("does not crash on dirty import batches", () => {
    const book = createBlankBook();
    book.importBatches = null as never;

    expect(() => importDiagnosticsToReviewIssues(book)).not.toThrow();
  });

  it("does not crash on dirty import batch entries", () => {
    const book = createBlankBook();
    book.importBatches = [null as never];

    expect(importDiagnosticsToReviewIssues(book)).toEqual([]);
  });

  it("uses safe metadata for dirty import diagnostic batches", () => {
    const book = createBlankBook();
    book.importBatches = [
      {
        id: null,
        sourceName: "dirty.md",
        diagnostics: {
          issues: [
            {
              id: "dirty-batch-id",
              severity: "warning",
              type: "converter-message",
              title: "Dirty batch id",
              message: "This issue should not surface."
            }
          ]
        }
      },
      {
        id: "batch-1",
        sourceName: null,
        diagnostics: {
          issues: [
            {
              id: "dirty-source-name",
              severity: "warning",
              type: "converter-message",
              title: "Dirty source name",
              message: "This issue should use a fallback source."
            }
          ]
        }
      }
    ] as never;

    expect(importDiagnosticsToReviewIssues(book)).toMatchObject([
      {
        id: "import-batch-1-dirty-source-name",
        sourceName: "Imported file",
        locationLabel: "Imported file"
      }
    ]);
  });

  it("does not crash on dirty import issues", () => {
    expect(
      importDiagnosticsToReviewIssues(
        bookWithBatch({
          id: "batch-1",
          sourceName: "draft.md",
          sourceType: "markdown",
          createdAt: "2026-06-21T00:00:00.000Z",
          chapterIds: ["chapter-imported"],
          assetIds: [],
          diagnostics: {
            summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 1 },
            issues: {} as never
          }
        })
      )
    ).toEqual([]);
  });

  it("does not crash on dirty import issue entries", () => {
    expect(
      importDiagnosticsToReviewIssues(
        bookWithBatch({
          id: "batch-1",
          sourceName: "draft.md",
          sourceType: "markdown",
          createdAt: "2026-06-21T00:00:00.000Z",
          chapterIds: ["chapter-imported"],
          assetIds: [],
          diagnostics: {
            summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 1 },
            issues: [null as never]
          }
        })
      )
    ).toEqual([]);
  });

  it("does not surface dirty scalar import issue entries", () => {
    expect(
      importDiagnosticsToReviewIssues(
        bookWithBatch({
          id: "batch-1",
          sourceName: "draft.md",
          sourceType: "markdown",
          createdAt: "2026-06-21T00:00:00.000Z",
          chapterIds: ["chapter-imported"],
          assetIds: [],
          diagnostics: {
            summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 1 },
            issues: ["dirty-issue"] as never
          }
        })
      )
    ).toEqual([]);
  });

  it("does not crash on dirty chapters", () => {
    const book = createBlankBook();
    book.chapters = null as never;

    expect(() => importDiagnosticsToReviewIssues(book)).not.toThrow();
  });

  it("does not crash on dirty chapter entries", () => {
    const book = createBlankBook();
    book.chapters = [null as never];

    expect(() => importDiagnosticsToReviewIssues(book)).not.toThrow();
  });

  it("does not crash on dirty chapter content", () => {
    const book = bookWithBatch({
      id: "batch-1",
      sourceName: "draft.md",
      sourceType: "markdown",
      createdAt: "2026-06-21T00:00:00.000Z",
      chapterIds: ["chapter-imported"],
      assetIds: [],
      diagnostics: {
        summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 1 },
        issues: [
          {
            id: "issue-page",
            severity: "warning",
            type: "page-artifact",
            title: "Possible page artifact",
            message: "Page 12 looks like page furniture.",
            chapterId: "chapter-imported",
            blockId: "block-page"
          }
        ]
      }
    });
    book.chapters[0].content = null as never;

    expect(importDiagnosticsToReviewIssues(book)).toEqual([]);
  });

  it("does not crash on dirty chapter content entries", () => {
    const book = bookWithBatch({
      id: "batch-1",
      sourceName: "draft.md",
      sourceType: "markdown",
      createdAt: "2026-06-21T00:00:00.000Z",
      chapterIds: ["chapter-imported"],
      assetIds: [],
      diagnostics: {
        summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 1 },
        issues: [
          {
            id: "issue-page",
            severity: "warning",
            type: "page-artifact",
            title: "Possible page artifact",
            message: "Page 12 looks like page furniture.",
            chapterId: "chapter-imported",
            blockId: "block-page"
          }
        ]
      }
    });
    book.chapters[0].content = [null, { id: "block-page", type: "paragraph", text: "Page 12" }] as never;

    expect(importDiagnosticsToReviewIssues(book)).toHaveLength(1);
  });

  it("falls back to source names for dirty chapter titles", () => {
    const book = bookWithBatch({
      id: "batch-1",
      sourceName: "draft.md",
      sourceType: "markdown",
      createdAt: "2026-06-21T00:00:00.000Z",
      chapterIds: ["chapter-imported"],
      assetIds: [],
      diagnostics: {
        summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 1 },
        issues: [
          {
            id: "issue-empty",
            severity: "warning",
            type: "empty-chapter",
            title: "Empty chapter",
            message: "Imported Chapter is empty.",
            chapterId: "chapter-imported"
          }
        ]
      }
    });
    book.chapters[0].title = null as never;

    expect(importDiagnosticsToReviewIssues(book)[0].locationLabel).toBe("draft.md");
  });

  it("maps valid targeted diagnostics to review issues", () => {
    const issues = importDiagnosticsToReviewIssues(
      bookWithBatch({
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: ["chapter-imported"],
        assetIds: [],
        diagnostics: {
          summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 1 },
          issues: [
            {
              id: "issue-short",
              severity: "info",
              type: "short-chapter",
              title: "Very short chapter",
              message: "Imported Chapter has very little manuscript text.",
              chapterId: "chapter-imported",
              blockId: "block-short"
            }
          ]
        }
      })
    );

    expect(issues).toEqual([
      {
        id: "import-batch-1-issue-short",
        severity: "info",
        title: "Very short chapter",
        message: "Imported Chapter has very little manuscript text.",
        fixHint: "Review this imported note and decide whether the manuscript needs editing.",
        sourceName: "draft.md",
        locationLabel: "Imported Chapter",
        target: { type: "chapter", chapterId: "chapter-imported", blockId: "block-short" },
        includeInKdpCockpit: true
      }
    ]);
  });

  it("keeps converter messages visible without navigation targets", () => {
    const issues = importDiagnosticsToReviewIssues(
      bookWithBatch({
        id: "batch-1",
        sourceName: "draft.docx",
        sourceType: "docx",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: ["chapter-imported"],
        assetIds: [],
        diagnostics: {
          summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 2 },
          issues: [
            {
              id: "converter-1",
              severity: "warning",
              type: "converter-message",
              title: "DOCX conversion note",
              message: "Unrecognized paragraph style: Mystery"
            }
          ]
        }
      })
    );

    expect(issues[0]).toMatchObject({
      id: "import-batch-1-converter-1",
      severity: "warning",
      sourceName: "draft.docx",
      locationLabel: "draft.docx",
      includeInKdpCockpit: true
    });
    expect(issues[0].target).toBeUndefined();
  });

  it("filters stale chapter or block targets and marks duplicate-prone issues as files-only", () => {
    const issues = importDiagnosticsToReviewIssues(
      bookWithBatch({
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: ["chapter-imported"],
        assetIds: [],
        diagnostics: {
          summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 2 },
          issues: [
            {
              id: "stale-chapter",
              severity: "warning",
              type: "page-artifact",
              title: "Possible page artifact",
              message: "Missing chapter.",
              chapterId: "deleted-chapter",
              blockId: "block-page"
            },
            {
              id: "stale-block",
              severity: "warning",
              type: "page-artifact",
              title: "Possible page artifact",
              message: "Missing block.",
              chapterId: "chapter-imported",
              blockId: "deleted-block"
            },
            {
              id: "current-page",
              severity: "warning",
              type: "page-artifact",
              title: "Possible page artifact",
              message: "Page 12 looks like page furniture.",
              chapterId: "chapter-imported",
              blockId: "block-page"
            }
          ]
        }
      })
    );

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      id: "import-batch-1-current-page",
      target: { type: "chapter", chapterId: "chapter-imported", blockId: "block-page" },
      includeInKdpCockpit: false
    });
  });
});
