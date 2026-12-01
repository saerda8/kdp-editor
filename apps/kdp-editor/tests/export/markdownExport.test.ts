import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { exportMarkdown } from "../../src/export/markdownExport";
import type { ContentBlock } from "../../src/domain/types";

describe("exportMarkdown", () => {
  it("exports title and chapter content", () => {
    const book = createBlankBook();
    book.title = "Demo Book";
    book.chapters[0].content = [{ id: "p1", type: "paragraph", text: "Hello world" }];

    const markdown = exportMarkdown(book);

    expect(markdown).toContain("# Demo Book");
    expect(markdown).toContain("## Chapter 1");
    expect(markdown).toContain("Hello world");
  });

  it("does not include chapter planning metadata in manuscript markdown", () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "p1", type: "paragraph", text: "Manuscript text" }];
    book.chapters[0].planning = {
      synopsis: "Private planning synopsis",
      status: "revision",
      pov: "Hidden POV",
      location: "Hidden location",
      storyDate: "Hidden date",
      notes: "Private board note"
    };

    const markdown = exportMarkdown(book);

    expect(markdown).toContain("Manuscript text");
    expect(markdown).not.toContain("Private planning synopsis");
    expect(markdown).not.toContain("Hidden POV");
    expect(markdown).not.toContain("Private board note");
  });

  it("does not export dirty scalar chapters", () => {
    const book = createBlankBook();
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters = ["dirty"] as never;

    const markdown = exportMarkdown(book);

    expect(markdown).not.toContain("\n## ");
  });

  it("drops dirty primitive manuscript notes from note definitions", () => {
    const book = createBlankBook();
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters[0].content = [{ id: "p1", type: "paragraph", text: "Sentence", notes: [null, "dirty"] } as never];

    const markdown = exportMarkdown(book);

    expect(markdown).toContain("Sentence");
    expect(markdown).not.toContain("[^note-");
  });

  it("drops dirty primitive list HTML items before collecting Markdown notes", () => {
    const book = createBlankBook();
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters[0].content = [
      {
        id: "list-1",
        type: "unordered-list",
        items: ["First", "Second"],
        htmlItems: [null, 'Second<sup data-type="footnote-ref" data-note-id="note-1" data-note-text="List note."></sup>'] as never
      }
    ];

    const markdown = exportMarkdown(book);

    expect(markdown).toContain("Second[^note-1]");
    expect(markdown).toContain("[^note-1]: List note.");
  });

  it("ignores dirty non-array list HTML items when exporting Markdown lists", () => {
    const book = createBlankBook();
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters[0].content = [
      {
        id: "list-1",
        type: "unordered-list",
        items: ["Visible item"],
        htmlItems: "<strong>Dirty item</strong>" as never
      }
    ];

    const markdown = exportMarkdown(book);

    expect(markdown).toContain("- Visible item");
    expect(markdown).not.toContain("Dirty item");
  });

  it("ignores dirty non-string stored HTML when exporting Markdown text", () => {
    const book = createBlankBook();
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters[0].content = [{ id: "p1", type: "paragraph", text: "Visible text", html: 123 as never }];

    expect(exportMarkdown(book)).toContain("Visible text");
  });

  it("exports included front matter before manuscript chapters", () => {
    const book = createBlankBook();
    book.frontMatter[0].title = "Opening Title Page";
    book.frontMatter[0].content = [{ id: "fm-title-body", type: "paragraph", text: "Front title body" }];
    book.frontMatter[1].title = "Hidden Copyright";
    book.frontMatter[1].content = [{ id: "fm-hidden", type: "paragraph", text: "Hidden copyright body" }];
    book.frontMatter[1].includeInExport = false;
    book.frontMatter[2].title = "Reader Contents";
    book.frontMatter[2].content = [{ id: "fm-toc-body", type: "paragraph", text: "Front TOC body" }];
    book.chapters[0].title = "First Chapter";
    book.chapters[0].content = [{ id: "chapter-body", type: "paragraph", text: "Chapter manuscript body" }];

    const markdown = exportMarkdown(book);

    expect(markdown).toContain("## Opening Title Page");
    expect(markdown).toContain("Front title body");
    expect(markdown).toContain("## Reader Contents");
    expect(markdown).toContain("Front TOC body");
    expect(markdown).not.toContain("Hidden Copyright");
    expect(markdown).not.toContain("Hidden copyright body");
    expect(markdown.indexOf("## Opening Title Page")).toBeLessThan(markdown.indexOf("## First Chapter"));
    expect(markdown.indexOf("## Reader Contents")).toBeLessThan(markdown.indexOf("## First Chapter"));
  });

  describe("semantic typesetting blocks", () => {
    function mdFor(content: ContentBlock[]): string {
      const book = createBlankBook();
      book.title = "T";
      book.frontMatter.forEach((item) => {
        item.includeInExport = false;
      });
      book.chapters[0].content = content;
      return exportMarkdown(book);
    }

    it("exports scene-break marker on its own line", () => {
      const md = mdFor([{ id: "sb1", type: "scene-break" } as ContentBlock]);

      expect(md).toContain("* * *");
      // marker appears on its own line (surrounded by blank lines from block join)
      expect(md).toContain("\n* * *\n");
    });

    it("normalizes heading levels before Markdown export", () => {
      const md = mdFor([{ id: "h1", type: "heading", level: '1 -->\n# injected' as never, text: "Title" } as ContentBlock]);

      expect(md).toContain("<!-- kdp-heading-level: 2 -->");
      expect(md).toContain("#### Title");
      expect(md).not.toContain("# injected");
    });

    it("exports scene-break with custom marker", () => {
      const md = mdFor([{ id: "sb2", type: "scene-break", marker: "###" } as ContentBlock]);

      expect(md).toContain("###");
      expect(md).toContain("\n###\n");
    });

    it("exports ornamental-break ornament on its own line", () => {
      const md = mdFor([{ id: "ob1", type: "ornamental-break", ornament: "❧" } as ContentBlock]);

      expect(md).toContain("❧");
      expect(md).toContain("\n❧\n");
    });

    it("exports verse text preserving lines", () => {
      const md = mdFor([
        { id: "v1", type: "verse", text: "Roses are red\nViolets are blue" } as ContentBlock,
      ]);

      expect(md).toContain("<!-- kdp-block: verse -->");
      expect(md).toContain("<!-- /kdp-block -->");
      expect(md).toContain("Roses are red");
      expect(md).toContain("Violets are blue");
      expect(md).toContain("Roses are red\nViolets are blue");
    });

    it("exports written-note as blockquote with optional title", () => {
      const md = mdFor([
        {
          id: "wn1",
          type: "written-note",
          title: "Reminder",
          text: "Check references.\nReview index.",
        } as ContentBlock,
      ]);

      expect(md).toContain("> Reminder");
      expect(md).toContain(">\n> Check references.");
      expect(md).toContain("> Check references.");
      expect(md).toContain("> Review index.");
      expect(md).toContain("<!-- kdp-block: written-note -->");
      expect(md).toContain("<!-- /kdp-block -->");
    });

    it("exports written-note without title", () => {
      const md = mdFor([
        { id: "wn2", type: "written-note", text: "Just a note." } as ContentBlock,
      ]);

      expect(md).toContain("> Just a note.");
      // should not have an empty title line
      expect(md).not.toMatch(/\n>\s*\n>/);
    });

    it("preserves rich inline HTML in verse and written-note blocks", () => {
      const md = mdFor([
        {
          id: "v-rich",
          type: "verse",
          text: "Red line\nLinked line",
          html: '<strong>Red line</strong><br /><a href="https://example.com/poem">Linked line</a>'
        } as ContentBlock,
        {
          id: "wn-rich",
          type: "written-note",
          title: "Styled Title",
          titleHtml: "<strong>Styled</strong> <em>Title</em>",
          text: "Italic note",
          html: '<em>Italic note</em>'
        } as ContentBlock
      ]);

      expect(md).toContain("**Red line**");
      expect(md).toContain("[Linked line](https://example.com/poem)");
      expect(md).toContain("> **Styled** *Title*");
      expect(md).toContain("> *Italic note*");
    });

    it("omits unsafe rich inline links from Markdown output", () => {
      const md = mdFor([
        {
          id: "unsafe-rich",
          type: "paragraph",
          text: "Bad link",
          html: 'Bad <a href="java\nscript:alert(1)">link</a> and <a href="https://safe.example/path">safe</a>'
        } as ContentBlock
      ]);

      expect(md).toContain("Bad link and [safe](https://safe.example/path)");
      expect(md).not.toContain("javascript");
      expect(md).not.toContain("alert(1)");
    });

    it("escapes Markdown link syntax in rich inline links", () => {
      const md = mdFor([
        {
          id: "link-syntax",
          type: "paragraph",
          text: "Tricky link",
          html: 'See <a href="https://example.com/a)b">A ] label</a>'
        } as ContentBlock
      ]);

      expect(md).toContain("[A \\] label](https://example.com/a%29b)");
      expect(md).not.toContain("[A ] label](https://example.com/a)b)");
    });

    it("exports text-message blocks as readable blockquotes", () => {
      const md = mdFor([
        {
          id: "tm1",
          type: "text-message",
          entries: [
            { id: "msg-1", sender: "A", direction: "incoming", text: "Where are you?" },
            { id: "msg-2", sender: "B", direction: "outgoing", text: "Outside." }
          ]
        } as ContentBlock
      ]);

      expect(md).toContain("> [A]");
      expect(md).toContain("> [A] <!-- direction: incoming -->");
      expect(md).toContain("> Where are you?");
      expect(md).toContain("> [B]");
      expect(md).toContain("> [B] <!-- direction: outgoing -->");
      expect(md).toContain("> Outside.");
      expect(md).toContain("<!-- kdp-block: text-message -->");
      expect(md).toContain("<!-- /kdp-block -->");
    });

    it("normalizes text-message directions before Markdown export", () => {
      const md = mdFor([
        {
          id: "tm1",
          type: "text-message",
          entries: [{ id: "msg-1", sender: "A", direction: 'outgoing -->\n# injected' as never, text: "Hi" }]
        } as ContentBlock
      ]);

      expect(md).toContain("<!-- direction: incoming -->");
      expect(md).not.toContain("# injected");
    });

    it("does not crash on dirty text-message entries", () => {
      const md = mdFor([
        {
          id: "tm1",
          type: "text-message",
          entries: [null, "dirty", { id: "msg-1", sender: "A", direction: "incoming", text: "Visible\nline" }]
        } as never
      ]);

      expect(md).not.toContain("[Unknown]");
      expect(md).toContain("> [A] <!-- direction: incoming -->");
      expect(md).toContain("> Visible\n> line");
    });

    it("exports footnote references and definitions", () => {
      const md = mdFor([
        {
          id: "p1",
          type: "paragraph",
          text: "Sentence.",
          html: 'Sentence.<sup data-type="footnote-ref" data-note-id="note-a"></sup>',
          notes: [{ id: "note-a", kind: "footnote", text: "Footnote body." }]
        } as ContentBlock
      ]);

      expect(md).toContain("Sentence.[^note-1]");
      expect(md).toContain("[^note-1]: Footnote body.");
    });

    it("exports note references that carry endnote kind metadata", () => {
      const md = mdFor([
        {
          id: "p1",
          type: "paragraph",
          text: "Sentence.",
          html: 'Sentence.<sup data-type="footnote-ref" data-note-id="endnote-a" data-note-kind="endnote"></sup>',
          notes: [{ id: "endnote-a", kind: "endnote", text: "Endnote body." }]
        } as ContentBlock
      ]);

      expect(md).toContain("Sentence.[^note-1]");
      expect(md).toContain("[^note-1]: Endnote body.");
    });

    it("exports multiline blockquotes with a quote marker on every line", () => {
      const md = mdFor([
        {
          id: "q1",
          type: "blockquote",
          text: "First line\nSecond line",
          html: "First <strong>line</strong><br />Second <em>line</em>"
        } as ContentBlock
      ]);

      expect(md).toContain("> First **line**\n> Second *line*");
    });

    it("exports legacy blockquote paragraph HTML with preserved line breaks", () => {
      const md = mdFor([
        {
          id: "q1",
          type: "blockquote",
          text: "First line Second line",
          html: "<p>First <strong>line</strong></p><p>Second <em>line</em></p>"
        } as ContentBlock
      ]);

      expect(md).toContain("> First **line**\n> Second *line*");
    });

    it("exports assetized images as usable single-file markdown data URLs", () => {
      const book = createBlankBook();
      book.title = "T";
      book.assets = [
        { id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=" }
      ];
      book.chapters[0].content = [{ id: "img1", type: "image", assetId: "asset-map", alt: "Map" } as ContentBlock];

      const md = exportMarkdown(book);

      expect(md).toContain("![Map](data:image/png;base64,aGVsbG8=)");
      expect(md).not.toContain("assets/");
      expect(md).not.toContain("image:asset-map");
    });

    it("exports image captions and display width hints", () => {
      const book = createBlankBook();
      book.title = "T";
      book.assets = [
        { id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=" }
      ];
      book.chapters[0].content = [
        {
          id: "img1",
          type: "image",
          assetId: "asset-map",
          alt: "Map",
          caption: "Route map",
          displayWidth: "small"
        } as ContentBlock
      ];

      const md = exportMarkdown(book);

      expect(md).toContain("![Map](data:image/png;base64,aGVsbG8=)");
      expect(md).toContain("_Route map_");
      expect(md).toContain("<!-- image-width: small -->");
    });

    it("drops unsafe image display width hints from Markdown export", () => {
      const book = createBlankBook();
      book.title = "T";
      book.assets = [{ id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=" }];
      book.chapters[0].content = [
        { id: "img1", type: "image", assetId: "asset-map", alt: "Map", displayWidth: 'small -->\n# injected' as never } as ContentBlock
      ];

      const md = exportMarkdown(book);

      expect(md).toContain("![Map](data:image/png;base64,aGVsbG8=)");
      expect(md).not.toContain("image-width:");
      expect(md).not.toContain("# injected");
    });

    it("exports header-row tables with a markdown header separator", () => {
      const md = mdFor([
        {
          id: "t1",
          type: "table",
          headerRow: true,
          rows: [
            ["Name", "Role"],
            ["Ada", "Author"]
          ]
        } as ContentBlock
      ]);

      expect(md).toContain("| Name | Role |\n| --- | --- |\n| Ada | Author |");
    });

    it("exports rich table cell HTML as Markdown formatting instead of raw tags", () => {
      const md = mdFor([
        {
          id: "table-rich",
          type: "table",
          rows: [['A <strong>bold</strong> <em>italic</em> <a href="https://example.com/cell">link</a>']]
        } as ContentBlock
      ]);

      expect(md).toContain("| A **bold** *italic* [link](https://example.com/cell) |");
      expect(md).not.toContain("<strong>");
      expect(md).not.toContain("<a href");
    });

    it("exports a non-default ordered-list start", () => {
      const md = mdFor([
        { id: "start-three", type: "ordered-list", start: 3, items: ["Third", "Fourth"] } as ContentBlock
      ]);

      expect(md).toContain("3. Third\n4. Fourth");
      expect(md).not.toContain("1. Third");
    });

    it("drops non-positive ordered-list starts before Markdown export", () => {
      const md = mdFor([{ id: "bad-start", type: "ordered-list", start: 0, items: ["Zero", "One"] } as ContentBlock]);

      expect(md).toContain("1. Zero\n2. One");
      expect(md).not.toContain("0. Zero");
    });

    it("exports footnote references and definitions from lists and table cells", () => {
      const md = mdFor([
        {
          id: "list-notes",
          type: "unordered-list",
          items: ["List item"],
          htmlItems: ['List item<sup data-type="footnote-ref" data-note-id="note-list" data-note-text="List note body."></sup>']
        } as ContentBlock,
        {
          id: "table-notes",
          type: "table",
          rows: [['Table item<sup data-type="footnote-ref" data-note-id="note-table" data-note-text="Table note body."></sup>']]
        } as ContentBlock
      ]);

      expect(md).toContain("- List item[^note-1]");
      expect(md).toContain("| Table item[^note-2] |");
      expect(md).toContain("[^note-1]: List note body.");
      expect(md).toContain("[^note-2]: Table note body.");
    });

    it("does not crash on dirty list, table, image, note, and chapter fields", () => {
      const book = createBlankBook();
      book.title = null as never;
      book.assets = [{ id: "asset-1", dataUrl: 123 }] as never;
      book.chapters[0].title = null as never;
      book.chapters[0].content = [
        "dirty-block",
        { id: "list-dirty", type: "unordered-list", items: null, htmlItems: null },
        { id: "table-dirty", type: "table", rows: null },
        { id: "image-dirty", type: "image", assetId: "asset-1", alt: 123, caption: null },
        { id: "paragraph-dirty", type: "paragraph", text: null, html: null, notes: [null] }
      ] as never;

      const md = exportMarkdown(book);
      expect(md).toContain("[Missing image: asset-1]");
      expect(md).not.toContain("![]()");
    });
  });
});
