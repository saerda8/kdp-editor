import { describe, expect, it } from "vitest";
import { blockToHtml, chapterBlocksToHtml } from "../../src/render/contentHtml";
import type { ContentBlock } from "../../src/domain/types";

describe("contentHtml", () => {
  it("renders chapter notes after footnote references", () => {
    const blocks: ContentBlock[] = [
      {
        id: "p1",
        type: "paragraph",
        text: "Sentence",
        html: 'Sentence<sup data-type="footnote-ref" data-note-id="note-1"></sup>',
        notes: [{ id: "note-1", kind: "footnote", text: "Footnote body." }]
      }
    ];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain('id="ref-note-1"');
    expect(html).toContain('href="#note-note-1"');
    expect(html).toContain('<section class="chapter-notes">');
    expect(html).toContain("Footnote body.");
  });

  it("drops dirty primitive manuscript notes from read-through HTML", () => {
    const html = chapterBlocksToHtml(
      { assets: [] },
      [
        {
          id: "p1",
          type: "paragraph",
          text: "Sentence",
          notes: [null, "dirty"] as never
        }
      ]
    );

    expect(html).not.toContain("chapter-notes");
  });

  it("drops dirty primitive list HTML items before collecting read-through notes", () => {
    const html = chapterBlocksToHtml(
      { assets: [] },
      [
        {
          id: "list-1",
          type: "unordered-list",
          items: ["First", "Second"],
          htmlItems: [null, 'Second<sup data-type="footnote-ref" data-note-id="note-1" data-note-text="List note."></sup>'] as never
        }
      ]
    );

    expect(html).toContain("Second");
    expect(html).toContain("List note.");
  });

  it("ignores dirty non-array list HTML items when rendering read-through lists", () => {
    const html = blockToHtml(
      {
        id: "list-1",
        type: "unordered-list",
        items: ["Visible item"],
        htmlItems: "<strong>Dirty item</strong>" as never
      },
      []
    );

    expect(html).toContain("Visible item");
    expect(html).not.toContain("Dirty item");
  });

  it("ignores dirty non-string stored HTML when rendering read-through text", () => {
    const html = chapterBlocksToHtml(
      { assets: [] },
      [
        { id: "p1", type: "paragraph", text: "Visible text", html: 123 as never },
        { id: "verse1", type: "verse", text: "Visible verse", html: 123 as never }
      ]
    );

    expect(html).toContain("Visible text");
    expect(html).toContain("Visible verse");
  });

  it("renders text-message direction classes, senders, and multiline text", () => {
    const blocks: ContentBlock[] = [
      {
        id: "tm1",
        type: "text-message",
        entries: [
          { id: "msg-1", sender: "Detective", direction: "incoming", text: "Where are you?" },
          { id: "msg-2", sender: "Captain", direction: "outgoing", text: "Outside.\nStay hidden." }
        ]
      }
    ];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain('class="text-message-block"');
    expect(html).toContain('class="text-message-row incoming"');
    expect(html).toContain('class="text-message-row outgoing"');
    expect(html).toContain('<span class="text-message-sender">Detective</span>');
    expect(html).toContain('<span class="text-message-sender">Captain</span>');
    expect(html).toContain("Outside.<br />Stay hidden.");
  });

  it("normalizes text-message directions before rendering read-through HTML classes", () => {
    const html = chapterBlocksToHtml(
      { assets: [] },
      [{ id: "tm1", type: "text-message", entries: [{ id: "msg-1", sender: "A", direction: 'incoming" onclick="steal' as never, text: "Hi" }] }]
    );

    expect(html).not.toContain("onclick");
    expect(html).toContain('class="text-message-row incoming"');
  });

  it("does not crash on dirty text-message entries", () => {
    const html = chapterBlocksToHtml(
      { assets: [] },
      [
        {
          id: "tm1",
          type: "text-message",
          entries: [null, "dirty", { id: "msg-1", sender: "A", direction: "incoming", text: "Visible\nline" }]
        } as never
      ]
    );

    expect(html.match(/class="text-message-row/g)).toHaveLength(1);
    expect(html).toContain('<span class="text-message-sender">A</span>');
    expect(html).toContain("Visible<br />line");
  });

  it("does not crash on dirty primitive content block entries", () => {
    const html = chapterBlocksToHtml({ assets: [] }, ["dirty-block", { id: "p1", type: "paragraph", text: "Visible" }] as never);

    expect(html).toContain("<p>Visible</p>");
  });

  it("drops non-finite paragraph line-height before rendering read-through HTML styles", () => {
    const html = chapterBlocksToHtml(
      { assets: [] },
      [{ id: "p1", type: "paragraph", text: "Infinite", lineHeight: "Infinity" } as ContentBlock]
    );

    expect(html).toContain("<p>Infinite</p>");
    expect(html).not.toContain("line-height");
  });

  it("renders multiline blockquotes with visible line breaks", () => {
    const blocks: ContentBlock[] = [
      {
        id: "quote-plain",
        type: "blockquote",
        text: "First line\nSecond line"
      },
      {
        id: "quote-rich",
        type: "blockquote",
        text: "Rich first\nRich second",
        html: "Rich <strong>first</strong><br />Rich <em>second</em>"
      }
    ];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain("<blockquote>First line<br />Second line</blockquote>");
    expect(html).toContain("<blockquote>Rich <strong>first</strong><br />Rich <em>second</em></blockquote>");
  });

  it("normalizes heading levels before rendering read-through HTML tags", () => {
    const html = chapterBlocksToHtml({ assets: [] }, [{ id: "h1", type: "heading", level: '1 onclick="steal' as never, text: "Title" }]);

    expect(html).not.toContain("onclick");
    expect(html).toContain("<h2>Title</h2>");
  });

  it("renders a non-default ordered-list start", () => {
    const blocks = [{ id: "start-three", type: "ordered-list", start: 3, items: ["Third", "Fourth"] } as ContentBlock];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain('<ol start="3">');
    expect(html).toContain("<li>Third</li><li>Fourth</li>");
  });

  it("drops non-positive ordered-list starts before rendering read-through HTML", () => {
    const html = chapterBlocksToHtml({ assets: [] }, [{ id: "bad-start", type: "ordered-list", start: 0, items: ["Zero"] } as ContentBlock]);

    expect(html).toContain("<ol><li>Zero</li></ol>");
    expect(html).not.toContain('start="0"');
  });

  it("drops unsafe image display widths before rendering read-through HTML classes", () => {
    const html = chapterBlocksToHtml(
      { assets: [{ id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=" }] },
      [{ id: "img1", type: "image", assetId: "asset-map", alt: "Map", displayWidth: 'small" onclick="steal' as never }]
    );

    expect(html).not.toContain("onclick");
    expect(html).toContain('class="image-block image-width-medium"');
  });

  it("drops unsafe rich inline image sources before rendering read-through HTML", () => {
    const unsafeHtml = chapterBlocksToHtml(
      { assets: [] },
      [{ id: "p1", type: "paragraph", text: "Unsafe image", html: '<img src="file:///secret.png" alt="Secret">Unsafe image' }]
    );
    const safeHtml = chapterBlocksToHtml(
      { assets: [] },
      [{ id: "p2", type: "paragraph", text: "Safe image", html: '<img src="data:image/png;base64,aGVsbG8=" alt="Safe">Safe image' }]
    );

    expect(unsafeHtml).not.toContain("<img");
    expect(unsafeHtml).toContain("Unsafe image");
    expect(safeHtml).toContain('<img src="data:image/png;base64,aGVsbG8=" alt="Safe" />');
  });

  it("drops unsafe paragraph styles before rendering read-through HTML attributes", () => {
    const html = chapterBlocksToHtml(
      { assets: [] },
      [
        {
          id: "p1",
          type: "paragraph",
          text: "Styled",
          textAlign: 'center" onclick="steal' as never,
          lineHeight: "1.5; color: red",
          firstLineIndent: Infinity
        }
      ]
    );

    expect(html).not.toContain("onclick");
    expect(html).not.toContain("color: red");
    expect(html).not.toContain("Infinity");
    expect(html).toContain("<p>Styled</p>");
  });

  it("preserves rich inline HTML inside verse and written-note blocks", () => {
    const blocks: ContentBlock[] = [
      {
        id: "v-rich",
        type: "verse",
        text: "Red line\nLinked line",
        html: '<strong>Red line</strong><br /><a href="https://example.com/poem">Linked line</a>'
      },
      {
        id: "wn-rich",
        type: "written-note",
        title: "Styled Title",
        titleHtml: '<strong>Styled</strong> <span style="color: rgb(193, 18, 31)"><em>Title</em></span>',
        titleTextAlign: "center",
        titleLineHeight: "1.5",
        text: "Italic note",
        html: '<em>Italic note</em>'
      }
    ];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain('<strong>Red line</strong>');
    expect(html).toContain('<a href="https://example.com/poem">Linked line</a>');
    expect(html).toContain(
      '<p class="written-note-title" style="text-align: center; line-height: 1.5"><strong>Styled</strong> <span style="color: rgb(193, 18, 31)"><em>Title</em></span></p>'
    );
    expect(html).toContain('<em>Italic note</em>');
  });

  it("renders structured verse paragraphs without nesting paragraph tags", () => {
    const blocks: ContentBlock[] = [
      {
        id: "v-structured",
        type: "verse",
        text: "First line\nSecond line",
        html: '<p style="text-align: center; line-height: 1.8"><em>First line</em></p><p>Second line</p>'
      }
    ];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain(
      '<div class="verse-block"><p style="text-align: center; line-height: 1.8"><em>First line</em></p><p>Second line</p></div>'
    );
    expect(html).not.toContain("<p><p");
  });

  it("neutralizes unsafe rich inline links before rendering read-through HTML", () => {
    const blocks: ContentBlock[] = [
      {
        id: "unsafe-rich",
        type: "paragraph",
        text: "Bad link",
        html: 'Bad <a href="java\nscript:alert(1)" onclick="steal()">link</a> and <a href="https://safe.example/path">safe</a>'
      }
    ];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain('<a href="#">link</a>');
    expect(html).toContain('<a href="https://safe.example/path">safe</a>');
    expect(html).not.toContain("javascript");
    expect(html).not.toContain("onclick");
  });

  it("renders rich inline HTML inside table cells without escaping safe marks", () => {
    const blocks: ContentBlock[] = [
      {
        id: "table-rich",
        type: "table",
        rows: [['A <strong>bold</strong> <a href="https://example.com/cell">link</a>']]
      }
    ];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain('<td>A <strong>bold</strong> <a href="https://example.com/cell">link</a></td>');
    expect(html).not.toContain("&lt;strong&gt;");
  });

  it("renders footnote references and notes from lists and table cells", () => {
    const blocks: ContentBlock[] = [
      {
        id: "list-notes",
        type: "unordered-list",
        items: ["List item"],
        htmlItems: ['List item<sup data-type="footnote-ref" data-note-id="note-list" data-note-text="List note body."></sup>']
      },
      {
        id: "table-notes",
        type: "table",
        rows: [['Table item<sup data-type="footnote-ref" data-note-id="note-table" data-note-text="Table note body."></sup>']]
      }
    ];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain('id="ref-note-list"');
    expect(html).toContain('href="#note-note-list"');
    expect(html).toContain('id="ref-note-table"');
    expect(html).toContain('href="#note-note-table"');
    expect(html).toContain("List note body.");
    expect(html).toContain("Table note body.");
  });

  it("does not crash on dirty list, table, image, and note fields", () => {
    expect(() =>
      chapterBlocksToHtml(
        { assets: [{ id: "asset-1", dataUrl: 123 }] as never },
        [
          { id: "list-dirty", type: "unordered-list", items: null, htmlItems: null },
          { id: "table-dirty", type: "table", rows: null },
          { id: "image-dirty", type: "image", assetId: "asset-1", alt: 123, caption: null },
          { id: "paragraph-dirty", type: "paragraph", text: null, html: null, notes: [null] }
        ] as never
      )
    ).not.toThrow();
  });

  it("renders note references that carry endnote kind metadata", () => {
    const blocks: ContentBlock[] = [
      {
        id: "p1",
        type: "paragraph",
        text: "Sentence",
        html: 'Sentence<sup data-type="footnote-ref" data-note-id="endnote-1" data-note-kind="endnote"></sup>',
        notes: [{ id: "endnote-1", kind: "endnote", text: "Endnote body." }]
      }
    ];

    const html = chapterBlocksToHtml({ assets: [] }, blocks);

    expect(html).toContain('id="ref-endnote-1"');
    expect(html).toContain('href="#note-endnote-1"');
    expect(html).toContain("Endnote body.");
  });
});
