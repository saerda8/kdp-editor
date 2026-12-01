import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { bookReducer } from "../../src/state/bookReducer";
import type { Chapter, ImageAsset } from "../../src/domain/types";

const imageAsset = (id: string): ImageAsset => ({
  id,
  name: `${id}.png`,
  mimeType: "image/png",
  dataUrl: `data:image/png;base64,${id}`
});

describe("bookReducer", () => {
  it("renames a chapter", () => {
    const book = createBlankBook();
    const chapterId = book.chapters[0].id;

    const next = bookReducer(book, {
      type: "rename-chapter",
      chapterId,
      title: "A Better Beginning"
    });

    expect(next.chapters[0].title).toBe("A Better Beginning");
    expect(next.updatedAt).not.toBe(book.updatedAt);
  });

  it("adds a chapter when the saved chapter collection is dirty", () => {
    const book = createBlankBook();
    book.chapters = null as never;

    const next = bookReducer(book, { type: "add-chapter" });

    expect(next.chapters).toHaveLength(1);
    expect(next.chapters[0].title).toBe("Chapter 1");
    expect(next.updatedAt).not.toBe(book.updatedAt);
  });

  it("ignores chapter edits when the saved chapter collection is dirty", () => {
    const book = createBlankBook();
    book.chapters = null as never;

    const renamed = bookReducer(book, {
      type: "rename-chapter",
      chapterId: "missing-chapter",
      title: "No crash"
    });
    const planned = bookReducer(book, {
      type: "update-chapter-planning",
      chapterId: "missing-chapter",
      planning: { synopsis: "No crash" }
    });
    const selected = bookReducer(book, {
      type: "select-content",
      chapterId: "missing-chapter",
      content: [{ id: "paragraph-1", type: "paragraph", text: "No crash" }]
    });

    expect(renamed.chapters).toEqual([]);
    expect(planned).toBe(book);
    expect(selected.chapters).toEqual([]);
  });

  it("ignores chapter edits when saved chapter entries are dirty", () => {
    const book = createBlankBook();
    book.chapters = [null] as never;

    const added = bookReducer(book, { type: "add-chapter" });
    const renamed = bookReducer(book, {
      type: "rename-chapter",
      chapterId: "missing-chapter",
      title: "No crash"
    });
    const planned = bookReducer(book, {
      type: "update-chapter-planning",
      chapterId: "missing-chapter",
      planning: { synopsis: "No crash" }
    });
    const selected = bookReducer(book, {
      type: "select-content",
      chapterId: "missing-chapter",
      content: [{ id: "paragraph-1", type: "paragraph", text: "No crash" }]
    });

    expect(added.chapters.map((chapter) => chapter.title)).toEqual(["Chapter 1"]);
    expect(renamed.chapters).toEqual([]);
    expect(planned).toBe(book);
    expect(selected.chapters).toEqual([]);
  });

  it("ignores chapter structure actions when saved reducer collections are dirty", () => {
    const dirtyChapters = createBlankBook();
    dirtyChapters.chapters = null as never;

    expect(bookReducer(dirtyChapters, { type: "duplicate-chapter", chapterId: "missing-chapter" })).toBe(dirtyChapters);
    expect(bookReducer(dirtyChapters, { type: "delete-chapter", chapterId: "missing-chapter" })).toBe(dirtyChapters);
    expect(bookReducer(dirtyChapters, { type: "merge-chapter-down", chapterId: "missing-chapter" })).toBe(dirtyChapters);
    expect(bookReducer(dirtyChapters, { type: "reorder-chapter", chapterId: "missing-chapter", targetIndex: 0 })).toBe(
      dirtyChapters
    );

    const dirtyReferences = createBlankBook();
    dirtyReferences.chapters = [
      { id: "chapter-one", title: "One", content: [{ id: "block-one", type: "paragraph", text: "One" }] },
      { id: "chapter-two", title: "Two", content: [{ id: "block-two", type: "paragraph", text: "Two" }] }
    ];
    dirtyReferences.bookmarks = null as never;
    dirtyReferences.importBatches = null as never;

    const merged = bookReducer(dirtyReferences, { type: "merge-chapter-down", chapterId: "chapter-one" });

    expect(merged.chapters.map((chapter) => chapter.id)).toEqual(["chapter-one"]);
    expect(merged.bookmarks).toEqual([]);
    expect(merged.importBatches).toEqual([]);
  });

  it("updates chapter planning metadata without changing chapter content", () => {
    const book = createBlankBook();
    const chapterId = book.chapters[0].id;

    const next = bookReducer(book, {
      type: "update-chapter-planning",
      chapterId,
      planning: {
        synopsis: "A detective enters the rain-soaked archive.",
        status: "drafting",
        pov: "Detective Mara",
        location: "Archive basement",
        storyDate: "Night 3",
        notes: "Raise the clue earlier."
      }
    });

    expect(next.chapters[0].planning).toEqual({
      synopsis: "A detective enters the rain-soaked archive.",
      status: "drafting",
      pov: "Detective Mara",
      location: "Archive basement",
      storyDate: "Night 3",
      notes: "Raise the clue earlier."
    });
    expect(next.chapters[0].content).toEqual(book.chapters[0].content);
    expect(next.updatedAt).not.toBe(book.updatedAt);
  });

  it("ignores chapter planning updates for missing chapters", () => {
    const book = createBlankBook();

    const next = bookReducer(book, {
      type: "update-chapter-planning",
      chapterId: "missing-chapter",
      planning: { synopsis: "Should not be saved" }
    });

    expect(next).toBe(book);
  });

  it("updates chapter planning when saved planning text fields are dirty", () => {
    const book = createBlankBook();
    const chapterId = book.chapters[0].id;
    book.chapters[0].planning = { synopsis: 7, pov: null, notes: "Keep me" } as never;

    const next = bookReducer(book, {
      type: "update-chapter-planning",
      chapterId,
      planning: { location: "Archive" }
    });

    expect(next.chapters[0].planning).toEqual({ location: "Archive", notes: "Keep me" });
  });

  it("duplicates a chapter with fresh manuscript ids and copied planning metadata", () => {
    const book = createBlankBook();
    const source = book.chapters[0];
    source.title = "Opening";
    source.planning = {
      synopsis: "A quiet start.",
      status: "drafting",
      pov: "Mara",
      location: "Station",
      notes: "Keep the clue."
    };
    source.content = [
      {
        id: "paragraph-1",
        type: "paragraph",
        text: "Body with note",
        notes: [{ id: "note-1", kind: "footnote", text: "Private aside." }]
      },
      {
        id: "message-1",
        type: "text-message",
        entries: [{ id: "entry-1", sender: "Mara", direction: "incoming", text: "Where are you?" }]
      }
    ];

    const next = bookReducer(book, { type: "duplicate-chapter", chapterId: source.id });
    const copy = next.chapters[1];

    expect(next.chapters.map((chapter) => chapter.title)).toEqual(["Opening", "Opening Copy"]);
    expect(copy.id).not.toBe(source.id);
    expect(copy.planning).toEqual(source.planning);
    expect(copy.content[0].id).not.toBe("paragraph-1");
    expect(copy.content[0]).toMatchObject({ type: "paragraph", text: "Body with note" });
    if (copy.content[0].type !== "paragraph") throw new Error("Expected paragraph copy");
    expect(copy.content[0].notes?.[0]).toMatchObject({ kind: "footnote", text: "Private aside." });
    expect(copy.content[0].notes?.[0].id).not.toBe("note-1");
    if (copy.content[1].type !== "text-message") throw new Error("Expected text message copy");
    expect(copy.content[1].entries[0]).toMatchObject({ sender: "Mara", direction: "incoming", text: "Where are you?" });
    expect(copy.content[1].entries[0].id).not.toBe("entry-1");
    expect(next.updatedAt).not.toBe(book.updatedAt);
  });

  it("duplicates a chapter with dirty text-message entries", () => {
    const book = createBlankBook();
    const source = book.chapters[0];
    source.content = [
      {
        id: "message-1",
        type: "text-message",
        entries: [
          null,
          "dirty",
          { id: "entry-1", sender: "Mara", direction: "incoming", text: "Still here" },
          { id: "entry-2", sender: null, direction: "incoming", text: "Drop me" },
          { id: "entry-3", sender: "Mara", direction: "sideways", text: "Drop me" },
          { id: "entry-4", sender: "Mara", direction: "outgoing", text: null }
        ]
      } as never
    ];

    const next = bookReducer(book, { type: "duplicate-chapter", chapterId: source.id });
    const copy = next.chapters[1];

    if (copy.content[0].type !== "text-message") throw new Error("Expected text message copy");
    expect(copy.content[0].entries).toHaveLength(1);
    expect(copy.content[0].entries[0]).toMatchObject({ sender: "Mara", direction: "incoming", text: "Still here" });
    expect(copy.content[0].entries[0].id).not.toBe("entry-1");
  });

  it("duplicates a chapter with dirty paragraph notes", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "paragraph-1",
        type: "paragraph",
        text: "Body with notes",
        notes: [null, { id: "note-1", kind: "footnote", text: "Keep this note." }]
      } as never
    ];

    const next = bookReducer(book, { type: "duplicate-chapter", chapterId: book.chapters[0].id });
    const copy = next.chapters[1].content[0];

    if (copy.type !== "paragraph") throw new Error("Expected paragraph copy");
    expect(copy.notes).toHaveLength(1);
    expect(copy.notes?.[0]).toMatchObject({ kind: "footnote", text: "Keep this note." });
    expect(copy.notes?.[0].id).not.toBe("note-1");
  });

  it("duplicates chapters with dirty nested content collections", () => {
    const dirtyContent = createBlankBook();
    dirtyContent.chapters[0].content = null as never;

    const copiedEmpty = bookReducer(dirtyContent, { type: "duplicate-chapter", chapterId: dirtyContent.chapters[0].id });

    expect(copiedEmpty.chapters[1].content).toEqual([]);

    const dirtyBlocks = createBlankBook();
    dirtyBlocks.chapters[0].content = [
      { id: "list-1", type: "unordered-list", items: null, htmlItems: null } as never,
      { id: "table-1", type: "table", rows: [null], caption: "Broken table" } as never
    ];

    const copiedBlocks = bookReducer(dirtyBlocks, { type: "duplicate-chapter", chapterId: dirtyBlocks.chapters[0].id });

    expect(copiedBlocks.chapters[1].content[0]).toMatchObject({ type: "unordered-list", items: [] });
    expect(copiedBlocks.chapters[1].content[1]).toMatchObject({ type: "table", rows: [[]] });
  });

  it("duplicates chapters with dirty list item entries", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "list-1", type: "unordered-list", items: [null, "Keep item"], htmlItems: [null, "<strong>Keep item</strong>"] } as never
    ];

    const next = bookReducer(book, { type: "duplicate-chapter", chapterId: book.chapters[0].id });
    const copy = next.chapters[1].content[0];

    if (copy.type !== "unordered-list") throw new Error("Expected list copy");
    expect(copy.items).toEqual(["Keep item"]);
    expect(copy.htmlItems).toEqual(["<strong>Keep item</strong>"]);
  });

  it("duplicates chapters with dirty table cell entries", () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "table-1", type: "table", rows: [[null, "Keep cell"]] } as never];

    const next = bookReducer(book, { type: "duplicate-chapter", chapterId: book.chapters[0].id });
    const copy = next.chapters[1].content[0];

    if (copy.type !== "table") throw new Error("Expected table copy");
    expect(copy.rows).toEqual([["Keep cell"]]);
  });

  it("duplicates chapters with dirty nested content block entries", () => {
    const book = createBlankBook();
    book.chapters[0].content = [null, { id: "paragraph-1", type: "paragraph", text: "Safe copy" }] as never;

    const next = bookReducer(book, { type: "duplicate-chapter", chapterId: book.chapters[0].id });

    expect(next.chapters[1].content).toHaveLength(1);
    expect(next.chapters[1].content[0]).toMatchObject({ type: "paragraph", text: "Safe copy" });
    expect(next.chapters[1].content[0].id).not.toBe("paragraph-1");
  });

  it("prunes image assets with dirty nested content block entries", () => {
    const book = createBlankBook();
    book.chapters = [
      { id: "chapter-one", title: "One", content: [null] as never },
      { id: "chapter-two", title: "Two", content: [{ id: "image-one", type: "image", assetId: "asset-one", alt: "" }] }
    ];
    book.assets = [imageAsset("asset-one")];

    const next = bookReducer(book, { type: "delete-chapter", chapterId: "chapter-two" });

    expect(next.chapters).toHaveLength(1);
    expect(next.assets).toEqual([]);
  });

  it("merges a chapter down and preserves jump targets from the removed chapter", () => {
    const book = createBlankBook();
    book.chapters = [
      {
        id: "chapter-one",
        title: "Chapter One",
        content: [{ id: "block-one", type: "paragraph", text: "First" }]
      },
      {
        id: "chapter-two",
        title: "Chapter Two",
        content: [{ id: "block-two", type: "paragraph", text: "Second" }]
      }
    ];
    book.bookmarks = [
      {
        id: "bookmark-two",
        chapterId: "chapter-two",
        blockId: "block-two",
        name: "Check this",
        resolved: false
      }
    ];
    book.importBatches = [
      {
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: ["chapter-one", "chapter-two"],
        assetIds: [],
        diagnostics: {
          summary: { chapterCount: 2, imageCount: 0, tableCount: 0, wordCount: 2 },
          issues: [
            {
              id: "issue-two",
              severity: "warning",
              type: "page-artifact",
              title: "Possible page artifact",
              message: "Page 12 looks like imported page furniture.",
              chapterId: "chapter-two",
              blockId: "block-two"
            }
          ]
        }
      }
    ];

    const next = bookReducer(book, { type: "merge-chapter-down", chapterId: "chapter-one" });

    expect(next.chapters).toHaveLength(1);
    expect(next.chapters[0]).toMatchObject({ id: "chapter-one", title: "Chapter One" });
    expect(next.chapters[0].content.map((block) => block.id)).toEqual(["block-one", "block-two"]);
    expect(next.bookmarks[0]).toMatchObject({ chapterId: "chapter-one", blockId: "block-two" });
    expect(next.importBatches[0].chapterIds).toEqual(["chapter-one"]);
    expect(next.importBatches[0].diagnostics?.issues[0]).toMatchObject({
      chapterId: "chapter-one",
      blockId: "block-two"
    });
    expect(next.updatedAt).not.toBe(book.updatedAt);
  });

  it("splits a chapter at a block boundary and retargets references", () => {
    const book = createBlankBook();
    book.chapters = [{
      id: "chapter-one", title: "Chapter One", importBatchId: "batch-1",
      content: [
        { id: "block-one", type: "paragraph", text: "First" },
        { id: "block-two", type: "paragraph", text: "Second" },
        { id: "block-three", type: "paragraph", text: "Third" }
      ]
    }];
    book.bookmarks = [{ id: "bookmark-2", chapterId: "chapter-one", blockId: "block-two", name: "Second", resolved: false }];
    book.importBatches = [{
      id: "batch-1", sourceName: "draft.md", sourceType: "markdown", createdAt: "2026-01-01T00:00:00.000Z",
      chapterIds: ["chapter-one"], assetIds: [], diagnostics: {
        summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 3 },
        issues: [{ id: "issue-2", severity: "warning", type: "page-artifact", title: "Artifact", message: "Review", chapterId: "chapter-one", blockId: "block-two" }]
      }
    }];
    const next = bookReducer(book, { type: "split-chapter", chapterId: "chapter-one", blockId: "block-two", newChapterId: "chapter-two" });
    expect(next.chapters.map((chapter) => chapter.id)).toEqual(["chapter-one", "chapter-two"]);
    expect(next.chapters[0].content.map((block) => block.id)).toEqual(["block-one"]);
    expect(next.chapters[1].content.map((block) => block.id)).toEqual(["block-two", "block-three"]);
    expect(next.bookmarks[0].chapterId).toBe("chapter-two");
    expect(next.importBatches[0].chapterIds).toEqual(["chapter-one", "chapter-two"]);
    expect(next.importBatches[0].diagnostics?.issues[0].chapterId).toBe("chapter-two");
  });

  it("restores only the selected chapter from a full version snapshot", () => {
    const book = createBlankBook();
    const chapterId = book.chapters[0].id;
    const other: Chapter = { id: "chapter-two", title: "Other current", content: [{ id: "other-block", type: "paragraph", text: "Keep" }] };
    book.chapters = [{ ...book.chapters[0], title: "Changed", content: [{ id: "current-block", type: "paragraph", text: "Current" }] }, other];
    const snapshot = structuredClone(book);
    snapshot.chapters[0] = { ...snapshot.chapters[0], title: "Saved", content: [{ id: "saved-block", type: "paragraph", text: "Saved" }] };
    book.versions = [{ id: "version-1", name: "Checkpoint", createdAt: "2026-01-01T00:00:00.000Z", snapshot }];
    const next = bookReducer(book, { type: "restore-version-chapter", versionId: "version-1", chapterId });
    expect(next.chapters[0]).toMatchObject({ id: chapterId, title: "Saved" });
    expect(next.chapters[1]).toEqual(other);
    expect(next.versions).toHaveLength(1);
  });

  it("handles dirty import batch chapter references during structural reducer actions", () => {
    const book = createBlankBook();
    book.chapters = [
      { id: "chapter-one", title: "One", content: [{ id: "block-one", type: "paragraph", text: "One" }] },
      { id: "chapter-two", title: "Two", content: [{ id: "block-two", type: "paragraph", text: "Two" }] }
    ];
    book.importBatches = [
      {
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: null,
        assetIds: [],
        diagnostics: { summary: { chapterCount: 2, imageCount: 0, tableCount: 0, wordCount: 2 }, issues: null }
      } as never
    ];

    const merged = bookReducer(book, { type: "merge-chapter-down", chapterId: "chapter-one" });
    const deleted = bookReducer(book, { type: "delete-import-batch", batchId: "batch-1" });

    expect(merged.importBatches[0].chapterIds).toEqual([]);
    expect(merged.importBatches[0].diagnostics?.issues).toEqual([]);
    expect(deleted.chapters.map((chapter) => chapter.id)).toEqual(["chapter-one", "chapter-two"]);
    expect(deleted.importBatches).toEqual([]);
  });

  it("drops dirty import batch chapter id entries during structural reducer actions", () => {
    const book = createBlankBook();
    book.chapters = [
      { id: "chapter-one", title: "One", content: [{ id: "block-one", type: "paragraph", text: "One" }] },
      { id: "chapter-two", title: "Two", content: [{ id: "block-two", type: "paragraph", text: "Two" }] }
    ];
    book.importBatches = [
      {
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: [null, "chapter-two"],
        assetIds: []
      } as never
    ];

    const merged = bookReducer(book, { type: "merge-chapter-down", chapterId: "chapter-one" });

    expect(merged.importBatches[0].chapterIds).toEqual(["chapter-one"]);
  });

  it("handles dirty import batch diagnostic issue entries during structural reducer actions", () => {
    const book = createBlankBook();
    book.chapters = [
      { id: "chapter-one", title: "One", content: [{ id: "block-one", type: "paragraph", text: "One" }] },
      { id: "chapter-two", title: "Two", content: [{ id: "block-two", type: "paragraph", text: "Two" }] }
    ];
    book.importBatches = [
      {
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: ["chapter-one", "chapter-two"],
        assetIds: [],
        diagnostics: { summary: { chapterCount: 2, imageCount: 0, tableCount: 0, wordCount: 2 }, issues: [null] }
      } as never
    ];

    const merged = bookReducer(book, { type: "merge-chapter-down", chapterId: "chapter-one" });

    expect(merged.importBatches[0].diagnostics?.issues).toEqual([]);
  });

  it("upserts image assets without changing manuscript content", () => {
    const book = createBlankBook();

    const next = bookReducer(book, {
      type: "upsert-image-asset",
      asset: {
        id: "asset-toolbar",
        name: "cover.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc",
        width: 320,
        height: 200
      }
    });

    expect(next.assets).toEqual([
      {
        id: "asset-toolbar",
        name: "cover.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc",
        width: 320,
        height: 200
      }
    ]);
    expect(next.chapters).toEqual(book.chapters);
    expect(next.updatedAt).not.toBe(book.updatedAt);

    const replaced = bookReducer(next, {
      type: "upsert-image-asset",
      asset: {
        id: "asset-toolbar",
        name: "cover-replaced.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,def"
      }
    });

    expect(replaced.assets).toHaveLength(1);
    expect(replaced.assets[0]).toMatchObject({
      id: "asset-toolbar",
      name: "cover-replaced.png",
      dataUrl: "data:image/png;base64,def"
    });
  });

  it("upserts image assets when the saved asset collection is dirty", () => {
    const book = createBlankBook();
    book.assets = null as never;

    const next = bookReducer(book, {
      type: "upsert-image-asset",
      asset: imageAsset("asset-toolbar")
    });

    expect(next.assets.map((asset) => asset.id)).toEqual(["asset-toolbar"]);
  });

  it("upserts image assets when saved asset entries are dirty", () => {
    const book = createBlankBook();
    book.assets = [null] as never;

    const next = bookReducer(book, {
      type: "upsert-image-asset",
      asset: imageAsset("asset-toolbar")
    });

    expect(next.assets.map((asset) => asset.id)).toEqual(["asset-toolbar"]);
  });

  it("removes an image asset when chapter content stops referencing it", () => {
    const book = createBlankBook();
    book.assets = [imageAsset("asset-orphan")];
    book.chapters[0].content = [{ id: "image-1", type: "image", assetId: "asset-orphan", alt: "Rain map" }];

    const next = bookReducer(book, {
      type: "select-content",
      chapterId: book.chapters[0].id,
      content: [{ id: "paragraph-1", type: "paragraph", text: "No image remains." }]
    });

    expect(next.assets.map((asset) => asset.id)).toEqual([]);
  });

  it("restores image assets carried by chapter content updates before pruning orphaned assets", () => {
    const book = createBlankBook();
    book.assets = [imageAsset("asset-stale")];

    const next = bookReducer(book, {
      type: "select-content",
      chapterId: book.chapters[0].id,
      content: [{ id: "image-restored", type: "image", assetId: "asset-restored", alt: "Restored image" }],
      assets: [imageAsset("asset-restored")]
    });

    expect(next.assets.map((asset) => asset.id)).toEqual(["asset-restored"]);
  });

  it("keeps an image asset while another chapter or front matter item still references it", () => {
    const book = createBlankBook();
    book.assets = [imageAsset("asset-shared"), imageAsset("asset-front")];
    book.chapters = [
      {
        id: "chapter-one",
        title: "Chapter One",
        content: [{ id: "image-1", type: "image", assetId: "asset-shared", alt: "First use" }]
      },
      {
        id: "chapter-two",
        title: "Chapter Two",
        content: [{ id: "image-2", type: "image", assetId: "asset-shared", alt: "Second use" }]
      }
    ];
    book.frontMatter[0].content = [{ id: "front-image", type: "image", assetId: "asset-front", alt: "Front use" }];

    const next = bookReducer(book, {
      type: "select-content",
      chapterId: "chapter-one",
      content: [{ id: "paragraph-1", type: "paragraph", text: "Removed first use only." }]
    });

    expect(next.assets.map((asset) => asset.id)).toEqual(["asset-shared", "asset-front"]);
  });

  it("removes image assets orphaned by deleting chapters or front matter", () => {
    const book = createBlankBook();
    book.assets = [imageAsset("asset-chapter"), imageAsset("asset-front")];
    book.chapters = [
      {
        id: "chapter-one",
        title: "Chapter One",
        content: [{ id: "text-1", type: "paragraph", text: "Keep the book alive." }]
      },
      {
        id: "chapter-two",
        title: "Chapter Two",
        content: [{ id: "image-2", type: "image", assetId: "asset-chapter", alt: "Delete me" }]
      }
    ];
    book.frontMatter = [
      {
        id: "front-one",
        kind: "title-page",
        title: "Title Page",
        includeInExport: true,
        content: [{ id: "front-image", type: "image", assetId: "asset-front", alt: "Front use" }]
      }
    ];

    const withoutChapter = bookReducer(book, { type: "delete-chapter", chapterId: "chapter-two" });
    const withoutFrontMatter = bookReducer(withoutChapter, { type: "delete-front-matter", frontMatterId: "front-one" });

    expect(withoutChapter.assets.map((asset) => asset.id)).toEqual(["asset-front"]);
    expect(withoutFrontMatter.assets.map((asset) => asset.id)).toEqual([]);
  });

  it("renames a front matter item", () => {
    const book = createBlankBook();
    const frontMatterId = book.frontMatter[0].id;

    const next = bookReducer(book, {
      type: "rename-front-matter",
      frontMatterId,
      title: "My Title Page"
    });

    expect(next.frontMatter[0].title).toBe("My Title Page");
    expect(next.chapters[0].title).toBe(book.chapters[0].title);
    expect(next.updatedAt).not.toBe(book.updatedAt);
  });

  it("updates front matter content", () => {
    const book = createBlankBook();
    const frontMatterId = book.frontMatter[1].id;
    const newContent = [
      { id: "block-test", type: "paragraph" as const, text: "Copyright © 2026" }
    ];

    const next = bookReducer(book, {
      type: "select-front-matter-content",
      frontMatterId,
      content: newContent
    });

    expect(next.frontMatter[1].content).toEqual(newContent);
    expect(next.frontMatter[0].content).toEqual([]);
    expect(next.updatedAt).not.toBe(book.updatedAt);
  });

  it("ignores front matter edits when the saved front matter collection is dirty", () => {
    const book = createBlankBook();
    book.frontMatter = null as never;

    const renamed = bookReducer(book, {
      type: "rename-front-matter",
      frontMatterId: "missing-front",
      title: "No crash"
    });
    const selected = bookReducer(book, {
      type: "select-front-matter-content",
      frontMatterId: "missing-front",
      content: [{ id: "paragraph-1", type: "paragraph", text: "No crash" }]
    });
    const deleted = bookReducer(book, {
      type: "delete-front-matter",
      frontMatterId: "missing-front"
    });

    expect(renamed.frontMatter).toEqual([]);
    expect(selected.frontMatter).toEqual([]);
    expect(deleted.frontMatter).toEqual([]);
  });

  it("ignores front matter edits when saved front matter entries are dirty", () => {
    const book = createBlankBook();
    book.frontMatter = [null] as never;

    const renamed = bookReducer(book, {
      type: "rename-front-matter",
      frontMatterId: "missing-front",
      title: "No crash"
    });
    const selected = bookReducer(book, {
      type: "select-front-matter-content",
      frontMatterId: "missing-front",
      content: [{ id: "paragraph-1", type: "paragraph", text: "No crash" }]
    });
    const deleted = bookReducer(book, {
      type: "delete-front-matter",
      frontMatterId: "missing-front"
    });

    expect(renamed.frontMatter).toEqual([]);
    expect(selected.frontMatter).toEqual([]);
    expect(deleted.frontMatter).toEqual([]);
  });

  it("adds and resolves bookmarks when the saved bookmark collection is dirty", () => {
    const book = createBlankBook();
    book.bookmarks = null as never;

    const added = bookReducer(book, {
      type: "add-bookmark",
      bookmark: {
        id: "bookmark-1",
        chapterId: book.chapters[0].id,
        blockId: book.chapters[0].content[0].id,
        name: "Review this",
        resolved: false
      }
    });

    expect(added.bookmarks.map((bookmark) => bookmark.id)).toEqual(["bookmark-1"]);

    const resolved = bookReducer(added, { type: "resolve-bookmark", bookmarkId: "bookmark-1" });

    expect(resolved.bookmarks[0]).toMatchObject({ id: "bookmark-1", resolved: true });
  });

  it("adds and resolves bookmarks when saved bookmark entries are dirty", () => {
    const book = createBlankBook();
    book.bookmarks = [null] as never;

    const added = bookReducer(book, {
      type: "add-bookmark",
      bookmark: {
        id: "bookmark-1",
        chapterId: book.chapters[0].id,
        blockId: book.chapters[0].content[0].id,
        name: "Review this",
        resolved: false
      }
    });

    expect(added.bookmarks.map((bookmark) => bookmark.id)).toEqual(["bookmark-1"]);

    const resolved = bookReducer(added, { type: "resolve-bookmark", bookmarkId: "bookmark-1" });

    expect(resolved.bookmarks[0]).toMatchObject({ id: "bookmark-1", resolved: true });
  });

  it("saves and ignores missing versions when the saved version collection is dirty", () => {
    const book = createBlankBook();
    book.versions = null as never;

    const saved = bookReducer(book, { type: "save-version", name: "Checkpoint" });

    expect(saved.versions).toHaveLength(1);
    expect(saved.versions[0]).toMatchObject({ name: "Checkpoint" });

    const restored = bookReducer(book, { type: "restore-version", versionId: "missing-version" });

    expect(restored).toBe(book);
  });

  it("saves and ignores missing versions when saved version entries are dirty", () => {
    const book = createBlankBook();
    book.versions = [null] as never;

    const saved = bookReducer(book, { type: "save-version", name: "Checkpoint" });

    expect(saved.versions).toHaveLength(1);
    expect(saved.versions[0]).toMatchObject({ name: "Checkpoint" });

    const restored = bookReducer(book, { type: "restore-version", versionId: "missing-version" });

    expect(restored).toBe(book);
  });

  it("deletes all chapters from an import batch", () => {
    const book = createBlankBook();
    const imported = { ...book.chapters[0], id: "chapter-imported", importBatchId: "batch-1" };
    const next = bookReducer(
      {
        ...book,
        chapters: [...book.chapters, imported],
        importBatches: [
          {
            id: "batch-1",
            sourceName: "draft.md",
            sourceType: "markdown",
            createdAt: "2026-05-28T00:00:00.000Z",
            chapterIds: ["chapter-imported"],
            assetIds: []
          }
        ]
      },
      { type: "delete-import-batch", batchId: "batch-1" }
    );

    expect(next.chapters.map((chapter) => chapter.id)).not.toContain("chapter-imported");
    expect(next.importBatches).toHaveLength(0);
  });

  it("keeps a merged chapter that is still owned by another import batch", () => {
    const book = createBlankBook();
    book.chapters = [
      {
        id: "chapter-a",
        title: "Chapter A",
        importBatchId: "batch-a",
        content: [{ id: "block-a", type: "paragraph", text: "Alpha" }]
      },
      {
        id: "chapter-b",
        title: "Chapter B",
        importBatchId: "batch-b",
        content: [{ id: "block-b", type: "paragraph", text: "Beta" }]
      }
    ];
    book.importBatches = [
      {
        id: "batch-a",
        sourceName: "a.md",
        sourceType: "markdown",
        createdAt: "2026-08-31T00:00:00.000Z",
        chapterIds: ["chapter-a"],
        assetIds: []
      },
      {
        id: "batch-b",
        sourceName: "b.md",
        sourceType: "markdown",
        createdAt: "2026-08-31T00:00:01.000Z",
        chapterIds: ["chapter-b"],
        assetIds: []
      }
    ];

    const merged = bookReducer(book, { type: "merge-chapter-down", chapterId: "chapter-a" });
    const next = bookReducer(merged, { type: "delete-import-batch", batchId: "batch-b" });

    expect(next.chapters).toHaveLength(1);
    expect(next.chapters[0].id).toBe("chapter-a");
    expect(next.chapters[0].content.map((block) => block.id)).toEqual(["block-a", "block-b"]);
    expect(next.importBatches.map((batch) => batch.id)).toEqual(["batch-a"]);
  });

  it("keeps imported image assets that are still referenced after deleting an import batch", () => {
    const book = createBlankBook();
    book.assets = [imageAsset("asset-imported")];
    book.chapters = [
      {
        id: "chapter-imported",
        title: "Imported",
        importBatchId: "batch-1",
        content: [{ id: "image-imported", type: "image", assetId: "asset-imported", alt: "Imported image" }]
      },
      {
        id: "chapter-copy",
        title: "Copy",
        content: [{ id: "image-copy", type: "image", assetId: "asset-imported", alt: "Copied image" }]
      }
    ];
    book.importBatches = [
      {
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-05-28T00:00:00.000Z",
        chapterIds: ["chapter-imported"],
        assetIds: ["asset-imported"]
      }
    ];

    const next = bookReducer(book, { type: "delete-import-batch", batchId: "batch-1" });

    expect(next.chapters.map((chapter) => chapter.id)).toEqual(["chapter-copy"]);
    expect(next.assets.map((asset) => asset.id)).toEqual(["asset-imported"]);
  });

  it("deletes an import batch when saved chapter and asset collections are dirty", () => {
    const book = createBlankBook();
    book.chapters = null as never;
    book.assets = null as never;
    book.importBatches = [
      {
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-05-28T00:00:00.000Z",
        chapterIds: ["chapter-imported"],
        assetIds: ["asset-imported"]
      }
    ];

    const next = bookReducer(book, { type: "delete-import-batch", batchId: "batch-1" });

    expect(next.chapters).toEqual([]);
    expect(next.assets).toEqual([]);
    expect(next.importBatches).toEqual([]);
  });

  it("stores import diagnostics with appended batches", () => {
    const book = createBlankBook();
    const imported = { ...book.chapters[0], id: "chapter-imported", importBatchId: "batch-1" };

    const next = bookReducer(book, {
      type: "append-import",
      chapters: [imported],
      assets: [],
      batch: {
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-05-28T00:00:00.000Z",
        chapterIds: ["chapter-imported"],
        assetIds: [],
        diagnostics: {
          summary: {
            chapterCount: 1,
            imageCount: 0,
            tableCount: 0,
            wordCount: 42
          },
          issues: [
            {
              id: "issue-1",
              severity: "warning",
              type: "page-artifact",
              title: "Possible page artifact",
              message: "Page 1 looks like imported page furniture.",
              chapterId: "chapter-imported"
            }
          ]
        }
      }
    });

    expect(next.importBatches[0].diagnostics).toEqual({
      summary: {
        chapterCount: 1,
        imageCount: 0,
        tableCount: 0,
        wordCount: 42
      },
      issues: [
        {
          id: "issue-1",
          severity: "warning",
          type: "page-artifact",
          title: "Possible page artifact",
          message: "Page 1 looks like imported page furniture.",
          chapterId: "chapter-imported"
        }
      ]
    });
  });

  it("appends imported content when saved import collections are dirty", () => {
    const book = createBlankBook();
    const imported = { ...book.chapters[0], id: "chapter-imported", importBatchId: "batch-1" };
    book.chapters = null as never;
    book.assets = null as never;
    book.importBatches = null as never;

    const next = bookReducer(book, {
      type: "append-import",
      chapters: [imported],
      assets: [imageAsset("asset-imported")],
      batch: {
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-05-28T00:00:00.000Z",
        chapterIds: ["chapter-imported"],
        assetIds: ["asset-imported"]
      }
    });

    expect(next.chapters.map((chapter) => chapter.id)).toEqual(["chapter-imported"]);
    expect(next.assets.map((asset) => asset.id)).toEqual(["asset-imported"]);
    expect(next.importBatches.map((batch) => batch.id)).toEqual(["batch-1"]);
  });

  it("appends and ignores missing import batches when saved import batch entries are dirty", () => {
    const book = createBlankBook();
    const imported = { ...book.chapters[0], id: "chapter-imported", importBatchId: "batch-1" };
    book.importBatches = [null] as never;

    const next = bookReducer(book, {
      type: "append-import",
      chapters: [imported],
      assets: [imageAsset("asset-imported")],
      batch: {
        id: "batch-1",
        sourceName: "draft.md",
        sourceType: "markdown",
        createdAt: "2026-05-28T00:00:00.000Z",
        chapterIds: ["chapter-imported"],
        assetIds: ["asset-imported"]
      }
    });

    expect(next.importBatches.map((batch) => batch.id)).toEqual(["batch-1"]);

    const deleted = bookReducer(book, { type: "delete-import-batch", batchId: "missing-batch" });

    expect(deleted).toBe(book);
  });
});
