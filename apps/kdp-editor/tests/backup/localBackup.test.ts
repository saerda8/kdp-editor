import { describe, expect, it } from "vitest";
import type { Book } from "../../src/domain/types";
import type { BookProject } from "../../src/state/projectStorage";
import {
  backupFilename,
  exportProjectBackup,
  exportProjectsBackup,
  importBackupProjectsAsCopies,
  parseLocalBackup
} from "../../src/backup/localBackup";

function sampleProject(title = "Backup Source"): BookProject {
  const book: Book = {
    id: "book-source",
    title,
    subtitle: "A local test",
    author: "Dana Writer",
    description: "Full backup fixture",
    frontMatter: [
      {
        id: "fm-title",
        kind: "title-page",
        title: "Title Page",
        includeInExport: true,
        content: [{ id: "fm-block", type: "paragraph", text: "Front matter text" }]
      }
    ],
    chapters: [
      {
        id: "chapter-source",
        title: "Chapter One",
        importBatchId: "batch-source",
        planning: {
          synopsis: "Backup synopsis",
          status: "revision",
          pov: "Dana",
          location: "Harbor",
          storyDate: "Day 4",
          notes: "Preserve this planning note."
        },
        content: [
          { id: "block-source", type: "paragraph", text: "Body text", html: "<p>Body text</p>" },
          { id: "image-block", type: "image", assetId: "asset-source", alt: "Map" }
        ]
      }
    ],
    assets: [
      {
        id: "asset-source",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,aGVsbG8="
      }
    ],
    bookmarks: [
      {
        id: "bookmark-source",
        chapterId: "chapter-source",
        blockId: "block-source",
        name: "Start here",
        resolved: false
      }
    ],
    versions: [
      {
        id: "version-source",
        name: "Before edits",
        note: "Checkpoint",
        createdAt: "2026-06-01T00:00:00.000Z",
        snapshot: {
          id: "book-source",
          title,
          subtitle: "A local test",
          author: "Dana Writer",
          description: "Full backup fixture",
          frontMatter: [
            {
              id: "fm-title",
              kind: "title-page",
              title: "Title Page",
              includeInExport: true,
              content: [{ id: "fm-block", type: "paragraph", text: "Front matter text" }]
            }
          ],
          chapters: [
            {
              id: "chapter-source",
              title: "Chapter One",
              importBatchId: "batch-source",
              planning: {
                synopsis: "Backup synopsis",
                status: "revision",
                pov: "Dana",
                location: "Harbor",
                storyDate: "Day 4",
                notes: "Preserve this planning note."
              },
              content: [
                { id: "block-source", type: "paragraph", text: "Body text" },
                { id: "image-block", type: "image", assetId: "asset-source", alt: "Map" }
              ]
            }
          ],
          assets: [
            {
              id: "asset-source",
              name: "map.png",
              mimeType: "image/png",
              dataUrl: "data:image/png;base64,aGVsbG8="
            }
          ],
          bookmarks: [
            {
              id: "bookmark-source",
              chapterId: "chapter-source",
              blockId: "block-source",
              name: "Start here",
              resolved: false
            }
          ],
          versions: [],
          importBatches: [
            {
              id: "batch-source",
              sourceName: "draft.md",
              sourceType: "markdown",
              createdAt: "2026-06-01T00:00:00.000Z",
              chapterIds: ["chapter-source"],
              assetIds: ["asset-source"],
              diagnostics: {
                summary: { chapterCount: 1, imageCount: 1, tableCount: 0, wordCount: 2 },
                issues: [
                  {
                    id: "issue-source",
                    severity: "warning",
                    type: "page-artifact",
                    title: "Possible page artifact",
                    message: "Page 12 looks like imported page furniture.",
                    chapterId: "chapter-source",
                    blockId: "block-source"
                  }
                ]
              }
            }
          ],
          settings: {
            pdf: {
              trimSize: "6x9",
              marginInches: 1,
              readingDirection: "ltr",
              showPageNumbers: true,
              showHeaders: false
            }
          },
          updatedAt: "2026-06-01T00:00:00.000Z"
        }
      }
    ],
    importBatches: [
      {
      id: "batch-source",
      sourceName: "draft.md",
      sourceType: "markdown",
      createdAt: "2026-06-01T00:00:00.000Z",
      chapterIds: ["chapter-source"],
      assetIds: ["asset-source"],
      diagnostics: {
        summary: { chapterCount: 1, imageCount: 1, tableCount: 0, wordCount: 2 },
        issues: [
          {
            id: "issue-source",
            severity: "warning",
            type: "page-artifact",
            title: "Possible page artifact",
            message: "Page 12 looks like imported page furniture.",
            chapterId: "chapter-source",
            blockId: "block-source"
          }
        ]
      }
    }
  ],
    settings: {
      pdf: {
        trimSize: "6x9",
        marginInches: 1,
        readingDirection: "ltr",
        showPageNumbers: true,
        showHeaders: false
      }
    },
    updatedAt: "2026-06-01T00:00:00.000Z"
  };

  return {
    id: "project-source",
    book,
    createdAt: "2026-06-01T00:00:00.000Z",
    updatedAt: "2026-06-01T00:00:00.000Z"
  };
}

