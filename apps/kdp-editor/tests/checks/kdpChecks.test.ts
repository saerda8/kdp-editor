import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { runKdpChecks } from "../../src/checks/kdpChecks";

describe("runKdpChecks", () => {
  it("reports missing author and empty chapters", () => {
    const book = createBlankBook();
    book.author = "";
    book.chapters[0].content = [];

    const results = runKdpChecks(book);

    expect(results.map((result) => result.id)).toContain("missing-author");
    expect(results.map((result) => result.id)).toContain("empty-chapter");
  });

  it("returns group, fix hint, location, and target metadata for existing checks", () => {
    const book = createBlankBook();
    book.author = "";
    book.chapters[0].title = "";
    book.chapters[0].content = [];

    const results = runKdpChecks(book);
    const missingAuthor = results.find((result) => result.id === "missing-author");
    const missingChapterTitle = results.find((result) => result.id === "missing-chapter-title");
    const emptyChapter = results.find((result) => result.id === "empty-chapter");

    expect(missingAuthor).toMatchObject({
      severity: "error",
      group: "book-basics",
      locationLabel: "Book settings",
      fixHint: "Add the author name in book settings.",
      target: { type: "book-settings" }
    });
    expect(missingChapterTitle).toMatchObject({
      severity: "error",
      group: "structure",
      locationLabel: "Untitled chapter",
      fixHint: "Open the chapter and add a title.",
      target: { type: "chapter", chapterId: book.chapters[0].id }
    });
    expect(emptyChapter).toMatchObject({
      severity: "warning",
      group: "structure",
      locationLabel: "Untitled chapter",
      fixHint: "Add manuscript content or remove the empty chapter.",
      target: { type: "chapter", chapterId: book.chapters[0].id }
    });
  });

  it("warns about unresolved bookmarks", () => {
    const book = createBlankBook();
    book.bookmarks.push({
      id: "bookmark-1",
      chapterId: book.chapters[0].id,
      blockId: "block-1",
      name: "Fix later",
      resolved: false
    });

    expect(runKdpChecks(book).map((result) => result.id)).toContain("unresolved-bookmarks");
  });

  it("does not crash KDP checks on dirty bookmarks", () => {
    const book = createBlankBook();
    book.bookmarks = null as never;

    expect(() => runKdpChecks(book)).not.toThrow();
  });

  it("does not crash KDP checks on dirty bookmark entries", () => {
    const book = createBlankBook();
    book.bookmarks = [null] as never;

    expect(() => runKdpChecks(book)).not.toThrow();
    expect(runKdpChecks(book).map((result) => result.id)).not.toContain("unresolved-bookmarks");
  });

  it("does not count dirty bookmark records as unresolved bookmarks", () => {
    const book = createBlankBook();
    book.bookmarks = [{ resolved: false }] as never;

    expect(runKdpChecks(book).map((result) => result.id)).not.toContain("unresolved-bookmarks");
  });

  it("does not crash KDP checks on dirty chapter collections", () => {
    const book = createBlankBook();
    book.chapters = null as never;

    expect(() => runKdpChecks(book)).not.toThrow();
  });

  it("does not report dirty scalar chapters as actionable KDP chapter targets", () => {
    const book = createBlankBook();
    book.chapters = ["dirty"] as never;

    const chapterTargets = runKdpChecks(book).filter((result) => result.target?.type === "chapter");

    expect(chapterTargets).toEqual([]);
  });

  it("does not crash KDP checks on dirty asset collections", () => {
    const book = createBlankBook();
    book.assets = [null] as never;

    expect(() => runKdpChecks(book)).not.toThrow();
  });

  it("does not treat dirty asset ids as present image assets", () => {
    const book = createBlankBook();
    book.assets = [{ id: null, name: "dirty.png", mimeType: "image/png", dataUrl: "data:image/png;base64,dirty" }] as never;
    book.chapters[0].content = [{ id: "image-1", type: "image", assetId: null, alt: "Dirty image" }] as never;

    expect(runKdpChecks(book).map((result) => result.id)).toContain("missing-image-asset");
  });

  it("does not crash KDP checks on dirty front matter entries", () => {
    const book = createBlankBook();
    book.frontMatter = [null, "dirty-front-matter"] as never;

    expect(() => runKdpChecks(book)).not.toThrow();
  });

  it("uses safe metadata for dirty table of contents front matter", () => {
    const book = createBlankBook();
    const toc = book.frontMatter.find((item) => item.kind === "toc");
    if (!toc) throw new Error("Blank book fixture should include TOC front matter");
    book.frontMatter = [
      { ...toc, id: null, title: "Dirty TOC", includeInExport: false },
      { ...toc, id: "toc-valid", title: null, includeInExport: false }
    ] as never;

    expect(runKdpChecks(book).find((result) => result.id === "toc-excluded")).toMatchObject({
      locationLabel: "Front matter",
      target: { type: "front-matter", frontMatterId: "toc-valid" }
    });
  });

  it("does not crash KDP checks on dirty scalar text fields", () => {
    const book = createBlankBook();
    book.title = null as never;
    book.author = null as never;
    book.description = null as never;
    book.chapters[0].title = null as never;
    book.chapters[0].content = [
      "dirty-block" as never,
      { id: "image-1", type: "image", assetId: "asset-1", alt: 123 as never, caption: null as never }
    ];

    expect(() => runKdpChecks(book)).not.toThrow();
  });

  it("does not surface dirty object content blocks as actionable KDP targets", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "dirty-missing-type" },
      { id: null, type: "image", assetId: "missing-asset", alt: "" }
    ] as never;

    expect(() => runKdpChecks(book)).not.toThrow();
    expect(runKdpChecks(book).some((result) => result.id === "missing-image-asset")).toBe(false);
    expect(
      runKdpChecks(book)
        .filter((result) => result.target?.type === "chapter")
        .map((result) => (result.target?.type === "chapter" ? result.target.blockId : undefined))
    ).not.toContain(null);
  });

  it("drops dirty primitive list HTML items before checking links", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "list-1",
        type: "unordered-list",
        items: ["First", "Second"],
        htmlItems: [null, 'Second <a href="">empty link</a>'] as never
      }
    ];

    const results = runKdpChecks(book);

    expect(results.map((result) => result.id)).toContain("unsafe-link");
  });

  it("checks RTL paperback support limits and leaves margins to the export", () => {
    const book = createBlankBook();
    book.settings.pdf.marginInches = 0.25;
    book.settings.pdf.readingDirection = "rtl";

    const ids = runKdpChecks(book).map((result) => result.id);

    expect(ids).not.toContain("print-margin-too-small");
    expect(ids).toContain("rtl-paperback-language-limits");
  });

  it("does not crash KDP checks on dirty print settings", () => {
    const book = createBlankBook();
    book.settings = null as never;

    expect(() => runKdpChecks(book)).not.toThrow();
  });

  it("reports missing description and excluded table of contents front matter", () => {
    const book = createBlankBook();
    book.description = "   ";
    const toc = book.frontMatter.find((item) => item.kind === "toc");
    if (!toc) throw new Error("Blank book fixture should include TOC front matter");
    toc.includeInExport = false;

    const results = runKdpChecks(book);

    expect(results.find((result) => result.id === "missing-description")).toMatchObject({
      severity: "warning",
      group: "book-basics",
      target: { type: "book-settings" },
      locationLabel: "Book settings"
    });
    expect(results.find((result) => result.id === "toc-excluded")).toMatchObject({
      severity: "warning",
      group: "structure",
      target: { type: "front-matter", frontMatterId: toc.id },
      locationLabel: "Table of Contents"
    });
  });

  it("flags likely imported page artifacts in chapter text", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "page-artifact", type: "paragraph", text: "Page 12", html: "Page 12" },
      { id: "body", type: "paragraph", text: "Real story text", html: "Real story text" }
    ];

    const result = runKdpChecks(book).find((item) => item.id === "page-artifact");

    expect(result).toMatchObject({
      severity: "warning",
      group: "manuscript-formatting",
      target: { type: "chapter", chapterId: book.chapters[0].id, blockId: "page-artifact" },
      locationLabel: book.chapters[0].title
    });
  });

  it("uses text content rather than raw HTML tags for rich table cells", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "table-page-artifact",
        type: "table",
        rows: [['<strong>Page 12</strong>']]
      }
    ];

    const result = runKdpChecks(book).find((item) => item.id === "page-artifact");

    expect(result).toMatchObject({
      severity: "warning",
      group: "manuscript-formatting",
      target: { type: "chapter", chapterId: book.chapters[0].id, blockId: "table-page-artifact" }
    });
  });

  it("flags unsafe or empty stored links in rich block HTML", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "bad-link", type: "paragraph", text: "Bad link", html: '<a href="java\nscript:alert(1)">Bad link</a>' },
      { id: "empty-link", type: "paragraph", text: "Empty link", html: '<a href="">Empty link</a>' }
    ];

    const result = runKdpChecks(book).find((item) => item.id === "unsafe-link");

    expect(result).toMatchObject({
      severity: "error",
      group: "links-and-imports",
      target: { type: "chapter", chapterId: book.chapters[0].id, blockId: "bad-link" },
      locationLabel: book.chapters[0].title
    });
  });

  it("treats text-message content as chapter text for empty chapter checks", () => {
    const book = createBlankBook();
    book.title = "Book";
    book.author = "Author";
    book.description = "Description";
    book.chapters[0].title = "Messages";
    book.chapters[0].content = [
      {
        id: "tm1",
        type: "text-message",
        entries: [{ id: "msg-1", sender: "A", direction: "incoming", text: "Are you there?" }]
      }
    ];

    const results = runKdpChecks(book);

    expect(results.some((result) => result.id === "empty-chapter")).toBe(false);
  });

  it("does not crash KDP checks on dirty text-message entries", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "messages", type: "text-message", entries: [null, {}, "dirty", false, { id: "ok", sender: "A", direction: "incoming", text: "Real text" }] as never }
    ];

    expect(() => runKdpChecks(book)).not.toThrow();
    expect(runKdpChecks(book).some((result) => result.id === "hard-returns")).toBe(false);
  });

  it("treats footnote bodies as chapter text for empty chapter checks", () => {
    const book = createBlankBook();
    book.title = "Book";
    book.author = "Author";
    book.description = "Description";
    book.chapters[0].title = "Notes";
    book.chapters[0].content = [
      {
        id: "p1",
        type: "paragraph",
        text: "",
        html: '<sup data-type="footnote-ref" data-note-id="note-1"></sup>',
        notes: [{ id: "note-1", kind: "footnote", text: "A real manuscript note." }]
      }
    ];

    const results = runKdpChecks(book);

    expect(results.some((result) => result.id === "empty-chapter")).toBe(false);
  });

  it("does not crash KDP checks on dirty manuscript notes", () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "p1", type: "paragraph", text: "", notes: {} as never }];

    expect(() => runKdpChecks(book)).not.toThrow();
  });

  it("does not crash KDP checks on dirty list items", () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "list-1", type: "unordered-list", items: null as never }];

    expect(() => runKdpChecks(book)).not.toThrow();
  });

  it("flags missing image assets and complex tables", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "image-block", type: "image", assetId: "missing-asset", alt: "" },
      {
        id: "table-block",
        type: "table",
        rows: [
          ["A", "B", "C", "D", "E"],
          ["Long cell text that may be difficult to read on Kindle screens", "B", "C", "D", "E"]
        ]
      }
    ];

    const ids = runKdpChecks(book).map((result) => result.id);

    expect(ids).toContain("missing-image-asset");
    expect(ids).toContain("image-missing-alt");
    expect(ids).toContain("complex-table");
  });

  it("does not crash KDP checks on dirty table rows", () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "dirty-table", type: "table", rows: null as never }];

    expect(() => runKdpChecks(book)).not.toThrow();
  });

  it("does not flag assetized image blocks when the asset is present", () => {
    const book = createBlankBook();
    book.assets = [
      { id: "asset-cover", name: "cover.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=" }
    ];
    book.chapters[0].content = [
      { id: "image-block", type: "image", assetId: "asset-cover", alt: "Cover art" }
    ];

    const ids = runKdpChecks(book).map((result) => result.id);

    expect(ids).not.toContain("missing-image-asset");
  });

  it("surfaces import-only review issues without duplicating realtime KDP checks", () => {
    const book = createBlankBook();
    book.title = "Book";
    book.author = "Author";
    book.description = "Description";
    book.chapters[0].title = "Imported Chapter";
    book.chapters[0].content = [
      { id: "short-block", type: "paragraph", text: "Brief note", html: "Brief note" },
      { id: "page-artifact", type: "paragraph", text: "Page 12", html: "Page 12" },
      { id: "missing-image", type: "image", assetId: "missing-asset", alt: "Missing asset" }
    ];
    book.importBatches = [
      {
        id: "batch-1",
        sourceName: "import.docx",
        sourceType: "docx",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: [book.chapters[0].id],
        assetIds: [],
        diagnostics: {
          summary: { chapterCount: 1, imageCount: 1, tableCount: 0, wordCount: 2 },
          issues: [
            {
              id: "converter-1",
              severity: "warning",
              type: "converter-message",
              title: "DOCX conversion note",
              message: "Unrecognized paragraph style"
            },
            {
              id: "short-1",
              severity: "info",
              type: "short-chapter",
              title: "Short imported chapter",
              message: "This imported chapter is very short.",
              chapterId: book.chapters[0].id,
              blockId: "short-block"
            },
            {
              id: "page-1",
              severity: "warning",
              type: "page-artifact",
              title: "Possible page artifact",
              message: "Page 12 looks like page furniture.",
              chapterId: book.chapters[0].id,
              blockId: "page-artifact"
            },
            {
              id: "image-1",
              severity: "warning",
              type: "missing-image-asset",
              title: "Missing imported image",
              message: "Image asset was not imported.",
              chapterId: book.chapters[0].id,
              blockId: "missing-image"
            }
          ]
        }
      }
    ];

    const results = runKdpChecks(book);
    const ids = results.map((result) => result.id);

    expect(results.find((result) => result.id === "import-batch-1-converter-1")).toMatchObject({
      severity: "warning",
      group: "links-and-imports",
      title: "DOCX conversion note",
      locationLabel: "import.docx"
    });
    expect(results.find((result) => result.id === "import-batch-1-short-1")).toMatchObject({
      severity: "info",
      group: "links-and-imports",
      title: "Short imported chapter",
      target: { type: "chapter", chapterId: book.chapters[0].id, blockId: "short-block" },
      locationLabel: "Imported Chapter"
    });
    expect(ids.filter((id) => id === "page-artifact")).toHaveLength(1);
    expect(ids).not.toContain("import-batch-1-page-1");
    expect(ids.filter((id) => id === "missing-image-asset")).toHaveLength(1);
    expect(ids).not.toContain("import-batch-1-image-1");
  });
});
