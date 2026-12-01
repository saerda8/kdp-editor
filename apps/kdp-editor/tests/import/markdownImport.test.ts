import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import type { ContentBlock } from "../../src/domain/types";
import { exportMarkdown } from "../../src/export/markdownExport";
import { importMarkdown } from "../../src/import/markdownImport";

describe("importMarkdown", () => {
  it("splits h1 headings into chapters", () => {
    const result = importMarkdown("# Chapter One\n\nHello\n\n# Chapter Two\n\nWorld", "draft.md");

    expect(result.chapters.map((chapter) => chapter.title)).toEqual(["Chapter One", "Chapter Two"]);
    expect(result.batch.sourceType).toBe("markdown");
    expect(result.batch.chapterIds).toEqual(result.chapters.map((chapter) => chapter.id));
  });

  it("imports common manuscript blocks from markdown", () => {
    const result = importMarkdown(
      [
        "# Chapter One",
        "",
        "## Scene",
        "> A quoted line",
        "",
        "- one",
        "- two",
        "",
        "1. first",
        "2. second",
        "",
        "![Map](images/map.png)",
        "",
        "| Name | Value |",
        "| --- | --- |",
        "| A | B |",
        "",
        "<!-- page-break -->"
      ].join("\n"),
      "draft.md"
    );

    expect(result.chapters[0].content).toMatchObject([
      { type: "heading", level: 2, text: "Scene" },
      { type: "blockquote", text: "A quoted line" },
      { type: "unordered-list", items: ["one", "two"] },
      { type: "ordered-list", items: ["first", "second"] },
      { type: "image", assetId: "images/map.png", alt: "Map" },
      { type: "table", rows: [["Name", "Value"], ["A", "B"]] },
      { type: "page-break" }
    ]);
  });

  it("imports a non-default ordered-list start", () => {
    const result = importMarkdown("# Chapter One\n\n3. Third\n4. Fourth", "draft.md");

    expect(result.chapters[0].content).toMatchObject([
      { type: "ordered-list", start: 3, items: ["Third", "Fourth"] }
    ]);
  });

  it("imports common manuscript break markers as smart break blocks", () => {
    const result = importMarkdown(
      [
        "# Chapter One",
        "",
        "* * *",
        "",
        "# # #",
        "",
        "❧",
        "",
        "Body text"
      ].join("\n"),
      "draft.md"
    );

    expect(result.chapters[0].content).toMatchObject([
      { type: "scene-break", marker: "* * *" },
      { type: "scene-break", marker: "# # #" },
      { type: "ornamental-break", ornament: "❧" },
      { type: "paragraph", text: "Body text" }
    ]);
  });

  it("imports exported image metadata and header-row tables", () => {
    const result = importMarkdown(
      [
        "# Chapter One",
        "",
        "![Map](data:image/png;base64,aGVsbG8=)",
        "_Route map_",
        "<!-- image-width: small -->",
        "",
        "| Name | Role |",
        "| --- | --- |",
        "| Ada | Author |"
      ].join("\n"),
      "draft.md"
    );

    expect(result.assets).toEqual([
      expect.objectContaining({
        name: "Map",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,aGVsbG8="
      })
    ]);
    expect(result.chapters[0].content).toMatchObject([
      {
        type: "image",
        assetId: result.assets[0].id,
        alt: "Map",
        caption: "Route map",
        displayWidth: "small"
      },
      {
        type: "table",
        headerRow: true,
        rows: [
          ["Name", "Role"],
          ["Ada", "Author"]
        ]
      }
    ]);
    expect(result.batch.assetIds).toEqual([result.assets[0].id]);
    expect(result.batch.diagnostics?.summary.imageCount).toBe(1);
  });

  it("imports KDP smart block markers for verse written notes and text messages", () => {
    const result = importMarkdown(
      [
        "# Chapter One",
        "",
        "<!-- kdp-block: verse -->",
        "Roses are red",
        "Violets are blue",
        "<!-- /kdp-block -->",
        "",
        "<!-- kdp-block: written-note -->",
        "> Reminder",
        ">",
        "> Check references.",
        "> Review index.",
        "<!-- /kdp-block -->",
        "",
        "<!-- kdp-block: text-message -->",
        "> [A] <!-- direction: incoming -->",
        "> Where are you?",
        ">",
        "> [B] <!-- direction: outgoing -->",
        "> Outside.",
        "<!-- /kdp-block -->"
      ].join("\n"),
      "draft.md"
    );

    expect(result.chapters[0].content).toMatchObject([
      { type: "verse", text: "Roses are red\nViolets are blue" },
      { type: "written-note", title: "Reminder", text: "Check references.\nReview index." },
      {
        type: "text-message",
        entries: [
          { sender: "A", direction: "incoming", text: "Where are you?" },
          { sender: "B", direction: "outgoing", text: "Outside." }
        ]
      }
    ]);
  });

  it("imports markdown footnote references and definitions", () => {
    const result = importMarkdown(
      [
        "# Chapter One",
        "",
        "Sentence with note.[^note-1]",
        "",
        "[^note-1]: Footnote body."
      ].join("\n"),
      "draft.md"
    );

    expect(result.chapters[0].content).toMatchObject([
      {
        type: "paragraph",
        text: "Sentence with note.",
        notes: [{ id: "note-1", kind: "footnote", text: "Footnote body." }]
      }
    ]);
    const block = result.chapters[0].content[0];
    if (block.type !== "paragraph") throw new Error("Expected paragraph");
    expect(block.html).toContain('data-type="footnote-ref"');
    expect(block.html).toContain('data-note-id="note-1"');
    expect(block.html).toContain('data-note-text="Footnote body."');
  });

  it("round-trips smart markdown exports back into editable smart blocks", () => {
    const book = createBlankBook();
    book.title = "Round Trip";
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters[0].content = [
      { id: "v1", type: "verse", text: "Roses are red\nViolets are blue" },
      { id: "wn1", type: "written-note", title: "Reminder", text: "Check references." },
      {
        id: "tm1",
        type: "text-message",
        entries: [
          { id: "msg-1", sender: "A", direction: "outgoing", text: "Leaving now." },
          { id: "msg-2", sender: "B", direction: "incoming", text: "Stay hidden." }
        ]
      },
      {
        id: "p1",
        type: "paragraph",
        text: "Sentence.",
        html: 'Sentence.<sup data-type="footnote-ref" data-note-id="note-a"></sup>',
        notes: [{ id: "note-a", kind: "footnote", text: "Footnote body." }]
      }
    ] as ContentBlock[];

    const result = importMarkdown(exportMarkdown(book), "roundtrip.md");
    const restoredBlocks = result.chapters[0].content.filter((block) => block.type !== "heading");

    expect(restoredBlocks).toMatchObject([
      { type: "verse", text: "Roses are red\nViolets are blue" },
      { type: "written-note", title: "Reminder", text: "Check references." },
      {
        type: "text-message",
        entries: [
          { sender: "A", direction: "outgoing", text: "Leaving now." },
          { sender: "B", direction: "incoming", text: "Stay hidden." }
        ]
      },
      { type: "paragraph", text: "Sentence.", notes: [{ id: "note-1", kind: "footnote", text: "Footnote body." }] }
    ]);
  });

  it("round-trips exported book and chapter headings without adding title headings to content", () => {
    const book = createBlankBook();
    book.title = "Exported Book";
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters[0].title = "Chapter One";
    book.chapters[0].content = [
      { id: "h1", type: "heading", level: 1, text: "Part Heading" },
      { id: "h2", type: "heading", level: 2, text: "Scene Heading" },
      { id: "h3", type: "heading", level: 3, text: "Subsection" },
      { id: "h4", type: "heading", level: 4, text: "Fine Detail" },
      { id: "p1", type: "paragraph", text: "Body text." }
    ] as ContentBlock[];

    const result = importMarkdown(exportMarkdown(book), "roundtrip.md");

    expect(result.chapters.map((chapter) => chapter.title)).toEqual(["Chapter One"]);
    expect(result.chapters[0].content).toMatchObject([
      { type: "heading", level: 1, text: "Part Heading" },
      { type: "heading", level: 2, text: "Scene Heading" },
      { type: "heading", level: 3, text: "Subsection" },
      { type: "heading", level: 4, text: "Fine Detail" },
      { type: "paragraph", text: "Body text." }
    ]);
  });

  it("round-trips exported rich inline Markdown back into editable HTML", () => {
    const book = createBlankBook();
    book.title = "Rich Round Trip";
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters[0].title = "Rich Chapter";
    book.chapters[0].content = [
      {
        id: "p-rich",
        type: "paragraph",
        text: "A bold italic link.",
        html: 'A <strong>bold</strong> <em>italic</em> <a href="https://example.com">link</a>.'
      },
      {
        id: "list-rich",
        type: "unordered-list",
        items: ["List bold", "List link"],
        htmlItems: ['List <strong>bold</strong>', 'List <a href="https://example.com/list">link</a>']
      },
      {
        id: "table-rich",
        type: "table",
        rows: [["Header"], ['Cell <strong>bold</strong> and <a href="https://example.com/cell">link</a>']],
        headerRow: true
      },
      {
        id: "verse-rich",
        type: "verse",
        text: "Red line\nLinked line",
        html: '<strong>Red line</strong><br /><a href="https://example.com/poem">Linked line</a>'
      },
      {
        id: "note-rich",
        type: "written-note",
        title: "Styled Title",
        titleHtml: "<strong>Styled</strong> <em>Title</em>",
        text: "Italic note",
        html: "<em>Italic note</em>"
      }
    ] as ContentBlock[];

    const result = importMarkdown(exportMarkdown(book), "rich.md");
    const [paragraph, list, table, verse, note] = result.chapters[0].content;

    expect(paragraph).toMatchObject({ type: "paragraph", text: "A bold italic link." });
    if (paragraph.type !== "paragraph") throw new Error("Expected paragraph");
    expect(paragraph.html).toContain("<strong>bold</strong>");
    expect(paragraph.html).toContain("<em>italic</em>");
    expect(paragraph.html).toContain('<a href="https://example.com">link</a>');

    expect(list).toMatchObject({ type: "unordered-list", items: ["List bold", "List link"] });
    if (list.type !== "unordered-list") throw new Error("Expected unordered list");
    expect(list.htmlItems).toEqual(['List <strong>bold</strong>', 'List <a href="https://example.com/list">link</a>']);

    expect(table).toMatchObject({
      type: "table",
      headerRow: true,
      rows: [["Header"], ['Cell <strong>bold</strong> and <a href="https://example.com/cell">link</a>']]
    });

    expect(verse).toMatchObject({ type: "verse", text: "Red line\nLinked line" });
    if (verse.type !== "verse") throw new Error("Expected verse");
    expect(verse.html).toContain("<strong>Red line</strong><br />");
    expect(verse.html).toContain('<a href="https://example.com/poem">Linked line</a>');

    expect(note).toMatchObject({
      type: "written-note",
      title: "Styled Title",
      titleHtml: "<strong>Styled</strong> <em>Title</em>",
      text: "Italic note"
    });
    if (note.type !== "written-note") throw new Error("Expected written note");
    expect(note.html).toBe("<em>Italic note</em>");
  });

  it("round-trips multiple paragraphs inside unordered and ordered list items", () => {
    const book = createBlankBook();
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters[0].content = [
      {
        id: "multi-ul",
        type: "unordered-list",
        items: ["First paragraph Second paragraph", "Soft first\nSoft second"],
        htmlItems: [
          "<p>First <strong>paragraph</strong></p><p><em>Second paragraph</em></p>",
          "<p>Soft <strong>first</strong><br /><em>Soft second</em></p>"
        ]
      },
      {
        id: "multi-ol",
        type: "ordered-list",
        start: 3,
        items: ["Third first Third second"],
        htmlItems: ["<p>Third <strong>first</strong></p><p>Third <em>second</em></p>"]
      }
    ];

    const markdown = exportMarkdown(book);
    expect(markdown).toContain("- First **paragraph**\n\n  *Second paragraph*");
    expect(markdown).toContain("- Soft **first**\n  *Soft second*");
    expect(markdown).toContain("3. Third **first**\n\n   Third *second*");

    const result = importMarkdown(markdown, "multi-list.md");
    expect(result.chapters[0].content).toMatchObject([
      {
        type: "unordered-list",
        items: ["First paragraph\nSecond paragraph", "Soft first\nSoft second"],
        htmlItems: [
          "<p>First <strong>paragraph</strong></p><p><em>Second paragraph</em></p>",
          "Soft <strong>first</strong><br /><em>Soft second</em>"
        ]
      },
      {
        type: "ordered-list",
        start: 3,
        items: ["Third first\nThird second"],
        htmlItems: ["<p>Third <strong>first</strong></p><p>Third <em>second</em></p>"]
      }
    ]);
  });

  it("reports unresolved markdown images and import summary counts", () => {
    const result = importMarkdown(
      [
        "# Short",
        "",
        "Hi",
        "",
        "![Map](images/map.png)",
        "",
        "| A | B | C | D | E |",
        "| --- | --- | --- | --- | --- |",
        "| 1 | 2 | 3 | 4 | 5 |"
      ].join("\n"),
      "draft.md"
    );

    expect(result.batch.diagnostics?.summary).toEqual({
      chapterCount: 1,
      imageCount: 1,
      tableCount: 1,
      wordCount: 12
    });
    expect(result.batch.diagnostics?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ severity: "info", type: "short-chapter", chapterId: result.chapters[0].id }),
        expect.objectContaining({
          severity: "warning",
          type: "missing-image-asset",
          chapterId: result.chapters[0].id,
          blockId: result.chapters[0].content[1].id
        }),
        expect.objectContaining({
          severity: "info",
          type: "complex-table",
          chapterId: result.chapters[0].id,
          blockId: result.chapters[0].content[2].id
        })
      ])
    );
  });
});