describe("local backup", () => {
  it("exports a versioned local backup envelope with full project data", () => {
    const json = exportProjectBackup(sampleProject(), "2026-06-10T00:00:00.000Z");
    const backup = JSON.parse(json);

    expect(backup).toMatchObject({
      kind: "kdp-editor.local-backup",
      version: 1,
      exportedAt: "2026-06-10T00:00:00.000Z"
    });
    expect(backup.projects).toHaveLength(1);
    expect(backup.projects[0].book.assets).toHaveLength(1);
    expect(backup.projects[0].book.versions).toHaveLength(1);
  });

  it("parses a valid backup and rejects malformed or unsupported files", () => {
    const valid = exportProjectsBackup([sampleProject()]);
    expect(parseLocalBackup(valid).projects[0].book.title).toBe("Backup Source");

    expect(() => parseLocalBackup("{bad json")).toThrow("Could not read this backup file");
    expect(() => parseLocalBackup(JSON.stringify({ kind: "not-this", version: 1, projects: [] }))).toThrow(
      "This does not look like a project backup"
    );
    expect(() => parseLocalBackup(JSON.stringify({ kind: "kdp-editor.local-backup", version: 999, projects: [] }))).toThrow(
      "newer version"
    );
  });

  it("rejects malformed or duplicate text message entry ids", () => {
    const malformed = sampleProject();
    malformed.book.chapters[0].content.push({ id: "message-block", type: "text-message", entries: null } as never);

    expect(() => parseLocalBackup(exportProjectBackup(malformed))).toThrow("text message entries");

    const duplicated = sampleProject();
    duplicated.book.chapters[0].content.push({
      id: "message-block",
      type: "text-message",
      entries: [
        { id: "duplicate", sender: "A", direction: "incoming", text: "First" },
        { id: "duplicate", sender: "B", direction: "outgoing", text: "Second" }
      ]
    });

    expect(() => parseLocalBackup(exportProjectBackup(duplicated))).toThrow("duplicate text message entry ids");
  });

  it("rejects malformed text message entry fields", () => {
    const invalidSender = sampleProject();
    invalidSender.book.chapters[0].content.push({
      id: "message-block",
      type: "text-message",
      entries: [{ id: "message-one", sender: null, direction: "incoming", text: "Body" }]
    } as never);
    expect(() => parseLocalBackup(exportProjectBackup(invalidSender))).toThrow("text message entry sender");

    const invalidDirection = sampleProject();
    invalidDirection.book.chapters[0].content.push({
      id: "message-block",
      type: "text-message",
      entries: [{ id: "message-one", sender: "A", direction: "sideways", text: "Body" }]
    } as never);
    expect(() => parseLocalBackup(exportProjectBackup(invalidDirection))).toThrow("Unsupported text message direction: sideways");

    const invalidText = sampleProject();
    invalidText.book.chapters[0].content.push({
      id: "message-block",
      type: "text-message",
      entries: [{ id: "message-one", sender: "A", direction: "incoming", text: null }]
    } as never);
    expect(() => parseLocalBackup(exportProjectBackup(invalidText))).toThrow("text message entry text");
  });

  it("rejects text message blocks without entries", () => {
    const project = sampleProject();
    project.book.chapters[0].content.push({ id: "message-block", type: "text-message", entries: [] });

    expect(() => parseLocalBackup(exportProjectBackup(project))).toThrow("Text message blocks need at least one entry");
  });

  it("rejects malformed or duplicate manuscript note ids", () => {
    const malformed = sampleProject();
    malformed.book.chapters[0].content[0] = {
      ...malformed.book.chapters[0].content[0],
      notes: null
    } as never;

    expect(() => parseLocalBackup(exportProjectBackup(malformed))).toThrow("manuscript notes");

    const duplicated = sampleProject();
    duplicated.book.chapters[0].content[0] = {
      ...duplicated.book.chapters[0].content[0],
      notes: [
        { id: "duplicate", kind: "footnote", text: "First" },
        { id: "duplicate", kind: "footnote", text: "Second" }
      ]
    } as never;

    expect(() => parseLocalBackup(exportProjectBackup(duplicated))).toThrow("duplicate manuscript note ids");
  });

  it("rejects malformed manuscript note fields", () => {
    const invalidKind = sampleProject();
    invalidKind.book.chapters[0].content[0] = {
      ...invalidKind.book.chapters[0].content[0],
      notes: [{ id: "note-1", kind: "side-note", text: "Body" }]
    } as never;
    expect(() => parseLocalBackup(exportProjectBackup(invalidKind))).toThrow("Unsupported manuscript note kind: side-note");

    const invalidText = sampleProject();
    invalidText.book.chapters[0].content[0] = {
      ...invalidText.book.chapters[0].content[0],
      notes: [{ id: "note-1", kind: "footnote", text: null }]
    } as never;
    expect(() => parseLocalBackup(exportProjectBackup(invalidText))).toThrow("manuscript note text");
  });

  it("rejects manuscript note ids repeated across content blocks", () => {
    const project = sampleProject();
    project.book.chapters[0].content[0] = {
      ...project.book.chapters[0].content[0],
      notes: [{ id: "duplicate", kind: "footnote", text: "First" }]
    } as never;
    project.book.chapters[0].content.push({
      id: "second-note-block",
      type: "paragraph",
      text: "Second reference",
      notes: [{ id: "duplicate", kind: "footnote", text: "Second" }]
    });

    expect(() => parseLocalBackup(exportProjectBackup(project))).toThrow("duplicate manuscript note ids");
  });

  it("rejects unsupported content block types", () => {
    const project = sampleProject();
    project.book.chapters[0].content.push({ id: "future-block", type: "future-widget", text: "Do not reinterpret" } as never);

    expect(() => parseLocalBackup(exportProjectBackup(project))).toThrow("Unsupported content block type: future-widget");
  });

  it("imports projects as duplicate-safe copies and rewrites internal references", () => {
    const existing = sampleProject("Backup Source");
    const backup = parseLocalBackup(exportProjectBackup(existing));

    const result = importBackupProjectsAsCopies({
      backup,
      existingProjects: [existing],
      importedAt: "2026-06-10T00:00:00.000Z"
    });

    expect(result.projects).toHaveLength(2);
    expect(result.importedProjects).toHaveLength(1);
    expect(result.importedProjects[0].id).not.toBe(existing.id);
    expect(result.importedProjects[0].book.id).not.toBe(existing.book.id);
    expect(result.importedProjects[0].book.title).toBe("Backup Source (Imported)");

    const imported = result.importedProjects[0].book;
    const importedChapter = imported.chapters[0];
    const importedImage = importedChapter.content.find((block) => block.type === "image");
    const importedBookmark = imported.bookmarks[0];
    const importedBatch = imported.importBatches[0];
    const importedVersion = imported.versions[0];

    expect(importedChapter.id).not.toBe("chapter-source");
    expect(importedChapter.planning).toEqual({
      synopsis: "Backup synopsis",
      status: "revision",
      pov: "Dana",
      location: "Harbor",
      storyDate: "Day 4",
      notes: "Preserve this planning note."
    });
    expect(importedImage).toMatchObject({ type: "image", assetId: imported.assets[0].id });
    expect(importedBookmark.chapterId).toBe(importedChapter.id);
    expect(importedBookmark.blockId).toBe(importedChapter.content[0].id);
    expect(importedBatch.chapterIds).toEqual([importedChapter.id]);
    expect(importedBatch.assetIds).toEqual([imported.assets[0].id]);
    expect(importedBatch.diagnostics?.issues[0]).toMatchObject({
      chapterId: importedChapter.id,
      blockId: importedChapter.content[0].id
    });
    expect(importedVersion.snapshot.chapters[0].id).toBe(importedChapter.id);
    expect(importedVersion.snapshot.assets[0].id).toBe(imported.assets[0].id);
    expect(importedVersion.snapshot.importBatches[0].diagnostics?.issues[0]).toMatchObject({
      chapterId: importedVersion.snapshot.chapters[0].id,
      blockId: importedVersion.snapshot.chapters[0].content[0].id
    });
  });

  it("rewrites text message entry ids in imported copies", () => {
    const project = sampleProject();
    project.book.chapters[0].content.push({
      id: "message-block",
      type: "text-message",
      entries: [
        { id: "message-one", sender: "A", direction: "incoming", text: "First" },
        { id: "message-two", sender: "B", direction: "outgoing", text: "Second" }
      ]
    });

    const result = importBackupProjectsAsCopies({
      backup: parseLocalBackup(exportProjectBackup(project)),
      existingProjects: [],
      importedAt: "2026-06-10T00:00:00.000Z"
    });
    const importedBlock = result.importedProjects[0].book.chapters[0].content.find((block) => block.type === "text-message");

    expect(importedBlock).toBeDefined();
    if (!importedBlock || importedBlock.type !== "text-message") throw new Error("Expected imported text message block");
    expect(importedBlock.id).not.toBe("message-block");
    expect(importedBlock.entries.map((entry) => entry.id)).not.toContain("message-one");
    expect(importedBlock.entries.map((entry) => entry.id)).not.toContain("message-two");
    expect(new Set(importedBlock.entries.map((entry) => entry.id)).size).toBe(2);
  });

  it("rewrites ids for content that exists only inside version snapshots", () => {
    const project = sampleProject();
    const snapshot = project.book.versions[0].snapshot;
    snapshot.chapters.push({
      id: "snapshot-only-chapter",
      title: "Deleted scene",
      importBatchId: "snapshot-only-batch",
      content: [
        { id: "snapshot-only-block", type: "paragraph", text: "Removed text" },
        { id: "snapshot-only-image-block", type: "image", assetId: "snapshot-only-asset", alt: "Removed map" }
      ]
    });
    snapshot.assets.push({
      id: "snapshot-only-asset",
      name: "removed-map.png",
      mimeType: "image/png",
      dataUrl: "data:image/png;base64,aGVsbG8="
    });
    snapshot.importBatches.push({
      id: "snapshot-only-batch",
      sourceName: "removed.md",
      sourceType: "markdown",
      createdAt: "2026-06-01T00:00:00.000Z",
      chapterIds: ["snapshot-only-chapter"],
      assetIds: ["snapshot-only-asset"],
      diagnostics: {
        summary: { chapterCount: 1, imageCount: 1, tableCount: 0, wordCount: 2 },
        issues: [
          {
            id: "snapshot-only-issue",
            severity: "warning",
            type: "missing-image-asset",
            title: "Image was removed",
            message: "The deleted scene used an image.",
            chapterId: "snapshot-only-chapter",
            blockId: "snapshot-only-image-block"
          }
        ]
      }
    });

    const result = importBackupProjectsAsCopies({
      backup: parseLocalBackup(exportProjectBackup(project)),
      existingProjects: [],
      importedAt: "2026-06-10T00:00:00.000Z"
    });

    const importedSnapshot = result.importedProjects[0].book.versions[0].snapshot;
    const snapshotOnlyChapter = importedSnapshot.chapters.find((chapter) => chapter.title === "Deleted scene");
    const snapshotOnlyAsset = importedSnapshot.assets.find((asset) => asset.name === "removed-map.png");
    const snapshotOnlyBatch = importedSnapshot.importBatches.find((batch) => batch.sourceName === "removed.md");
    const snapshotOnlyImage = snapshotOnlyChapter?.content.find((block) => block.type === "image");

    expect(snapshotOnlyChapter?.id).toBeDefined();
    expect(snapshotOnlyChapter?.id).not.toBe("snapshot-only-chapter");
    expect(snapshotOnlyChapter?.content[0].id).not.toBe("snapshot-only-block");
    expect(snapshotOnlyImage).toMatchObject({ type: "image", assetId: snapshotOnlyAsset?.id });
    expect(snapshotOnlyAsset?.id).not.toBe("snapshot-only-asset");
    expect(snapshotOnlyBatch?.id).not.toBe("snapshot-only-batch");
    expect(snapshotOnlyBatch?.chapterIds).toEqual([snapshotOnlyChapter?.id]);
    expect(snapshotOnlyBatch?.assetIds).toEqual([snapshotOnlyAsset?.id]);
    expect(snapshotOnlyBatch?.diagnostics?.issues[0]).toMatchObject({
      chapterId: snapshotOnlyChapter?.id,
      blockId: snapshotOnlyImage?.id
    });
    expect(result.importedProjects[0].book.chapters.some((chapter) => chapter.id === "snapshot-only-chapter")).toBe(false);
    expect(result.importedProjects[0].book.assets.some((asset) => asset.id === "snapshot-only-asset")).toBe(false);
    expect(result.importedProjects[0].book.importBatches.some((batch) => batch.id === "snapshot-only-batch")).toBe(false);
  });

  it("uses incremented imported title suffixes when names already exist", () => {
    const existing = [
      sampleProject("Backup Source"),
      sampleProject("Backup Source (Imported)"),
      sampleProject("Backup Source (Imported 2)")
    ];

    const result = importBackupProjectsAsCopies({
      backup: parseLocalBackup(exportProjectBackup(sampleProject("Backup Source"))),
      existingProjects: existing
    });

    expect(result.importedProjects[0].book.title).toBe("Backup Source (Imported 3)");
  });

  it("imports backup when an existing project has a dirty scalar title", () => {
    const existing = sampleProject();
    existing.book.title = null as never;

    const result = importBackupProjectsAsCopies({
      backup: parseLocalBackup(exportProjectBackup(sampleProject("Backup Source"))),
      existingProjects: [existing]
    });

    expect(result.importedProjects[0].book.title).toBe("Backup Source");
  });

  it("imports backup when the existing project list contains dirty null entries", () => {
    const result = importBackupProjectsAsCopies({
      backup: parseLocalBackup(exportProjectBackup(sampleProject("Backup Source"))),
      existingProjects: [null as never]
    });

    expect(result.importedProjects[0].book.title).toBe("Backup Source");
  });

  it("rejects unsupported asset data URLs before import", () => {
    const project = sampleProject();
    project.book.assets[0].mimeType = "image/svg+xml";
    project.book.assets[0].dataUrl = "data:image/svg+xml;base64,PHN2Zy8+";
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("Unsupported image asset type");
  });

  it("imports the image/jpg alias accepted by the editor toolbar", () => {
    const project = sampleProject();
    project.book.assets[0].mimeType = "image/jpg";
    project.book.assets[0].dataUrl = "data:image/jpg;base64,aGVsbG8=";

    const backup = parseLocalBackup(exportProjectBackup(project));

    expect(backup.projects[0].book.assets[0]).toMatchObject({
      mimeType: "image/jpg",
      dataUrl: "data:image/jpg;base64,aGVsbG8="
    });
  });

  it("rejects dirty scalar asset data URLs before import", () => {
    const project = sampleProject();
    project.book.assets[0].dataUrl = null as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("invalid image asset payload");
  });

  it("rejects dirty null collection items before import", () => {
    const project = sampleProject();
    project.book.frontMatter[0] = null as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("front matter id");
  });

  it("rejects dirty bookmark reference ids before import", () => {
    const project = sampleProject();
    project.book.bookmarks[0].chapterId = null as never;
    project.book.bookmarks[0].blockId = { dirty: true } as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("bookmark chapterId");
  });

  it("rejects dirty chapter import batch ids before import", () => {
    const project = sampleProject();
    project.book.chapters[0].importBatchId = { dirty: true } as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("chapter importBatchId");
  });

  it("rejects dirty null content collections before import", () => {
    const project = sampleProject();
    project.book.chapters[0].content = null as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("chapter chapter-source content");
  });

  it("rejects dirty import batch id collections before import", () => {
    const project = sampleProject();
    project.book.importBatches[0].chapterIds = null as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("import batch chapterIds");
  });

  it("rejects dirty import batch id collection entries before import", () => {
    const project = sampleProject();
    project.book.importBatches[0].chapterIds = [null, "chapter-source"] as never;
    project.book.importBatches[0].assetIds = ["asset-source", null] as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("import batch chapterIds");
  });

  it("rejects dirty import batch diagnostics without issue collections before import", () => {
    const project = sampleProject();
    project.book.importBatches[0].diagnostics = {
      summary: { chapterCount: 1, imageCount: 1, tableCount: 0, wordCount: 10 }
    } as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("import batch diagnostics issues");
  });

  it("rejects dirty import batch diagnostics without summaries before import", () => {
    const project = sampleProject();
    project.book.importBatches[0].diagnostics = { issues: [] } as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("import batch diagnostics summary");
  });

  it("rejects dirty import batch diagnostic issue entries before import", () => {
    const project = sampleProject();
    project.book.importBatches[0].diagnostics = {
      summary: { chapterCount: 1, imageCount: 1, tableCount: 0, wordCount: 10 },
      issues: [null]
    } as never;
    const json = exportProjectBackup(project);

    expect(() => parseLocalBackup(json)).toThrow("import batch diagnostics issue");
  });

  it("creates readable backup filenames", () => {
    expect(backupFilename("警察署死体消失事件", "2026-06-10T00:00:00.000Z")).toBe(
      "警察署死体消失事件-backup-2026-06-10.json"
    );
    expect(backupFilename("A/B:C*D?", "2026-06-10T00:00:00.000Z")).toBe("A-B-C-D-backup-2026-06-10.json");
  });

  it("creates fallback backup filenames for dirty scalar titles", () => {
    expect(backupFilename(null as never, "2026-06-10T00:00:00.000Z")).toBe("book-backup-2026-06-10.json");
  });
});
