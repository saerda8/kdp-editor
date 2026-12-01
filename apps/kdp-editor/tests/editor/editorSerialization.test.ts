import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import type { ContentBlock } from "../../src/domain/types";
import { editorExtensions } from "../../src/editor/editorExtensions";
import { sanitizeEditorHtml } from "../../src/editor/htmlSanitizer";
import {
  blocksToEditorHtml,
  editorJsonToContentBlocks,
  editorJsonToContentUpdate
} from "../../src/editor/editorSerialization";

describe("editorSerialization", () => {
  it("renders existing rich paragraph HTML into editor content", () => {
    const blocks: ContentBlock[] = [
      {
        id: "block-1",
        type: "paragraph",
        text: "A bold line",
        html: "A <strong>bold</strong> line"
      }
    ];

    expect(blocksToEditorHtml(blocks)).toContain('<p data-block-id="block-1">A <strong>bold</strong> line</p>');
  });

  it("sanitizes stored rich HTML before rendering it back into the editor", () => {
    const blocks: ContentBlock[] = [
      {
        id: "dirty-p",
        type: "paragraph",
        text: "Danger link and image",
        html:
          'Danger <script>alert(1)</script><a href="java\nscript:alert(1)" onclick="steal()">link</a><img src="file:///secret.png" onerror="steal()" alt="bad"><span style="font-size: 18pt; position: fixed; color: #123456" data-block-id="foreign">clean</span>'
      },
      {
        id: "dirty-list",
        type: "unordered-list",
        items: ["Item"],
        htmlItems: ['<span onclick="steal()">Item</span><a href="https://example.com" data-block-id="foreign">safe</a>']
      }
    ];

    const html = blocksToEditorHtml(blocks);

    expect(html).not.toContain("<script");
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("java\nscript");
    expect(html).not.toContain("file://");
    expect(html).not.toContain("position: fixed");
    expect(html).not.toContain('data-block-id="foreign"');
    expect(html).toContain("<a>link</a>");
    expect(html).toContain('<span style="font-size: 18pt; color: #123456">clean</span>');
    expect(html).toContain('<a href="https://example.com">safe</a>');
    expect(html).toContain('data-block-id="dirty-p"');
    expect(html).toContain('data-block-id="dirty-list"');
  });

  it("falls back to written-note title text when stored title HTML contains block content", () => {
    const html = blocksToEditorHtml([
      {
        id: "dirty-title",
        type: "written-note",
        title: "Safe title",
        titleHtml: "<strong>Styled</strong><img src=\"https://example.com/title.png\" /><p>Injected block</p>",
        text: "Body"
      }
    ]);

    expect(html).toContain("<h3>Safe title</h3>");
    expect(html).not.toContain("title.png");
    expect(html).not.toContain("Injected block");
  });

  it("escapes stored block ids before rendering editor HTML attributes", () => {
    const html = blocksToEditorHtml([{ id: 'bad" onclick="steal', type: "paragraph", text: "Safe id" }]);

    expect(html).not.toContain('" onclick="');
    expect(html).toContain('data-block-id="bad&quot; onclick=&quot;steal"');
  });

  it("drops dirty primitive manuscript notes before hydrating footnote refs", () => {
    const html = blocksToEditorHtml([
      {
        id: "p1",
        type: "paragraph",
        text: "Sentence",
        html: 'Sentence<sup data-type="footnote-ref" data-note-id="note-1"></sup>',
        notes: [null, "dirty", { id: "note-1", kind: "footnote", text: "Footnote body." }] as never
      }
    ]);

    expect(html).toContain('data-note-id="note-1"');
    expect(html).toContain('data-note-text="Footnote body."');
  });

  it("drops dirty primitive list items before rendering editor HTML", () => {
    const html = blocksToEditorHtml([
      {
        id: "list-1",
        type: "unordered-list",
        items: [null, "Visible item"] as never,
        htmlItems: [null, "<strong>Visible item</strong>"] as never
      }
    ]);

    expect(html).not.toContain("<p></p>");
    expect(html).toContain("<li><p><strong>Visible item</strong></p></li>");
  });

  it("does not crash on dirty primitive stored block fields while rendering editor HTML", () => {
    expect(() =>
      blocksToEditorHtml([
        { id: "p1", type: "paragraph", text: null, html: null, notes: null } as never,
        { id: "h1", type: "heading", text: null, html: null } as never,
        { id: "q1", type: "blockquote", text: null, html: null } as never,
        { id: "img1", type: "image", assetId: null, alt: null, caption: null } as never,
        { id: "scene1", type: "scene-break", marker: null } as never,
        { id: "ornament1", type: "ornamental-break", ornament: null } as never,
        { id: "verse1", type: "verse", text: null, html: null } as never,
        { id: "note1", type: "written-note", title: null, text: null, html: null } as never,
        { id: null, type: "text-message", entries: [] } as never
      ])
    ).not.toThrow();
  });

  it("normalizes stored text message directions before rendering editor HTML attributes", () => {
    const html = blocksToEditorHtml([
      {
        id: "msg-block",
        type: "text-message",
        entries: [{ id: "msg-1", sender: "A", direction: 'incoming" onclick="steal' as never, text: "Hi" }]
      }
    ]);

    expect(html).not.toContain('" onclick="');
    expect(html).toContain('data-direction="incoming"');
    expect(html).toContain("text-message-editor-row incoming");
  });

  it("normalizes stored heading levels before rendering editor HTML tags", () => {
    const html = blocksToEditorHtml([{ id: "heading-1", type: "heading", level: '1 onclick="steal' as never, text: "Title" }]);

    expect(html).not.toContain("onclick");
    expect(html).toContain('<h2 data-block-id="heading-1">Title</h2>');
  });

  it("drops unsafe stored paragraph styles before rendering editor HTML attributes", () => {
    const html = blocksToEditorHtml([
      {
        id: "paragraph-1",
        type: "paragraph",
        text: "Safe style",
        textAlign: 'center" onclick="steal' as never,
        lineHeight: "1.5; color: red"
      }
    ]);

    expect(html).not.toContain("onclick");
    expect(html).not.toContain("color: red");
    expect(html).toContain('<p data-block-id="paragraph-1">Safe style</p>');
  });

  it("drops unsafe stored image display width before rendering editor HTML attributes", () => {
    const html = blocksToEditorHtml([
      {
        id: "image-1",
        type: "image",
        assetId: "asset-1",
        alt: "Cover",
        displayWidth: 'medium" onclick="steal' as never
      }
    ]);

    expect(html).not.toContain("onclick");
    expect(html).toContain('<img data-block-id="image-1" data-asset-id="asset-1" src="asset-1" alt="Cover" />');
  });

  it("ignores dirty empty image assets while rendering editor HTML", () => {
    expect(
      blocksToEditorHtml(
        [{ id: "image-dirty-asset", type: "image", assetId: "asset-missing", alt: "Missing asset" }],
        [null] as never
      )
    ).toContain('alt="Missing asset"');
  });

  it("ignores dirty mark collections while saving editor JSON", () => {
    const blocks = editorJsonToContentBlocks({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Plain text", marks: null as never }]
        }
      ]
    });

    expect(blocks[0]).toMatchObject({ type: "paragraph", text: "Plain text", html: "Plain text" });
  });

  it("ignores dirty node content collections while saving editor JSON", () => {
    const blocks = editorJsonToContentBlocks({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: "dirty-node" },
          content: "not an array" as never
        }
      ]
    });

    expect(blocks[0]).toMatchObject({ id: "dirty-node", type: "paragraph", text: "", html: "" });
  });

  it("drops non-positive ordered-list starts from dirty stored HTML", () => {
    expect(sanitizeEditorHtml('<ol start="0"><li>Zero</li></ol>')).toBe("<ol><li>Zero</li></ol>");
    expect(sanitizeEditorHtml('<ol start="-2"><li>Negative</li></ol>')).toBe("<ol><li>Negative</li></ol>");
    expect(sanitizeEditorHtml('<ol start="3"><li>Third</li></ol>')).toBe('<ol start="3"><li>Third</li></ol>');

    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "orderedList",
            attrs: { start: 0 },
            content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Zero" }] }] }]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({ type: "ordered-list", items: ["Zero"] });
    expect(blocks[0]).not.toHaveProperty("start");
    expect(blocksToEditorHtml([{ id: "bad-start", type: "ordered-list", start: 0, items: ["Zero"] }])).toContain(
      '<ol data-block-id="bad-start"><li><p>Zero</p></li></ol>'
    );
  });

  it("drops protocol-relative image sources from dirty stored HTML", () => {
    expect(sanitizeEditorHtml('<p><img src="//example.com/cover.png" alt="External cover">Text</p>')).toBe("<p>Text</p>");
    expect(sanitizeEditorHtml('<p><img src="data:image/png;base64,abc" alt="Inline cover">Text</p>')).toContain(
      '<img src="data:image/png;base64,abc" alt="Inline cover">'
    );
  });

  it("drops unsafe inline image sources from editor JSON before storing HTML", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Before " },
              { type: "image", attrs: { src: "//example.com/cover.png", alt: "External cover" } },
              { type: "text", text: " after" }
            ]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({ type: "paragraph", text: "Before  after", html: "Before  after" });
  });

  it("drops non-positive line-height from dirty stored HTML", () => {
    expect(sanitizeEditorHtml('<p style="line-height: 0">Flat</p>')).toBe("<p>Flat</p>");
    expect(sanitizeEditorHtml('<p style="line-height: -1">Negative</p>')).toBe("<p>Negative</p>");
    expect(sanitizeEditorHtml('<p style="line-height: 1.33">Readable</p>')).toBe(
      '<p style="line-height: 1.33">Readable</p>'
    );
  });

  it("drops non-positive text-indent from dirty stored HTML", () => {
    expect(sanitizeEditorHtml('<p style="text-indent: 0em">Flat</p>')).toBe("<p>Flat</p>");
    expect(sanitizeEditorHtml('<p style="text-indent: -2em">Negative</p>')).toBe("<p>Negative</p>");
    expect(sanitizeEditorHtml('<p style="text-indent: 2em">Indented</p>')).toBe(
      '<p style="text-indent: 2em">Indented</p>'
    );
  });

  it("drops unsupported text-align values from dirty stored HTML", () => {
    expect(sanitizeEditorHtml('<p style="text-align: justify">Justified</p>')).toBe("<p>Justified</p>");
    expect(sanitizeEditorHtml('<p style="text-align: center">Centered</p>')).toBe(
      '<p style="text-align: center">Centered</p>'
    );
  });

  it("drops non-positive font-size from dirty stored HTML", () => {
    expect(sanitizeEditorHtml('<p><span style="font-size: 0pt">Tiny</span></p>')).toBe("<p><span>Tiny</span></p>");
    expect(sanitizeEditorHtml('<p><span style="font-size: -4pt">Negative</span></p>')).toBe(
      "<p><span>Negative</span></p>"
    );
    expect(sanitizeEditorHtml('<p><span style="font-size: 18pt">Readable</span></p>')).toBe(
      '<p><span style="font-size: 18pt">Readable</span></p>'
    );
  });

  it("converts editor JSON into manuscript blocks while preserving block ids", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Hello " },
              { type: "text", text: "world", marks: [{ type: "bold" }] },
              { type: "text", text: " link", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }
            ]
          },
          {
            type: "pageBreak"
          },
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [
                  { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] },
                  { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }] }
                ]
              }
            ]
          }
        ]
      },
      [{ id: "existing-block", type: "paragraph", text: "" }]
    );

    expect(blocks[0]).toMatchObject({
      id: "existing-block",
      type: "paragraph",
      text: "Hello world link",
      html: 'Hello <strong>world</strong><a href="https://example.com"> link</a>'
    });
    expect(blocks[1]).toMatchObject({ type: "page-break" });
    expect(blocks[2]).toMatchObject({ type: "table", rows: [["A", "B"]] });
  });

  it("serializes editor images with asset metadata instead of data URL asset ids", () => {
    const blocks = editorJsonToContentBlocks({
      type: "doc",
      content: [
        {
          type: "image",
          attrs: {
            src: "data:image/png;base64,abc",
            assetId: "asset-toolbar",
            alt: "Cover alt",
            caption: "Cover caption",
            displayWidth: "medium"
          }
        }
      ]
    });

    expect(blocks).toEqual([
      {
        id: expect.any(String),
        type: "image",
        assetId: "asset-toolbar",
        alt: "Cover alt",
        caption: "Cover caption",
        displayWidth: "medium"
      }
    ]);
  });

  it("drops unsafe image block sources from editor JSON before storing content", () => {
    const blocks = editorJsonToContentBlocks({
      type: "doc",
      content: [{ type: "image", attrs: { src: "//example.com/cover.png", alt: "External cover" } }]
    });

    expect(blocks).toEqual([{ id: expect.any(String), type: "paragraph", text: "" }]);
  });

  it("does not trust an image asset id when the editor JSON source is unsafe", () => {
    const blocks = editorJsonToContentBlocks({
      type: "doc",
      content: [
        {
          type: "image",
          attrs: { src: "javascript:alert(1)", assetId: "asset-dirty", alt: "Unsafe cover" }
        }
      ]
    });

    expect(blocks).toEqual([{ id: expect.any(String), type: "paragraph", text: "" }]);
  });

  it("drops unsafe stored image block sources before rendering editor HTML", () => {
    expect(
      blocksToEditorHtml([{ id: "unsafe-image", type: "image", assetId: "javascript:alert(1)", alt: "Unsafe" }])
    ).toBe('<p data-block-id="unsafe-image"></p>');

    expect(
      blocksToEditorHtml(
        [{ id: "unsafe-asset-image", type: "image", assetId: "asset-unsafe", alt: "Unsafe asset" }],
        [
          {
            id: "asset-unsafe",
            name: "unsafe.png",
            mimeType: "image/png",
            dataUrl: "javascript:alert(2)"
          }
        ]
      )
    ).toBe('<p data-block-id="unsafe-asset-image"></p>');
  });

  it("drops dirty stored image dimensions before rendering editor HTML", () => {
    const html = blocksToEditorHtml(
      [{ id: "dirty-image-dimensions", type: "image", assetId: "asset-dirty-dimensions", alt: "Cover" }],
      [
        {
          id: "asset-dirty-dimensions",
          name: "cover.png",
          mimeType: "image/png",
          dataUrl: "data:image/png;base64,abc",
          width: '320" onerror="steal' as never,
          height: -20
        }
      ]
    );

    expect(html).toContain('src="data:image/png;base64,abc"');
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("data-asset-width");
    expect(html).not.toContain("data-asset-height");
  });

  it("renders image asset metadata and recovers data-url assets from editor JSON", () => {
    const html = blocksToEditorHtml(
      [{ id: "image-block", type: "image", assetId: "asset-toolbar", alt: "Cover alt" }],
      [
        {
          id: "asset-toolbar",
          name: "cover.png",
          mimeType: "image/png",
          dataUrl: "data:image/png;base64,abc",
          width: 320,
          height: 200
        }
      ]
    );

    expect(html).toContain('data-asset-name="cover.png"');
    expect(html).toContain('data-asset-mime="image/png"');
    expect(html).toContain('data-asset-width="320"');
    expect(html).toContain('data-asset-height="200"');

    const update = editorJsonToContentUpdate({
      type: "doc",
      content: [
        {
          type: "image",
          attrs: {
            blockId: "image-block",
            src: "data:image/png;base64,abc",
            assetId: "asset-toolbar",
            assetName: "cover.png",
            assetMime: "image/png",
            assetWidth: 320,
            assetHeight: 200,
            alt: "Cover alt"
          }
        }
      ]
    });

    expect(update.content).toEqual([
      {
        id: "image-block",
        type: "image",
        assetId: "asset-toolbar",
        alt: "Cover alt"
      }
    ]);
    expect(update.assets).toEqual([
      {
        id: "asset-toolbar",
        name: "cover.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc",
        width: 320,
        height: 200
      }
    ]);
  });

  it("does not recover unsupported SVG data URLs as image assets", () => {
    const update = editorJsonToContentUpdate({
      type: "doc",
      content: [
        {
          type: "image",
          attrs: {
            src: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
            assetId: "asset-svg",
            assetName: "cover.svg",
            assetMime: "image/svg+xml"
          }
        }
      ]
    });

    expect(update.content).toEqual([{ id: expect.any(String), type: "paragraph", text: "" }]);
    expect(update.assets).toEqual([]);
  });

  it("derives recovered image MIME from the validated data URL", () => {
    const update = editorJsonToContentUpdate({
      type: "doc",
      content: [
        {
          type: "image",
          attrs: {
            src: "data:image/png;base64,abc",
            assetId: "asset-mismatched-mime",
            assetName: "cover.png",
            assetMime: "image/svg+xml"
          }
        }
      ]
    });

    expect(update.assets).toEqual([
      {
        id: "asset-mismatched-mime",
        name: "cover.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ]);
  });

  it("preserves table header rows through editor serialization", () => {
    const blocks = editorJsonToContentBlocks({
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Name" }] }] },
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Role" }] }] }
              ]
            },
            {
              type: "tableRow",
              content: [
                { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Dana" }] }] },
                { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Author" }] }] }
              ]
            }
          ]
        }
      ]
    });
    const html = blocksToEditorHtml(blocks);

    expect(blocks[0]).toEqual({
      id: expect.any(String),
      type: "table",
      rows: [
        ["Name", "Role"],
        ["Dana", "Author"]
      ],
      headerRow: true
    });
    expect(html).toContain("<th><p>Name</p></th>");
    expect(html).toContain("<td><p>Dana</p></td>");
  });

  it("embeds data-block-id attributes into editor HTML for every block type", () => {
    const blocks: ContentBlock[] = [
      { id: "p1", type: "paragraph", text: "Para", html: "Para" },
      { id: "h1", type: "heading", level: 2, text: "Heading", html: "Heading" },
      { id: "bq1", type: "blockquote", text: "Quote", html: "Quote" },
      { id: "ol1", type: "ordered-list", items: ["One"], htmlItems: ["One"] },
      { id: "ul1", type: "unordered-list", items: ["Bullet"], htmlItems: ["Bullet"] },
      { id: "pb1", type: "page-break" },
      { id: "hr1", type: "divider" },
    ];

    const html = blocksToEditorHtml(blocks);

    expect(html).toContain('data-block-id="p1"');
    expect(html).toContain('data-block-id="h1"');
    expect(html).toContain('data-block-id="bq1"');
    expect(html).toContain('data-block-id="ol1"');
    expect(html).toContain('data-block-id="ul1"');
    expect(html).toContain('data-block-id="pb1"');
    expect(html).toContain('data-block-id="hr1"');
  });

  it("preserves rich multiline blockquote content through serialization", () => {
    const blocks = editorJsonToContentBlocks({
      type: "doc",
      content: [
        {
          type: "blockquote",
          attrs: { blockId: "quote-1" },
          content: [
            {
              type: "paragraph",
              attrs: { firstLineIndent: 2, textAlign: "center", lineHeight: "1.8" },
              content: [
                { type: "text", text: "First " },
                { type: "text", text: "line", marks: [{ type: "bold" }] }
              ]
            },
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Second " },
                { type: "text", text: "line", marks: [{ type: "italic" }] }
              ]
            }
          ]
        }
      ]
    });

    expect(blocks[0]).toMatchObject({
      id: "quote-1",
      type: "blockquote",
      text: "First line\nSecond line",
      html: '<p style="text-indent: 2em; text-align: center; line-height: 1.8">First <strong>line</strong></p><p>Second <em>line</em></p>'
    });
    const html = blocksToEditorHtml(blocks);
    expect(html).toContain(
      '<p style="text-indent: 2em; text-align: center; line-height: 1.8">First <strong>line</strong></p><p>Second <em>line</em></p>'
    );

    const editor = new Editor({ extensions: editorExtensions, content: html });
    try {
      expect(editorJsonToContentBlocks(editor.getJSON(), blocks)[0]).toMatchObject({
        type: "blockquote",
        text: "First line\nSecond line",
        html: '<p style="text-indent: 2em; text-align: center; line-height: 1.8">First <strong>line</strong></p><p>Second <em>line</em></p>'
      });
    } finally {
      editor.destroy();
    }
  });

  it("renders legacy blockquote paragraph HTML without nesting paragraphs", () => {
    const html = blocksToEditorHtml([
      {
        id: "quote-legacy",
        type: "blockquote",
        text: "First line Second line",
        html: "<p>First <strong>line</strong></p><p>Second <em>line</em></p>"
      } as ContentBlock
    ]);

    expect(html).toContain('<blockquote data-block-id="quote-legacy"><p>First <strong>line</strong></p><p>Second <em>line</em></p></blockquote>');
    expect(html).not.toContain("<p><p>");
  });

  it("preserves block ids from editor JSON attrs (simulating Tiptap round-trip)", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { blockId: "block-alpha" },
            content: [{ type: "text", text: "Alpha" }]
          },
          {
            type: "heading",
            attrs: { level: 1, blockId: "block-beta" },
            content: [{ type: "text", text: "Beta" }]
          },
          {
            type: "blockquote",
            attrs: { blockId: "block-gamma" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Gamma" }] }]
          },
          {
            type: "orderedList",
            attrs: { blockId: "list-delta" },
            content: [
              { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Item 1" }] }] }
            ]
          },
          {
            type: "bulletList",
            attrs: { blockId: "list-epsilon" },
            content: [
              { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Bullet" }] }] }
            ]
          },
          {
            type: "pageBreak",
            attrs: { blockId: "pb-zeta" }
          },
          {
            type: "horizontalRule",
            attrs: { blockId: "hr-eta" }
          },
          {
            type: "table",
            attrs: { blockId: "table-theta" },
            content: [
              {
                type: "tableRow",
                content: [
                  { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "X" }] }] }
                ]
              }
            ]
          }
        ]
      },
      [] // empty previous blocks to force fallback when no attrs
    );

    expect(blocks[0]).toMatchObject({ id: "block-alpha", type: "paragraph", text: "Alpha" });
    expect(blocks[1]).toMatchObject({ id: "block-beta", type: "heading", text: "Beta" });
    expect(blocks[2]).toMatchObject({ id: "block-gamma", type: "blockquote", text: "Gamma" });
    expect(blocks[3]).toMatchObject({ id: "list-delta", type: "ordered-list" });
    expect(blocks[4]).toMatchObject({ id: "list-epsilon", type: "unordered-list" });
    expect(blocks[5]).toMatchObject({ id: "pb-zeta", type: "page-break" });
    expect(blocks[6]).toMatchObject({ id: "hr-eta", type: "divider" });
    expect(blocks[7]).toMatchObject({ id: "table-theta", type: "table" });
  });

  it("falls back to generated ids when blockId attr is missing from JSON", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "No block id attr" }]
          }
        ]
      },
      [{ id: "fallback-id", type: "paragraph", text: "" }]
    );

    expect(blocks[0].id).toBe("fallback-id");
  });

  it("drops unsafe blockId attrs from editor JSON before storing block ids", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { blockId: 'bad" onclick="steal' },
            content: [{ type: "text", text: "Safe id" }]
          }
        ]
      },
      [{ id: "fallback-id", type: "paragraph", text: "" }]
    );

    expect(blocks[0]).toMatchObject({ id: "fallback-id", type: "paragraph", text: "Safe id" });
    expect(blocksToEditorHtml(blocks)).not.toContain("onclick");
  });

  it("preserves font family and font size marks in stored inline HTML", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Styled text",
                marks: [{ type: "textStyle", attrs: { fontFamily: "Noto Serif", fontSize: "12pt" } }]
              }
            ]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({
      type: "paragraph",
      text: "Styled text",
      html: '<span style="font-family: Noto Serif; font-size: 12pt">Styled text</span>'
    });
  });

  it("round-trips first-line paragraph indentation through stored blocks", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { firstLineIndent: 2 },
            content: [{ type: "text", text: "Indented paragraph" }]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({
      type: "paragraph",
      text: "Indented paragraph",
      firstLineIndent: 2
    });
    expect(blocksToEditorHtml(blocks)).toContain("text-indent: 2em");
  });

  it("round-trips paragraph alignment, line height, text color, and highlight", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { textAlign: "center", lineHeight: "1.75" },
            content: [
              {
                type: "text",
                text: "Styled",
                marks: [{ type: "textStyle", attrs: { color: "#c1121f", backgroundColor: "#fff2a8" } }]
              }
            ]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({
      type: "paragraph",
      text: "Styled",
      html: '<span style="color: #c1121f; background-color: #fff2a8">Styled</span>',
      textAlign: "center",
      lineHeight: "1.75"
    });

    const html = blocksToEditorHtml(blocks);
    expect(html).toContain("text-align: center");
    expect(html).toContain("line-height: 1.75");
    expect(html).toContain("color: #c1121f");
    expect(html).toContain("background-color: #fff2a8");
  });

  it("drops non-positive and non-finite line height from editor JSON before storing paragraph blocks", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          { type: "paragraph", attrs: { lineHeight: "0" }, content: [{ type: "text", text: "Flat" }] },
          { type: "paragraph", attrs: { lineHeight: "Infinity" }, content: [{ type: "text", text: "Infinite" }] }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({ type: "paragraph", text: "Flat" });
    expect(blocks[0]).toHaveProperty("lineHeight", undefined);
    expect(blocks[1]).toMatchObject({ type: "paragraph", text: "Infinite" });
    expect(blocks[1]).toHaveProperty("lineHeight", undefined);
    expect(blocksToEditorHtml(blocks)).not.toContain("line-height");
  });

  it("drops non-positive font size from editor JSON before storing inline HTML", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Tiny", marks: [{ type: "textStyle", attrs: { fontSize: "0pt" } }] }]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({ type: "paragraph", text: "Tiny", html: "Tiny" });
  });

  it("drops unsafe text style values from editor JSON before storing inline HTML", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Styled",
                marks: [
                  {
                    type: "textStyle",
                    attrs: { color: "red; position: fixed", backgroundColor: "url(alert)" }
                  }
                ]
              }
            ]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({ type: "paragraph", text: "Styled", html: "Styled" });
  });

  it("preserves named pasted highlight colors through editor parsing and save", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p><span style="background-color: gold">Named highlight</span></p>'
    });

    try {
      const json = editor.getJSON();
      expect(JSON.stringify(json)).toContain('"backgroundColor":"gold"');

      const blocks = editorJsonToContentBlocks(json, []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Named highlight",
        html: '<span style="background-color: gold">Named highlight</span>'
      });
      expect(blocksToEditorHtml(blocks)).toContain("background-color: gold");
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted mark highlight tags as stored text highlight", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p><mark style="background-color: gold">Marked highlight</mark></p>'
    });

    try {
      const json = editor.getJSON();
      expect(JSON.stringify(json)).toContain('"backgroundColor":"gold"');

      const blocks = editorJsonToContentBlocks(json, []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Marked highlight",
        html: '<span style="background-color: gold">Marked highlight</span>'
      });
    } finally {
      editor.destroy();
    }
  });

  it("maps unstyled pasted mark tags to the default stored highlight", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p><mark>Marked highlight</mark></p>"
    });

    try {
      const json = editor.getJSON();
      expect(JSON.stringify(json)).toContain('"backgroundColor":"#fff2a8"');

      const blocks = editorJsonToContentBlocks(json, []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Marked highlight",
        html: '<span style="background-color: #fff2a8">Marked highlight</span>'
      });
      expect(blocksToEditorHtml(blocks)).toContain("background-color: #fff2a8");
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted inline styles attached to semantic tags", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<p><strong style="color: #123456; background-color: gold">Styled strong</strong></p>'
      )
    });

    try {
      const json = editor.getJSON();
      expect(JSON.stringify(json)).toContain('"type":"bold"');
      expect(JSON.stringify(json)).toContain('"color":"rgb(18, 52, 86)"');
      expect(JSON.stringify(json)).toContain('"backgroundColor":"gold"');

      const blocks = editorJsonToContentBlocks(json, []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Styled strong",
        html: '<span style="color: rgb(18, 52, 86); background-color: gold"><strong>Styled strong</strong></span>'
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted CSS bold italic and underline inline styles as semantic marks", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<p><span style="font-weight: 700; font-style: italic; text-decoration: underline; color: #123456">Styled emphasis</span></p>'
      )
    });

    try {
      const json = editor.getJSON();
      expect(JSON.stringify(json)).toContain('"type":"bold"');
      expect(JSON.stringify(json)).toContain('"type":"italic"');
      expect(JSON.stringify(json)).toContain('"type":"underline"');
      expect(JSON.stringify(json)).toContain('"color":"rgb(18, 52, 86)"');

      const blocks = editorJsonToContentBlocks(json, []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Styled emphasis",
        html: '<span style="color: rgb(18, 52, 86)"><u><em><strong>Styled emphasis</strong></em></u></span>'
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted CSS emphasis styles attached to paragraphs", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<p style="font-weight: 700; font-style: italic; text-decoration: underline; color: #123456">Styled paragraph emphasis</p>'
      )
    });

    try {
      const json = editor.getJSON();
      expect(JSON.stringify(json)).toContain('"type":"bold"');
      expect(JSON.stringify(json)).toContain('"type":"italic"');
      expect(JSON.stringify(json)).toContain('"type":"underline"');
      expect(JSON.stringify(json)).toContain('"color":"rgb(18, 52, 86)"');

      const blocks = editorJsonToContentBlocks(json, []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Styled paragraph emphasis",
        html:
          '<span style="color: rgb(18, 52, 86)"><u><em><strong>Styled paragraph emphasis</strong></em></u></span>'
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted CSS emphasis styles attached to list items", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<ul><li style="font-weight: 700; font-style: italic; text-decoration: underline; color: #123456">Styled list item</li></ul>'
      )
    });

    try {
      const json = editor.getJSON();
      expect(JSON.stringify(json)).toContain('"type":"bold"');
      expect(JSON.stringify(json)).toContain('"type":"italic"');
      expect(JSON.stringify(json)).toContain('"type":"underline"');
      expect(JSON.stringify(json)).toContain('"color":"rgb(18, 52, 86)"');

      const blocks = editorJsonToContentBlocks(json, []);

      expect(blocks[0]).toMatchObject({
        type: "unordered-list",
        items: ["Styled list item"],
        htmlItems: [
          '<span style="color: rgb(18, 52, 86)"><u><em><strong>Styled list item</strong></em></u></span>'
        ]
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted inline styles attached to code tags", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<p><code style="color: #123456; background-color: gold; font-size: 18pt">Styled code</code></p>'
      )
    });

    try {
      const json = editor.getJSON();
      expect(JSON.stringify(json)).toContain('"type":"code"');
      expect(JSON.stringify(json)).toContain('"color":"rgb(18, 52, 86)"');
      expect(JSON.stringify(json)).toContain('"backgroundColor":"gold"');
      expect(JSON.stringify(json)).toContain('"fontSize":"18pt"');

      const blocks = editorJsonToContentBlocks(json, []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Styled code",
        html: '<span style="font-size: 18pt; color: rgb(18, 52, 86); background-color: gold"><code>Styled code</code></span>'
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted inline styles inherited from paragraph tags", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<p style="color: #123456; background-color: gold; font-size: 18pt; line-height: 1.75; text-align: right; text-indent: 2em">Styled paragraph</p>'
      )
    });

    try {
      const json = editor.getJSON();
      expect(JSON.stringify(json)).toContain('"lineHeight":"1.75"');
      expect(JSON.stringify(json)).toContain('"textAlign":"right"');
      expect(JSON.stringify(json)).toContain('"firstLineIndent":2');
      expect(JSON.stringify(json)).toContain('"color":"rgb(18, 52, 86)"');
      expect(JSON.stringify(json)).toContain('"backgroundColor":"gold"');
      expect(JSON.stringify(json)).toContain('"fontSize":"18pt"');

      const blocks = editorJsonToContentBlocks(json, []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Styled paragraph",
        lineHeight: "1.75",
        textAlign: "right",
        firstLineIndent: 2,
        html:
          '<span style="font-size: 18pt; color: rgb(18, 52, 86); background-color: gold">Styled paragraph</span>'
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted inline styles inherited from list, quote, and table cell containers", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        [
          '<ul><li style="color: #123456; background-color: gold; font-size: 18pt">Styled item</li></ul>',
          '<blockquote style="color: #123456; background-color: gold"><p>Styled quote</p></blockquote>',
          '<table><tbody><tr><td style="color: #123456; background-color: gold; font-size: 18pt">Styled cell</td></tr></tbody></table>'
        ].join("")
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks[0]).toMatchObject({
        type: "unordered-list",
        htmlItems: [
          '<span style="font-size: 18pt; color: rgb(18, 52, 86); background-color: gold">Styled item</span>'
        ]
      });
      expect(blocks[1]).toMatchObject({
        type: "blockquote",
        html: '<p><span style="color: rgb(18, 52, 86); background-color: gold">Styled quote</span></p>'
      });
      expect(blocks[2]).toMatchObject({
        type: "table",
        rows: [
          [
            '<span style="font-size: 18pt; color: rgb(18, 52, 86); background-color: gold">Styled cell</span>'
          ]
        ]
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted inline styles inherited from structural list and table containers", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        [
          '<ul style="font-weight: 700; color: #123456; font-size: 18pt"><li>Root item</li></ul>',
          '<table style="color: #123456; font-size: 18pt"><tbody style="font-weight: 700"><tr style="font-style: italic"><td>Root cell</td></tr></tbody></table>'
        ].join("")
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks[0]).toMatchObject({
        type: "unordered-list",
        htmlItems: [
          '<span style="font-size: 18pt; color: rgb(18, 52, 86)"><strong>Root item</strong></span>'
        ]
      });
      expect(blocks[1]).toMatchObject({
        type: "table",
        rows: [
          [
            '<span style="font-size: 18pt; color: rgb(18, 52, 86)"><em><strong>Root cell</strong></em></span>'
          ]
        ]
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves styled pasted divs as separate paragraphs", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<div style="font-weight: 700; color: #123456; font-size: 18pt">First div</div><div>Second div</div>'
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks).toMatchObject([
        {
          type: "paragraph",
          text: "First div",
          html: '<span style="font-size: 18pt; color: rgb(18, 52, 86)"><strong>First div</strong></span>'
        },
        { type: "paragraph", text: "Second div", html: "Second div" }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("preserves paragraph formatting from pasted divs", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<div style="text-align: center; line-height: 2; text-indent: 2em">Formatted div</div>'
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Formatted div",
        html: "Formatted div",
        textAlign: "center",
        lineHeight: "2",
        firstLineIndent: 2
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves inherited formatting without nesting paragraphs inside styled wrapper divs", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<div style="color: #123456; font-size: 18pt; text-align: center; line-height: 2; text-indent: 2em"><p>First nested</p><p style="text-align: right">Second nested</p></div>'
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks).toMatchObject([
        {
          type: "paragraph",
          text: "First nested",
          html: '<span style="font-size: 18pt; color: rgb(18, 52, 86)">First nested</span>',
          textAlign: "center",
          lineHeight: "2",
          firstLineIndent: 2
        },
        {
          type: "paragraph",
          text: "Second nested",
          html: '<span style="font-size: 18pt; color: rgb(18, 52, 86)">Second nested</span>',
          textAlign: "right",
          lineHeight: "2",
          firstLineIndent: 2
        }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("normalizes pasted h5 and h6 elements without merging their block boundaries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<h5 style="color: #123456; text-align: center; line-height: 1.5">Fine detail</h5><h6>Small note</h6>'
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks).toMatchObject([
        {
          type: "heading",
          level: 4,
          text: "Fine detail",
          html: '<span style="color: rgb(18, 52, 86)">Fine detail</span>',
          textAlign: "center",
          lineHeight: "1.5"
        },
        { type: "heading", level: 4, text: "Small note", html: "Small note" }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("normalizes pasted pre elements without merging blocks or losing line breaks", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<pre style="color: #123456; text-align: center; line-height: 1.5">Line one\nLine two</pre><pre>Second block</pre>'
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks).toHaveLength(2);
      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Line one\nLine two",
        textAlign: "center",
        lineHeight: "1.5"
      });
      expect(blocks[0]).toMatchObject({
        html: expect.stringContaining('style="color: rgb(18, 52, 86)"')
      });
      expect(blocks[0]).toMatchObject({ html: expect.stringContaining("<br />") });
      expect(blocks[1]).toMatchObject({ type: "paragraph", text: "Second block", html: "Second block" });
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted semantic content container boundaries and inherited styles", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        [
          '<section style="color: #123456; text-align: center; line-height: 1.5"><p>Section paragraph</p></section>',
          '<article style="font-style: italic">Article text</article>',
          "<main>Main text</main>"
        ].join("")
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks).toMatchObject([
        {
          type: "paragraph",
          text: "Section paragraph",
          html: '<span style="color: rgb(18, 52, 86)">Section paragraph</span>',
          textAlign: "center",
          lineHeight: "1.5"
        },
        { type: "paragraph", text: "Article text", html: "<em>Article text</em>" },
        { type: "paragraph", text: "Main text", html: "Main text" }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("preserves block formatting inherited from pasted list quote and table containers", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        [
          '<ul style="text-align: center; line-height: 1.5"><li style="text-align: right">List item</li></ul>',
          '<blockquote style="text-align: right; line-height: 2">Quoted text</blockquote>',
          '<table style="text-align: center; line-height: 1.75"><tbody><tr><td style="text-align: right">Cell text</td></tr></tbody></table>'
        ].join("")
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks[0]).toMatchObject({
        type: "unordered-list",
        htmlItems: ['<p style="text-align: right; line-height: 1.5">List item</p>']
      });
      expect(blocks[1]).toMatchObject({
        type: "blockquote",
        html: '<p style="text-align: right; line-height: 2">Quoted text</p>'
      });
      expect(blocks[2]).toMatchObject({
        type: "table",
        rows: [['<p style="text-align: right; line-height: 1.75">Cell text</p>']]
      });
    } finally {
      editor.destroy();
    }
  });

  it("preserves pasted horizontal rules as manuscript dividers", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml('<p>Before divider</p><hr onclick="steal()"><p>After divider</p>')
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks).toMatchObject([
        { type: "paragraph", text: "Before divider" },
        { type: "divider" },
        { type: "paragraph", text: "After divider" }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("keeps explicit inline colors above inherited container colors", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        [
          '<ul><li style="color: #123456; background-color: gold; font-size: 18pt"><span style="color: #abcdef">Override item</span> inherited item</li></ul>',
          '<blockquote style="color: #123456; background-color: gold; font-size: 18pt"><p><span style="color: #abcdef">Override quote</span> inherited quote</p></blockquote>',
          '<table><tbody><tr><td style="color: #123456; background-color: gold; font-size: 18pt"><span style="color: #abcdef">Override cell</span> inherited cell</td></tr></tbody></table>'
        ].join("")
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks[0]).toMatchObject({
        type: "unordered-list",
        htmlItems: [
          '<span style="font-size: 18pt; color: rgb(171, 205, 239); background-color: gold">Override item</span><span style="font-size: 18pt; color: rgb(18, 52, 86); background-color: gold"> inherited item</span>'
        ]
      });
      expect(blocks[1]).toMatchObject({
        type: "blockquote",
        html: '<p><span style="font-size: 18pt; color: rgb(171, 205, 239); background-color: gold">Override quote</span><span style="font-size: 18pt; color: rgb(18, 52, 86); background-color: gold"> inherited quote</span></p>'
      });
      expect(blocks[2]).toMatchObject({
        type: "table",
        rows: [
          [
            '<span style="font-size: 18pt; color: rgb(171, 205, 239); background-color: gold">Override cell</span><span style="font-size: 18pt; color: rgb(18, 52, 86); background-color: gold"> inherited cell</span>'
          ]
        ]
      });
    } finally {
      editor.destroy();
    }
  });

  it("keeps semantic mark backgrounds above inherited container backgrounds", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<ul><li style="color: #123456; background-color: gold; font-size: 18pt"><mark>Marked</mark> inherited</li></ul>'
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks[0]).toMatchObject({
        type: "unordered-list",
        htmlItems: [
          '<span style="font-size: 18pt; color: rgb(18, 52, 86); background-color: rgb(255, 242, 168)">Marked</span><span style="font-size: 18pt; color: rgb(18, 52, 86); background-color: gold"> inherited</span>'
        ]
      });
    } finally {
      editor.destroy();
    }
  });

  it("lets explicit normal text cancel inherited bold and italic styles", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<p style="font-weight: bold; font-style: italic">Inherited <span style="font-weight: normal; font-style: normal">plain</span> <span style="font-weight: 400; font-style: normal">also plain <span style="font-weight: bold; font-style: italic">again</span></span></p>'
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Inherited plain also plain again",
        html: "<em><strong>Inherited </strong></em>plain<em><strong> </strong></em>also plain <em><strong>again</strong></em>"
      });
    } finally {
      editor.destroy();
    }
  });

  it("lets explicit no-decoration text cancel inherited underline styles", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        '<p style="text-decoration: underline">Underlined <span style="text-decoration: none">plain</span> <span style="text-decoration-line: none">also plain <span style="text-decoration: underline">again</span></span></p>'
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks[0]).toMatchObject({
        type: "paragraph",
        text: "Underlined plain also plain again",
        html: "<u>Underlined </u>plain<u> </u>also plain <u>again</u>"
      });
    } finally {
      editor.destroy();
    }
  });

  it("lets explicit reset styles neutralize their own semantic tags", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: sanitizeEditorHtml(
        [
          '<p style="font-weight: bold"><strong style="font-weight: normal">plain <span style="font-weight: bold">bold again</span></strong></p>',
          '<p style="font-style: italic"><em style="font-style: normal">upright <span style="font-style: italic">italic again</span></em></p>',
          '<p style="text-decoration: underline"><u style="text-decoration: none">plain underline <span style="text-decoration: underline">underlined again</span></u></p>'
        ].join("")
      )
    });

    try {
      const blocks = editorJsonToContentBlocks(editor.getJSON(), []);

      expect(blocks).toMatchObject([
        { type: "paragraph", text: "plain bold again", html: "plain <strong>bold again</strong>" },
        { type: "paragraph", text: "upright italic again", html: "upright <em>italic again</em>" },
        {
          type: "paragraph",
          text: "plain underline underlined again",
          html: "plain underline <u>underlined again</u>"
        }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("preserves combined inline formatting and smart blocks through JSON to editor HTML", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { blockId: "combo-p", firstLineIndent: 2 },
            content: [
              { type: "text", text: "Visit " },
              {
                type: "text",
                text: "styled link",
                marks: [
                  {
                    type: "textStyle",
                    attrs: { fontSize: "14pt", color: "#1f4e79", backgroundColor: "#fff2a8" }
                  },
                  { type: "link", attrs: { href: "https://example.com/kdp" } }
                ]
              }
            ]
          },
          {
            type: "verseBlock",
            attrs: { blockId: "combo-verse" },
            content: [{ type: "text", text: "Line one\nLine two" }]
          },
          {
            type: "writtenNote",
            attrs: { blockId: "combo-note", title: "Reminder" },
            content: [{ type: "text", text: "Keep the link style." }]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({
      id: "combo-p",
      type: "paragraph",
      firstLineIndent: 2,
      text: "Visit styled link",
      html:
        'Visit <a href="https://example.com/kdp"><span style="font-size: 14pt; color: #1f4e79; background-color: #fff2a8">styled link</span></a>'
    });
    expect(blocks[1]).toMatchObject({ id: "combo-verse", type: "verse", text: "Line one\nLine two" });
    expect(blocks[2]).toMatchObject({
      id: "combo-note",
      type: "written-note",
      title: "Reminder",
      text: "Keep the link style."
    });

    const html = blocksToEditorHtml(blocks);

    expect(html).toContain('data-block-id="combo-p"');
    expect(html).toContain("text-indent: 2em");
    expect(html).toContain('href="https://example.com/kdp"');
    expect(html).toContain("font-size: 14pt");
    expect(html).toContain("color: #1f4e79");
    expect(html).toContain("background-color: #fff2a8");
    expect(html).toContain('data-block-id="combo-verse"');
    expect(html).toContain('data-type="verse"');
    expect(html).toContain("Line one<br />Line two");
    expect(html).toContain('data-block-id="combo-note"');
    expect(html).toContain('data-type="written-note"');
    expect(html).toContain("<h3>Reminder</h3>");
    expect(html).toContain("Keep the link style.");
  });

  it("preserves paragraph footnote references and note bodies", () => {
    const blocks = editorJsonToContentBlocks({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: "p1" },
          content: [
            { type: "text", text: "Sentence" },
            {
              type: "footnoteReference",
              attrs: { noteId: "note-1", noteText: "Footnote body." }
            }
          ]
        }
      ]
    });

    expect(blocks).toMatchObject([
      {
        id: "p1",
        type: "paragraph",
        text: "Sentence",
        html: 'Sentence<sup data-type="footnote-ref" data-note-id="note-1"></sup>',
        notes: [{ id: "note-1", kind: "footnote", text: "Footnote body." }]
      }
    ]);
  });

  it("restores footnote reference text data from stored block notes", () => {
    const html = blocksToEditorHtml([
      {
        id: "p1",
        type: "paragraph",
        text: "Sentence",
        html: 'Sentence<sup data-type="footnote-ref" data-note-id="note-1"></sup>',
        notes: [{ id: "note-1", kind: "footnote", text: "Footnote body." }]
      }
    ]);

    expect(html).toContain('data-type="footnote-ref"');
    expect(html).toContain('data-note-id="note-1"');
    expect(html).toContain('data-note-text="Footnote body."');
  });

  it("round-trips endnote references without downgrading them to footnotes", () => {
    const blocks = editorJsonToContentBlocks({
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: "p1" },
          content: [
            { type: "text", text: "Sentence" },
            {
              type: "footnoteReference",
              attrs: { noteId: "endnote-1", noteKind: "endnote", noteText: "Endnote body." }
            }
          ]
        }
      ]
    });

    expect(blocks).toMatchObject([
      {
        id: "p1",
        type: "paragraph",
        html: 'Sentence<sup data-type="footnote-ref" data-note-id="endnote-1" data-note-kind="endnote"></sup>',
        notes: [{ id: "endnote-1", kind: "endnote", text: "Endnote body." }]
      }
    ]);

    const html = blocksToEditorHtml(blocks);
    expect(html).toContain('data-note-id="endnote-1"');
    expect(html).toContain('data-note-kind="endnote"');
    expect(html).toContain('data-note-text="Endnote body."');

    const editor = new Editor({ extensions: editorExtensions, content: html });
    try {
      const parsedBlocks = editorJsonToContentBlocks(editor.getJSON(), blocks);
      expect(parsedBlocks[0]).toMatchObject({
        type: "paragraph",
        notes: [{ id: "endnote-1", kind: "endnote", text: "Endnote body." }]
      });
    } finally {
      editor.destroy();
    }
  });

  it("keeps pasted content clean through save and reopen", () => {
    const pastedJson = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { blockId: "pasted-p" },
          content: [
            { type: "text", text: "Pasted " },
            { type: "text", text: "safe", marks: [{ type: "link", attrs: { href: "https://example.com" } }] },
            { type: "text", text: " unsafe", marks: [{ type: "link", attrs: { href: "java\nscript:alert(1)" } }] },
            {
              type: "text",
              text: " style",
              marks: [{ type: "textStyle", attrs: { fontSize: "18pt", color: "#123456" } }]
            }
          ]
        }
      ]
    };

    const blocks = editorJsonToContentBlocks(pastedJson, []);
    const reopenedHtml = blocksToEditorHtml(blocks);

    expect(reopenedHtml).toContain('data-block-id="pasted-p"');
    expect(reopenedHtml).toContain('href="https://example.com"');
    expect(reopenedHtml).toContain("font-size: 18pt");
    expect(reopenedHtml).toContain("color: #123456");
    expect(reopenedHtml).toContain("<a> unsafe</a>");
    expect(reopenedHtml).not.toContain("java\nscript");
    expect(reopenedHtml).not.toContain("alert(1)");
    expect(reopenedHtml).not.toContain("onclick");
  });

  it("round-trips nested ordered and unordered lists without flattening child lists or inline marks", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "orderedList",
            attrs: { blockId: "nested-ol" },
            content: [
              {
                type: "listItem",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "Parent one" }] },
                  {
                    type: "bulletList",
                    content: [
                      {
                        type: "listItem",
                        content: [
                          {
                            type: "paragraph",
                            content: [{ type: "text", text: "Child bullet", marks: [{ type: "bold" }] }]
                          },
                          {
                            type: "orderedList",
                            attrs: { start: 7 },
                            content: [
                              {
                                type: "listItem",
                                content: [
                                  {
                                    type: "paragraph",
                                    content: [
                                      {
                                        type: "text",
                                        text: "Grandchild",
                                        marks: [{ type: "link", attrs: { href: "https://example.com/grandchild" } }]
                                      }
                                    ]
                                  }
                                ]
                              }
                            ]
                          }
                        ]
                      }
                    ]
                  }
                ]
              },
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Parent two" }] }]
              }
            ]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({
      id: "nested-ol",
      type: "ordered-list",
      items: ["Parent one Child bullet Grandchild", "Parent two"]
    });

    const html = blocksToEditorHtml(blocks);

    expect(html).toContain('data-block-id="nested-ol"');
    expect(html).toContain("<ol");
    expect(html).toContain("<ul");
    expect(html).toContain('<a href="https://example.com/grandchild">Grandchild</a>');
    expect(html).toContain("<strong>Child bullet</strong>");
    expect(html).toContain('<ol start="7">');
    expect(html).toContain("Parent one");
    expect(html).toContain("Child bullet");
    expect(html.indexOf("<ol", html.indexOf("<ul"))).toBeGreaterThan(html.indexOf("<ul"));
    expect(html.indexOf("<ul")).toBeGreaterThan(html.indexOf("Parent one"));
    expect(html.indexOf("<ul")).toBeLessThan(html.indexOf("</li>"));

    const editor = new Editor({ extensions: editorExtensions, content: html });
    try {
      const reopenedHtml = blocksToEditorHtml(editorJsonToContentBlocks(editor.getJSON(), blocks));
      expect(reopenedHtml).toContain('<ol start="7">');
    } finally {
      editor.destroy();
    }
  });

  it("round-trips a non-default ordered-list start", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "orderedList",
            attrs: { blockId: "start-three", start: 3 },
            content: [
              { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Third" }] }] },
              { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Fourth" }] }] }
            ]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({
      id: "start-three",
      type: "ordered-list",
      start: 3,
      items: ["Third", "Fourth"]
    });

    const html = blocksToEditorHtml(blocks);
    expect(html).toContain('<ol data-block-id="start-three" start="3">');

    const editor = new Editor({ extensions: editorExtensions, content: html });
    try {
      expect(editorJsonToContentBlocks(editor.getJSON(), blocks)[0]).toMatchObject({ type: "ordered-list", start: 3 });
    } finally {
      editor.destroy();
    }
  });

  it("round-trips list item paragraph formatting", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "orderedList",
            attrs: { blockId: "styled-list" },
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    attrs: { firstLineIndent: 2, textAlign: "center", lineHeight: "1.8" },
                    content: [{ type: "text", text: "Styled item" }],
                  },
                ],
              },
            ],
          },
        ],
      },
      []
    );

    const expectedParagraph = '<p style="text-indent: 2em; text-align: center; line-height: 1.8">Styled item</p>';
    const html = blocksToEditorHtml(blocks);
    expect(html).toContain(expectedParagraph);

    const editor = new Editor({ extensions: editorExtensions, content: html });
    try {
      expect(blocksToEditorHtml(editorJsonToContentBlocks(editor.getJSON(), blocks))).toContain(expectedParagraph);
    } finally {
      editor.destroy();
    }
  });

  it("round-trips multiple paragraphs inside one list item", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "bulletList",
            attrs: { blockId: "multi-paragraph-list" },
            content: [
              {
                type: "listItem",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "First paragraph" }] },
                  {
                    type: "paragraph",
                    content: [{ type: "text", text: "Second paragraph", marks: [{ type: "italic" }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
      []
    );

    const expectedItem = "<p>First paragraph</p><p><em>Second paragraph</em></p>";
    const html = blocksToEditorHtml(blocks);
    expect(html).toContain(expectedItem);

    const editor = new Editor({ extensions: editorExtensions, content: html });
    try {
      expect(blocksToEditorHtml(editorJsonToContentBlocks(editor.getJSON(), blocks))).toContain(expectedItem);
    } finally {
      editor.destroy();
    }
  });

  it("drops transient empty list items before save/reopen", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "bulletList",
            attrs: { blockId: "exit-list" },
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "First item" }] }]
              },
              {
                type: "listItem",
                content: [{ type: "paragraph" }]
              },
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Second item" }] }]
              }
            ]
          },
          {
            type: "paragraph",
            attrs: { blockId: "after-list" },
            content: [{ type: "text", text: "After list" }]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({
      id: "exit-list",
      type: "unordered-list",
      items: ["First item", "Second item"],
      htmlItems: ["First item", "Second item"]
    });

    const html = blocksToEditorHtml(blocks);

    expect(html).toContain("<ul");
    expect(html).toContain("First item");
    expect(html).toContain("Second item");
    expect(html).toContain('<p data-block-id="after-list">After list</p>');
    expect(html).not.toContain("<li><p></p></li>");
    expect(html).not.toContain("<ul></ul>");
  });

  it("does not persist all-empty lists from transient editor state", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "bulletList",
            attrs: { blockId: "empty-list" },
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph" }]
              }
            ]
          }
        ]
      },
      []
    );

    expect(blocks).toEqual([{ id: expect.any(String), type: "paragraph", text: "" }]);
    expect(blocksToEditorHtml(blocks)).not.toContain("<ul");
  });

  it("preserves intentional empty paragraphs between and after content", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { blockId: "before-empty" },
            content: [{ type: "text", text: "Before" }]
          },
          {
            type: "paragraph",
            attrs: { blockId: "middle-empty" }
          },
          {
            type: "paragraph",
            attrs: { blockId: "after-empty" },
            content: [{ type: "text", text: "After" }]
          },
          {
            type: "paragraph",
            attrs: { blockId: "trailing-empty" }
          }
        ]
      },
      []
    );

    expect(blocks).toMatchObject([
      { id: "before-empty", type: "paragraph", text: "Before" },
      { id: "middle-empty", type: "paragraph", text: "" },
      { id: "after-empty", type: "paragraph", text: "After" },
      { id: "trailing-empty", type: "paragraph", text: "" }
    ]);

    const html = blocksToEditorHtml(blocks);
    expect(html).toContain('<p data-block-id="middle-empty"></p>');
    expect(html).toContain('<p data-block-id="trailing-empty"></p>');
  });

  it("preserves intentional soft breaks in paragraph text and editor html", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { blockId: "soft-break-paragraph" },
            content: [{ type: "text", text: "Line one" }, { type: "hardBreak" }, { type: "text", text: "Line two" }]
          }
        ]
      },
      []
    );

    expect(blocks).toMatchObject([
      {
        id: "soft-break-paragraph",
        type: "paragraph",
        text: "Line one\nLine two",
        html: "Line one<br />Line two"
      }
    ]);
    expect(blocksToEditorHtml(blocks)).toContain('<p data-block-id="soft-break-paragraph">Line one<br />Line two</p>');
  });

  it("preserves level 4 headings and italic text from editor JSON", () => {
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "heading",
            attrs: { level: 4 },
            content: [{ type: "text", text: "Small Section" }]
          },
          {
            type: "paragraph",
            content: [{ type: "text", text: "emphasis", marks: [{ type: "italic" }] }]
          }
        ]
      },
      []
    );

    expect(blocks[0]).toMatchObject({ type: "heading", level: 4, text: "Small Section" });
    expect(blocks[1]).toMatchObject({ type: "paragraph", text: "emphasis", html: "<em>emphasis</em>" });
  });

  describe("smart typesetting blocks", () => {
    it("renders scene-break and ornamental-break editor HTML with data-type", () => {
      const blocks: ContentBlock[] = [
        { id: "sb1", type: "scene-break" },
        { id: "sb2", type: "scene-break", marker: "***" },
        { id: "ob1", type: "ornamental-break", ornament: "❧" },
      ];

      const html = blocksToEditorHtml(blocks);

      expect(html).toContain('data-type="scene-break"');
      expect(html).toContain('data-type="ornamental-break"');
      expect(html).toContain('data-block-id="sb1"');
      expect(html).toContain('data-block-id="sb2"');
      expect(html).toContain('data-block-id="ob1"');
      // marker should be preserved as attribute
      expect(html).toContain('data-marker="***"');
      // ornament should be preserved as attribute
      expect(html).toContain('data-ornament="❧"');
    });

    it("renders verse editor HTML preserving newline text", () => {
      const blocks: ContentBlock[] = [
        {
          id: "v1",
          type: "verse",
          text: "Line one\nLine two\nLine three",
          html: "<p>Line one</p><p>Line two</p><p>Line three</p>",
        },
      ];

      const html = blocksToEditorHtml(blocks);
      expect(html).toContain('data-type="verse"');
      expect(html).toContain('data-block-id="v1"');
      // when html is present, it should be used
      expect(html).toContain("<p>Line one</p><p>Line two</p><p>Line three</p>");
    });

    it("renders verse editor HTML with newline-to-br fallback when html is absent", () => {
      const blocks: ContentBlock[] = [
        {
          id: "v2",
          type: "verse",
          text: "Line one\nLine two",
        },
      ];

      const html = blocksToEditorHtml(blocks);
      expect(html).toContain('data-type="verse"');
      expect(html).toContain("Line one<br />Line two");
    });

    it("renders written-note editor HTML with optional title", () => {
      const blocks: ContentBlock[] = [
        {
          id: "wn1",
          type: "written-note",
          title: "My Note",
          text: "Note body text",
          html: "<p>Note body text</p>",
        },
        {
          id: "wn2",
          type: "written-note",
          text: "Untitled note",
          html: "<p>Untitled note</p>",
        },
      ];

      const html = blocksToEditorHtml(blocks);
      expect(html).toContain('data-type="written-note"');
      expect(html).toContain('data-block-id="wn1"');
      expect(html).toContain('data-block-id="wn2"');
      // first note has a title
      expect(html).toContain("<h3>My Note</h3>");
      // both have their html content
      expect(html).toContain("<p>Note body text</p>");
      expect(html).toContain("<p>Untitled note</p>");
    });

    it("renders text-message editor HTML with entries", () => {
      const html = blocksToEditorHtml([
        {
          id: "tm1",
          type: "text-message",
          entries: [
            { id: "msg-1", sender: "A", direction: "incoming", text: "Where are you?" },
            { id: "msg-2", sender: "B", direction: "outgoing", text: "Outside\nNow." }
          ]
        }
      ]);

      expect(html).toContain('data-block-id="tm1"');
      expect(html).toContain('data-type="text-message"');
      expect(html).toContain('data-entry-id="msg-1"');
      expect(html).toContain('data-direction="incoming"');
      expect(html).toContain("Where are you?");
      expect(html).toContain("Outside<br />Now.");
    });

    it("converts sceneBreak JSON into scene-break block with marker", () => {
      const blocks = editorJsonToContentBlocks(
        {
          type: "doc",
          content: [
            { type: "sceneBreak", attrs: { blockId: "sb-alpha" } },
            { type: "sceneBreak", attrs: { blockId: "sb-beta", marker: "###" } },
          ],
        },
        []
      );

      expect(blocks[0]).toMatchObject({ id: "sb-alpha", type: "scene-break" });
      expect(blocks[1]).toMatchObject({ id: "sb-beta", type: "scene-break", marker: "###" });
    });

    it("converts ornamentalBreak JSON into ornamental-break block with ornament", () => {
      const blocks = editorJsonToContentBlocks(
        {
          type: "doc",
          content: [
            { type: "ornamentalBreak", attrs: { blockId: "ob-alpha", ornament: "❧" } },
          ],
        },
        []
      );

      expect(blocks[0]).toMatchObject({ id: "ob-alpha", type: "ornamental-break", ornament: "❧" });
    });

    it("converts verseBlock paragraphs into verse lines preserving inline marks", () => {
      const blocks = editorJsonToContentBlocks(
        {
          type: "doc",
          content: [
            {
              type: "verseBlock",
              attrs: { blockId: "v-alpha" },
              content: [
                {
                  type: "paragraph",
                  attrs: { textAlign: "center", lineHeight: "1.8" },
                  content: [{ type: "text", text: "Line one", marks: [{ type: "italic" }] }],
                },
                { type: "paragraph", content: [{ type: "text", text: "Line two" }] },
                { type: "paragraph", content: [{ type: "text", text: "Line three" }] },
              ],
            },
          ],
        },
        []
      );

      expect(blocks[0]).toMatchObject({
        id: "v-alpha",
        type: "verse",
        text: "Line one\nLine two\nLine three",
        html: '<p style="text-align: center; line-height: 1.8"><em>Line one</em></p><p>Line two</p><p>Line three</p>',
      });

      const html = blocksToEditorHtml(blocks);
      const editor = new Editor({ extensions: editorExtensions, content: html });
      try {
        expect(editorJsonToContentBlocks(editor.getJSON(), blocks)[0]).toMatchObject({
          type: "verse",
          html: '<p style="text-align: center; line-height: 1.8"><em>Line one</em></p><p>Line two</p><p>Line three</p>',
        });
      } finally {
        editor.destroy();
      }
    });

    it("converts writtenNote JSON into written-note block with optional title", () => {
      const blocks = editorJsonToContentBlocks(
        {
          type: "doc",
          content: [
            {
              type: "writtenNote",
              attrs: { blockId: "wn-alpha", title: "Author Note" },
              content: [{ type: "text", text: "This is a note." }],
            },
            {
              type: "writtenNote",
              attrs: { blockId: "wn-beta" },
              content: [{ type: "text", text: "Note without title." }],
            },
          ],
        },
        []
      );

      expect(blocks[0]).toMatchObject({
        id: "wn-alpha",
        type: "written-note",
        title: "Author Note",
        text: "This is a note.",
      });
      expect(blocks[1]).toMatchObject({
        id: "wn-beta",
        type: "written-note",
        text: "Note without title.",
      });
    });

    it("derives written-note title from the first heading child without duplicating it in body text", () => {
      const blocks = editorJsonToContentBlocks(
        {
          type: "doc",
          content: [
            {
              type: "writtenNote",
              attrs: { blockId: "wn-heading" },
              content: [
                { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Recovered Title" }] },
                {
                  type: "paragraph",
                  attrs: { firstLineIndent: 2, textAlign: "right", lineHeight: "1.8" },
                  content: [{ type: "text", text: "Body line one", marks: [{ type: "italic" }] }],
                },
                { type: "paragraph", content: [{ type: "text", text: "Body line two" }] },
              ],
            },
          ],
        },
        []
      );

      expect(blocks[0]).toMatchObject({
        id: "wn-heading",
        type: "written-note",
        title: "Recovered Title",
        text: "Body line one\nBody line two",
        html: '<p style="text-indent: 2em; text-align: right; line-height: 1.8"><em>Body line one</em></p><p>Body line two</p>',
      });

      const html = blocksToEditorHtml(blocks);
      const editor = new Editor({ extensions: editorExtensions, content: html });
      try {
        expect(editorJsonToContentBlocks(editor.getJSON(), blocks)[0]).toMatchObject({
          type: "written-note",
          title: "Recovered Title",
          text: "Body line one\nBody line two",
          html: '<p style="text-indent: 2em; text-align: right; line-height: 1.8"><em>Body line one</em></p><p>Body line two</p>',
        });
      } finally {
        editor.destroy();
      }
    });

    it("converts textMessage JSON into text-message blocks", () => {
      const blocks = editorJsonToContentBlocks({
        type: "doc",
        content: [
          {
            type: "textMessage",
            attrs: {
              blockId: "tm1",
              entries: [
                { id: "msg-1", sender: "A", direction: "incoming", text: "Where are you?" },
                { id: "msg-2", sender: "B", direction: "outgoing", text: "Outside now." }
              ]
            }
          }
        ]
      });

      expect(blocks).toEqual([
        {
          id: "tm1",
          type: "text-message",
          entries: [
            { id: "msg-1", sender: "A", direction: "incoming", text: "Where are you?" },
            { id: "msg-2", sender: "B", direction: "outgoing", text: "Outside now." }
          ]
        }
      ]);
    });

    it("preserves previous text-message ids when JSON attrs are missing ids", () => {
      const blocks = editorJsonToContentBlocks(
        {
          type: "doc",
          content: [
            {
              type: "textMessage",
              attrs: {
                entries: [{ sender: "A", direction: "incoming", text: "Hello" }]
              }
            }
          ]
        },
        [
          {
            id: "previous-tm",
            type: "text-message",
            entries: [{ id: "previous-msg", sender: "Old", direction: "incoming", text: "Old" }]
          }
        ]
      );

      expect(blocks[0]).toMatchObject({
        id: "previous-tm",
        type: "text-message",
        entries: [{ id: "previous-msg", sender: "A", direction: "incoming", text: "Hello" }]
      });
    });

    it("drops dirty textMessage JSON entries", () => {
      const blocks = editorJsonToContentBlocks({
        type: "doc",
        content: [
          {
            type: "textMessage",
            attrs: {
              entries: [
                null,
                "dirty",
                { id: "msg-1", sender: "A", direction: "incoming", text: "Keep this." }
              ]
            }
          }
        ]
      });

      expect(blocks[0]).toMatchObject({
        type: "text-message",
        entries: [{ id: "msg-1", sender: "A", direction: "incoming", text: "Keep this." }]
      });
    });

    it("round-trips text-message blocks through editor HTML and parsed JSON", () => {
      const originalBlocks: ContentBlock[] = [
        {
          id: "tm-round-trip",
          type: "text-message",
          entries: [
            { id: "msg-in", sender: "Detective", direction: "incoming", text: "Where are you?" },
            { id: "msg-out", sender: "Captain", direction: "outgoing", text: "Outside.\nStay hidden." }
          ]
        }
      ];
      const html = blocksToEditorHtml(originalBlocks);
      const editor = new Editor({
        extensions: editorExtensions,
        content: html
      });

      try {
        const parsedBlocks = editorJsonToContentBlocks(editor.getJSON(), originalBlocks);

        expect(parsedBlocks).toEqual(originalBlocks);
      } finally {
        editor.destroy();
      }
    });

    it("round-trips smart typesetting blocks through editor JSON and HTML", () => {
      const json = {
        type: "doc",
        content: [
          {
            type: "sceneBreak",
            attrs: { blockId: "rt-sb" },
          },
          {
            type: "ornamentalBreak",
            attrs: { blockId: "rt-ob", ornament: "❦" },
          },
          {
            type: "verseBlock",
            attrs: { blockId: "rt-v" },
            content: [{ type: "text", text: "Roses are red\nViolets are blue" }],
          },
          {
            type: "writtenNote",
            attrs: { blockId: "rt-wn", title: "Reminder" },
            content: [{ type: "text", text: "Check references." }],
          },
        ],
      };

      const blocks = editorJsonToContentBlocks(json);

      expect(blocks).toHaveLength(4);
      expect(blocks[0]).toMatchObject({ id: "rt-sb", type: "scene-break" });
      expect(blocks[1]).toMatchObject({ id: "rt-ob", type: "ornamental-break", ornament: "❦" });
      expect(blocks[2]).toMatchObject({ id: "rt-v", type: "verse", text: "Roses are red\nViolets are blue" });
      expect(blocks[3]).toMatchObject({ id: "rt-wn", type: "written-note", title: "Reminder", text: "Check references." });

      const html = blocksToEditorHtml(blocks);

      // Verify data-type attributes in output HTML
      expect(html).toContain('data-type="scene-break"');
      expect(html).toContain('data-type="ornamental-break"');
      expect(html).toContain('data-type="verse"');
      expect(html).toContain('data-type="written-note"');

      // Verify block ids preserved in HTML
      expect(html).toContain('data-block-id="rt-sb"');
      expect(html).toContain('data-block-id="rt-ob"');
      expect(html).toContain('data-block-id="rt-v"');
      expect(html).toContain('data-block-id="rt-wn"');

      // Verify ornament attribute preserved
      expect(html).toContain('data-ornament="❦"');

      // Verify verse newlines preserved as br
      expect(html).toContain("Roses are red<br />Violets are blue");

      // Verify written-note title in HTML
      expect(html).toContain("<h3>Reminder</h3>");
      expect(html).toContain("Check references.");
    });

    it("generates fallback ids for smart blocks when blockId attr is missing", () => {
      const blocks = editorJsonToContentBlocks(
        {
          type: "doc",
          content: [
            { type: "sceneBreak" },
            { type: "ornamentalBreak", attrs: { ornament: "~" } },
            { type: "verseBlock", content: [{ type: "text", text: "Poem" }] },
            { type: "writtenNote", content: [{ type: "text", text: "Note" }] },
          ],
        },
        [
          { id: "prev-sb", type: "scene-break" },
          { id: "prev-ob", type: "ornamental-break", ornament: "~" },
          { id: "prev-v", type: "verse", text: "Poem" },
          { id: "prev-wn", type: "written-note", text: "Note" },
        ]
      );

      expect(blocks[0].id).toBe("prev-sb");
      expect(blocks[1].id).toBe("prev-ob");
      expect(blocks[2].id).toBe("prev-v");
      expect(blocks[3].id).toBe("prev-wn");
    });
  });

  it("round-trips headings inside blockquotes and table cells", () => {
    const previousBlocks: ContentBlock[] = [
      { id: "quote-heading-trip", type: "blockquote", text: "Quoted heading", html: "Quoted heading" },
      { id: "table-heading-trip", type: "table", rows: [["Cell heading"]] }
    ];
    const blocks = editorJsonToContentBlocks(
      {
        type: "doc",
        content: [
          {
            type: "blockquote",
            attrs: { blockId: "quote-heading-trip" },
            content: [
              {
                type: "heading",
                attrs: { level: 3, textAlign: "center", lineHeight: "1.75" },
                content: [{ type: "text", text: "Quoted heading", marks: [{ type: "bold" }] }]
              }
            ]
          },
          {
            type: "table",
            attrs: { blockId: "table-heading-trip" },
            content: [
              {
                type: "tableRow",
                content: [
                  {
                    type: "tableCell",
                    content: [
                      {
                        type: "heading",
                        attrs: { level: 4, textAlign: "right", lineHeight: "1.5" },
                        content: [{ type: "text", text: "Cell heading", marks: [{ type: "bold" }] }]
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      },
      previousBlocks
    );

    const quote = blocks[0] as Extract<ContentBlock, { type: "blockquote" }>;
    const table = blocks[1] as Extract<ContentBlock, { type: "table" }>;
    expect(quote.html).toContain('<h3 style="text-align: center; line-height: 1.75"><strong>Quoted heading</strong></h3>');
    expect(table.rows[0][0]).toContain('<h4 style="text-align: right; line-height: 1.5"><strong>Cell heading</strong></h4>');

    const html = blocksToEditorHtml(blocks);
    const editor = new Editor({ extensions: editorExtensions, content: html });
    try {
      const reparsed = editorJsonToContentBlocks(editor.getJSON(), blocks);
      expect((reparsed[0] as Extract<ContentBlock, { type: "blockquote" }>).html).toBe(quote.html);
      expect((reparsed[1] as Extract<ContentBlock, { type: "table" }>).rows[0][0]).toBe(table.rows[0][0]);
    } finally {
      editor.destroy();
    }
  });

  describe("table cell rich formatting", () => {
    it("round-trips table cell rich formatting (bold, italic, link, footnote)", () => {
      const originalBlocks: ContentBlock[] = [
        {
          id: "table-rich-trip",
          type: "table",
          rows: [
            [
              'Normal <strong>bold</strong> <em>italic</em> <a href="https://example.com">link</a><sup data-type="footnote-ref" data-note-id="note-table-1" data-note-text="Table footnote text."></sup>'
            ]
          ]
        }
      ];

      const html = blocksToEditorHtml(originalBlocks);
      expect(html).toContain("<strong>bold</strong>");
      expect(html).toContain("<em>italic</em>");
      expect(html).toContain('<a href="https://example.com">link</a>');
      expect(html).toContain('<sup data-type="footnote-ref" data-note-id="note-table-1" data-note-text="Table footnote text."></sup>');
      expect(html).not.toContain("&lt;strong&gt;");

      const editor = new Editor({
        extensions: editorExtensions,
        content: html
      });

      try {
        const parsedBlocks = editorJsonToContentBlocks(editor.getJSON(), originalBlocks);
        expect(parsedBlocks).toEqual(originalBlocks);
      } finally {
        editor.destroy();
      }
    });

    it("round-trips table cell textStyle formatting", () => {
      const originalBlocks: ContentBlock[] = [
        {
          id: "table-text-style-trip",
          type: "table",
          rows: [
            [
              '<span style="font-family: Noto Serif; font-size: 12pt; color: rgb(31, 78, 121); background-color: rgb(255, 242, 168)">Styled cell</span>'
            ]
          ]
        }
      ];

      const html = blocksToEditorHtml(originalBlocks);
      expect(html).toContain("font-family: Noto Serif");
      expect(html).toContain("font-size: 12pt");
      expect(html).toContain("color: rgb(31, 78, 121)");
      expect(html).toContain("background-color: rgb(255, 242, 168)");
      expect(html).not.toContain("&lt;span");

      const editor = new Editor({
        extensions: editorExtensions,
        content: html
      });

      try {
        const parsedBlocks = editorJsonToContentBlocks(editor.getJSON(), originalBlocks);
        expect(parsedBlocks).toEqual(originalBlocks);
      } finally {
        editor.destroy();
      }
    });

    it("round-trips table cell paragraph formatting", () => {
      const previousBlocks: ContentBlock[] = [
        {
          id: "table-paragraph-style-trip",
          type: "table",
          rows: [["Styled cell"]]
        }
      ];
      const blocks = editorJsonToContentBlocks(
        {
          type: "doc",
          content: [
            {
              type: "table",
              content: [
                {
                  type: "tableRow",
                  content: [
                    {
                      type: "tableCell",
                      content: [
                        {
                          type: "paragraph",
                          attrs: { textAlign: "center", lineHeight: "1.75", firstLineIndent: 2 },
                          content: [{ type: "text", text: "Styled cell" }]
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        },
        previousBlocks
      );

      const cell = (blocks[0] as Extract<ContentBlock, { type: "table" }>).rows[0][0];
      expect(cell).toContain("text-align: center");
      expect(cell).toContain("line-height: 1.75");
      expect(cell).toContain("text-indent: 2em");

      const html = blocksToEditorHtml(blocks);
      expect(html).toContain('<p style="text-indent: 2em; text-align: center; line-height: 1.75">Styled cell</p>');

      const editor = new Editor({ extensions: editorExtensions, content: html });
      try {
        const reparsed = editorJsonToContentBlocks(editor.getJSON(), blocks);
        expect((reparsed[0] as Extract<ContentBlock, { type: "table" }>).rows[0][0]).toBe(cell);
      } finally {
        editor.destroy();
      }
    });
  });
});
