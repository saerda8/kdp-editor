import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { Document, Packer, Paragraph, TextRun } from "docx";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { exportDocxBlob } from "../../src/export/docxExport";
import { importDocxHtml } from "../../src/import/docxImport";
import { importDocxBuffer } from "../../server/importDocx";
import type { ContentBlock } from "../../src/domain/types";

describe("importDocxHtml", () => {
  it("splits DOCX HTML headings into chapters and preserves rich paragraph HTML", () => {
    const result = importDocxHtml(
      `
        <h1>Chapter One</h1>
        <p>Hello <strong>reader</strong>.</p>
        <h2>Scene Break</h2>
        <blockquote><p>Quoted line</p></blockquote>
        <h1>Chapter Two</h1>
        <table><tr><td>A</td><td>B</td></tr></table>
      `,
      "draft.docx"
    );

    expect(result.chapters.map((chapter) => chapter.title)).toEqual(["Chapter One", "Chapter Two"]);
    expect(result.chapters[0].content[0]).toMatchObject({
      type: "paragraph",
      text: "Hello reader.",
      html: "Hello <strong>reader</strong>."
    });
    expect(result.chapters[0].content[1]).toMatchObject({ type: "heading", level: 2, text: "Scene Break" });
    expect(result.chapters[0].content[2]).toMatchObject({ type: "blockquote", text: "Quoted line" });
    expect(result.chapters[1].content[0]).toMatchObject({ type: "table", rows: [["A", "B"]] });
    expect(result.batch.sourceType).toBe("docx");
  });

  it("preserves DOCX paragraph and heading layout formatting", () => {
    const result = importDocxHtml(
      `
        <h1>Styled Chapter</h1>
        <h2 style="text-align: center; line-height: 1.8">Styled heading</h2>
        <p style="text-align: right; line-height: 1.5; text-indent: 2em">Styled <em>paragraph</em></p>
      `,
      "styled-layout.docx"
    );

    expect(result.chapters[0].content).toMatchObject([
      {
        type: "heading",
        level: 2,
        text: "Styled heading",
        textAlign: "center",
        lineHeight: "1.8"
      },
      {
        type: "paragraph",
        text: "Styled paragraph",
        html: "Styled <em>paragraph</em>",
        textAlign: "right",
        lineHeight: "1.5",
        firstLineIndent: 2
      }
    ]);
  });

  it("round trips exported paragraph layout through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Styled Chapter";
    book.chapters[0].content = [
      {
        id: "styled-heading",
        type: "heading",
        level: 2,
        text: "Styled heading",
        textAlign: "center",
        lineHeight: "1.8"
      },
      {
        id: "styled-paragraph",
        type: "paragraph",
        text: "Styled paragraph",
        textAlign: "right",
        lineHeight: "1.5",
        firstLineIndent: 2
      }
    ];

    const exportedZip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await exportedZip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "styled-round-trip.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Styled Chapter");

    expect(converted.html).toContain('<h2 style="text-align: center; line-height: 1.8">Styled heading</h2>');
    expect(converted.html).toContain(
      '<p data-kdp-paragraph="true" style="text-align: right; line-height: 1.5; text-indent: 2em">Styled paragraph</p>'
    );
    expect(chapter?.content).toMatchObject([
      { type: "heading", level: 2, text: "Styled heading", textAlign: "center", lineHeight: "1.8" },
      {
        type: "paragraph",
        text: "Styled paragraph",
        textAlign: "right",
        lineHeight: "1.5",
        firstLineIndent: 2
      }
    ]);
  });

  it("round trips level 4 headings through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Nested Headings";
    book.chapters[0].content = [
      { id: "heading-four", type: "heading", level: 4, text: "Quiet detail" },
      { id: "body", type: "paragraph", text: "Body text." }
    ];

    const exportedZip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await exportedZip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "heading-four-round-trip.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Nested Headings");

    expect(converted.html).toContain("<h4>Quiet detail</h4>");
    expect(chapter?.content).toMatchObject([
      { type: "heading", level: 4, text: "Quiet detail" },
      { type: "paragraph", text: "Body text." }
    ]);
  });

  it("keeps level 1 content headings inside their chapter during DOCX round trip", async () => {
    const book = createBlankBook();
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Main Chapter";
    book.chapters[0].content = [
      { id: "content-heading-one", type: "heading", level: 1, text: "Part inside chapter" },
      { id: "body", type: "paragraph", text: "Body text." }
    ];

    const exportedZip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await exportedZip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "heading-one-round-trip.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Main Chapter");

    expect(converted.html).toContain("data-kdp-content-heading=\"true\"");
    expect(result.chapters.map((candidate) => candidate.title)).not.toContain("Part inside chapter");
    expect(chapter?.content).toMatchObject([
      { type: "heading", level: 1, text: "Part inside chapter" },
      { type: "paragraph", text: "Body text." }
    ]);
  });

  it("does not import exported book metadata as a placeholder chapter", async () => {
    const book = createBlankBook();
    book.title = "Round Trip Book";
    book.author = "Author Name";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Main Chapter";
    book.chapters[0].content = [{ id: "body", type: "paragraph", text: "Body text." }];

    const exportedZip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await exportedZip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "metadata-round-trip.docx", converted.messages);

    expect(result.chapters.map((candidate) => candidate.title)).toEqual(["Main Chapter"]);
    expect(result.chapters[0].content).toMatchObject([{ type: "paragraph", text: "Body text." }]);
  });

  it("round trips exported rich run styling through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Styled Runs";
    book.chapters[0].content = [
      {
        id: "styled-runs",
        type: "paragraph",
        text: "Styled run and linked run",
        html:
          '<span style="font-family: Noto Serif; font-size: 18pt; color: #1f4e79; background-color: #fff2a8">Styled run</span> and ' +
          '<a href="https://example.com/styled"><span style="font-size: 14pt; color: #c1121f">linked run</span></a>'
      }
    ];

    const exportedZip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await exportedZip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "styled-runs.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Styled Runs");
    const paragraph = chapter?.content[0];

    expect(converted.html).toContain("font-family: Noto Serif");
    expect(converted.html).toContain("font-size: 18pt");
    expect(converted.html).toContain("color: #1F4E79");
    expect(converted.html).toContain("background-color: #FFF2A8");
    expect(converted.html).toContain('<a href="https://example.com/styled"><span style="font-size: 14pt; color: #C1121F">linked run</span></a>');
    if (paragraph?.type !== "paragraph") throw new Error("Expected imported paragraph");
    expect(paragraph.html).toContain("font-family: Noto Serif");
    expect(paragraph.html).toContain("font-size: 18pt");
    expect(paragraph.html).toContain("background-color:");
    expect(paragraph.html).toContain("linked run");
  });

  it("preserves native Word run highlights through the DOCX conversion server", async () => {
    const buffer = await Packer.toBuffer(
      new Document({
        sections: [
          {
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: "Native yellow", highlight: "yellow" }),
                  new TextRun(" and "),
                  new TextRun({ text: "native green", highlight: "green" })
                ]
              })
            ]
          }
        ]
      })
    );

    const converted = await importDocxBuffer(buffer);

    expect(converted.html).toContain(
      '<span style="background-color: #FFFF00">Native yellow</span>'
    );
    expect(converted.html).toContain('<span style="background-color: #00FF00">native green</span>');
  });

  it("round trips underline through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Underline";
    book.chapters[0].content = [
      {
        id: "underlined",
        type: "paragraph",
        text: "Underlined text",
        html: "<u>Underlined</u> text"
      }
    ];

    const exportedZip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await exportedZip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "underline.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Underline");

    expect(converted.html).toContain("<u>Underlined</u> text");
    expect(chapter?.content[0]).toMatchObject({
      type: "paragraph",
      text: "Underlined text",
      html: "<u>Underlined</u> text"
    });
  });

  it("round trips non-default ordered-list starts through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Numbered";
    book.chapters[0].content = [
      {
        id: "ordered-three",
        type: "ordered-list",
        start: 3,
        items: ["Third", "Fourth"]
      }
    ];

    const exportedZip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await exportedZip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "numbered.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Numbered");

    expect(converted.html).toMatch(/<ol\b[^>]*start="3"[^>]*><li>Third<\/li><li>Fourth<\/li><\/ol>/);
    expect(chapter?.content[0]).toMatchObject({
      type: "ordered-list",
      start: 3,
      items: ["Third", "Fourth"]
    });
  });

  it("round trips multi-paragraph list items through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Multi Paragraph List";
    book.chapters[0].content = [
      {
        id: "ordered-multi",
        type: "ordered-list",
        start: 3,
        items: ["Third first Third second", "Fourth"],
        htmlItems: ["<p>Third <strong>first</strong></p><p>Third second</p>", "Fourth"]
      },
      {
        id: "unordered-multi",
        type: "unordered-list",
        items: ["Bullet first Bullet second", "Next bullet"],
        htmlItems: ["<p>Bullet <em>first</em></p><p>Bullet second</p>", "Next bullet"]
      }
    ];

    const exportedZip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await exportedZip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "multi-paragraph-list.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Multi Paragraph List");

    expect(converted.messages.join(" ")).not.toContain("KdpList");
    expect(chapter?.content).toHaveLength(2);
    expect(chapter?.content[0]).toMatchObject({
      type: "ordered-list",
      start: 3,
      items: ["Third first Third second", "Fourth"],
      htmlItems: ["<p>Third <strong>first</strong></p><p>Third second</p>", "Fourth"]
    });
    expect(chapter?.content[1]).toMatchObject({
      type: "unordered-list",
      items: ["Bullet first Bullet second", "Next bullet"],
      htmlItems: ["<p>Bullet <em>first</em></p><p>Bullet second</p>", "Next bullet"]
    });
  });

  it("round trips structured blockquotes through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Quoted";
    book.chapters[0].content = [
      {
        id: "quote-round-trip",
        type: "blockquote",
        text: "First line\nSecond line",
        html:
          '<p style="text-align: right; line-height: 1.5">First <strong>line</strong></p>' +
          "<p>Second <em>line</em></p>"
      }
    ];

    const exportedZip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await exportedZip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "quote.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Quoted");

    expect(converted.messages.join(" ")).not.toContain("KdpBlockquote");
    expect(chapter?.content).toHaveLength(1);
    expect(chapter?.content[0]).toMatchObject({
      type: "blockquote",
      text: "First line\nSecond line",
      html:
        '<p style="text-align: right; line-height: 1.5">First <strong>line</strong></p>' +
        "<p>Second <em>line</em></p>"
    });
  });

  it("creates image assets for embedded data URL images", () => {
    const result = importDocxHtml('<h1>Images</h1><p>Before</p><img src="data:image/png;base64,abc" alt="Map" />', "art.docx");

    expect(result.assets).toHaveLength(1);
    expect(result.chapters[0].content[1]).toMatchObject({
      type: "image",
      assetId: result.assets[0].id,
      alt: "Map"
    });
  });

  it("round trips adjacent DOCX images with alt text, captions, and display widths", async () => {
    const book = createBlankBook();
    book.title = "Round Trip Images";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Image Chapter";
    book.assets = [
      { id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=", width: 600, height: 400 },
      { id: "asset-door", name: "door.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=", width: 300, height: 500 }
    ];
    book.chapters[0].content = [
      { id: "image-a", type: "image", assetId: "asset-map", alt: "Route map", caption: "Map caption", displayWidth: "small" },
      { id: "image-b", type: "image", assetId: "asset-door", alt: "Red door", caption: "Door caption", displayWidth: "full" }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const converted = await importDocxBuffer(buffer);
    const result = importDocxHtml(converted.html, "round-trip-images.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Image Chapter");

    expect(chapter?.content).toMatchObject([
      { type: "image", alt: "Route map", caption: "Map caption", displayWidth: "small" },
      { type: "image", alt: "Red door", caption: "Door caption", displayWidth: "full" }
    ]);
    expect(result.assets).toHaveLength(2);
    expect(result.assets).toMatchObject([
      { width: 600, height: 400 },
      { width: 300, height: 500 }
    ]);
    expect(result.assets.every((asset) => asset.dataUrl.startsWith("data:image/png;base64,"))).toBe(true);
  });

  it("preserves DOCX blockquote paragraph boundaries and rich inline HTML", () => {
    const result = importDocxHtml(
      `
        <h1>Quoted</h1>
        <blockquote>
          <p>First <strong>line</strong></p>
          <p style="text-align: right; line-height: 1.5">Second <em>line</em></p>
        </blockquote>
      `,
      "quotes.docx"
    );

    expect(result.chapters[0].content[0]).toMatchObject({
      type: "blockquote",
      text: "First line\nSecond line",
      html: '<p>First <strong>line</strong></p><p style="text-align: right; line-height: 1.5">Second <em>line</em></p>'
    });
  });

  it("preserves DOCX table header rows and rich cell HTML", () => {
    const result = importDocxHtml(
      `
        <h1>Tables</h1>
        <table>
          <thead>
            <tr><th>Name</th><th>Evidence</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Ada</strong></td>
              <td><a href="https://example.com/clue">Clue</a></td>
            </tr>
            <tr>
              <td>Lines</td>
              <td><p>First line</p><p>Second line</p></td>
            </tr>
            <tr>
              <td>Styled</td>
              <td><p style="text-align: center; line-height: 1.5">Styled cell</p></td>
            </tr>
          </tbody>
        </table>
      `,
      "tables.docx"
    );

    expect(result.chapters[0].content[0]).toMatchObject({
      type: "table",
      headerRow: true,
      rows: [
        ["Name", "Evidence"],
        ["<strong>Ada</strong>", '<a href="https://example.com/clue">Clue</a>'],
        ["Lines", "<p>First line</p><p>Second line</p>"],
        ["Styled", '<p style="text-align: center; line-height: 1.5">Styled cell</p>']
      ]
    });
  });

  it("round trips DOCX table headers without adding content-level bold marks", async () => {
    const book = createBlankBook();
    book.title = "Round Trip Table";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Table Chapter";
    book.chapters[0].content = [
      {
        id: "table",
        type: "table",
        headerRow: true,
        rows: [
          ["Name", "<em>Evidence</em>"],
          ["Ada", "<p>First <strong>line</strong></p><p>Second line</p>"]
        ]
      }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const converted = await importDocxBuffer(buffer);
    const result = importDocxHtml(converted.html, "round-trip-table.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Table Chapter");

    expect(chapter?.content[0]).toEqual(
      expect.objectContaining({
        type: "table",
        headerRow: true,
        rows: [
          ["Name", "<em>Evidence</em>"],
          ["Ada", "<p>First <strong>line</strong></p><p>Second line</p>"]
        ]
      })
    );
  });

  it("imports DOCX footnotes in paragraphs and table cells", () => {
    const result = importDocxHtml(
      `
        <h1>Notes</h1>
        <p>Sentence<sup><a href="#footnote-1" id="footnote-ref-1">1</a></sup>.</p>
        <table>
          <tr>
            <td>Cell<sup><a href="#endnote-2" id="endnote-ref-2">2</a></sup></td>
          </tr>
        </table>
        <ol>
          <li id="footnote-1"><p>Footnote body.</p></li>
          <li id="endnote-2"><p>Endnote body.</p></li>
        </ol>
      `,
      "notes.docx"
    );

    expect(result.chapters[0].content).toHaveLength(2);
    expect(result.chapters[0].content[0]).toMatchObject({
      type: "paragraph",
      text: "Sentence.",
      notes: [{ id: "footnote-1", kind: "footnote", text: "Footnote body." }]
    });
    const paragraph = result.chapters[0].content[0];
    if (paragraph.type !== "paragraph") throw new Error("Expected paragraph");
    expect(paragraph.html).toContain('data-type="footnote-ref"');
    expect(paragraph.html).toContain('data-note-id="footnote-1"');
    expect(paragraph.html).toContain('data-note-text="Footnote body."');

    expect(result.chapters[0].content[1]).toMatchObject({
      type: "table",
      rows: [[expect.stringContaining('data-note-id="endnote-2"')]]
    });
    const table = result.chapters[0].content[1];
    if (table.type !== "table") throw new Error("Expected table");
    expect(table.rows[0][0]).toContain('data-note-kind="endnote"');
    expect(table.rows[0][0]).toContain('data-note-text="Endnote body."');
  });

  it("round trips DOCX footnote and endnote semantics through the conversion server", async () => {
    const book = createBlankBook();
    book.title = "Round Trip Notes";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Notes Chapter";
    book.chapters[0].content = [
      {
        id: "paragraph",
        type: "paragraph",
        text: "First sentence and second sentence.",
        html:
          'First sentence<sup data-type="footnote-ref" data-note-id="note-foot"></sup> and second sentence' +
          '<sup data-type="footnote-ref" data-note-id="note-end" data-note-kind="endnote"></sup>.',
        notes: [
          { id: "note-foot", kind: "footnote", text: "Footnote line one.\nFootnote line two." },
          { id: "note-end", kind: "endnote", text: "Endnote body." }
        ]
      }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const converted = await importDocxBuffer(buffer);
    const result = importDocxHtml(converted.html, "round-trip-notes.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Notes Chapter");

    expect(chapter?.content).toHaveLength(1);
    expect(chapter?.content[0]).toMatchObject({
      type: "paragraph",
      text: "First sentence and second sentence.",
      notes: [
        { kind: "footnote", text: "Footnote line one.\nFootnote line two." },
        { kind: "endnote", text: "Endnote body." }
      ]
    });
    const paragraph = chapter?.content[0];
    if (paragraph?.type !== "paragraph") throw new Error("Expected paragraph");
    expect(paragraph.html).toContain('data-type="footnote-ref"');
    expect(paragraph.html).toContain('data-note-kind="endnote"');
  });

  it("preserves DOCX endnote kind on paragraph notes", () => {
    const result = importDocxHtml(
      `
        <h1>Endnotes</h1>
        <p>Sentence<sup><a href="#endnote-1" id="endnote-ref-1">1</a></sup>.</p>
        <ol>
          <li id="endnote-1"><p>Endnote body.</p></li>
        </ol>
      `,
      "endnotes.docx"
    );

    expect(result.chapters[0].content[0]).toMatchObject({
      type: "paragraph",
      text: "Sentence.",
      notes: [{ id: "endnote-1", kind: "endnote", text: "Endnote body." }]
    });
    const paragraph = result.chapters[0].content[0];
    if (paragraph.type !== "paragraph") throw new Error("Expected paragraph");
    expect(paragraph.html).toContain('data-note-id="endnote-1"');
    expect(paragraph.html).toContain('data-note-kind="endnote"');
    expect(paragraph.html).toContain('data-note-text="Endnote body."');
  });

  it("imports DOCX paragraph markers as publishing break blocks", () => {
    const result = importDocxHtml(
      `
        <h1>Breaks</h1>
        <p>---</p>
        <p style="text-align: center;">* * *</p>
        <p style="text-align: center;">❧</p>
      `,
      "breaks.docx"
    );

    expect(result.chapters[0].content).toMatchObject([
      { type: "divider" },
      { type: "scene-break", marker: "* * *" },
      { type: "ornamental-break", ornament: "❧" }
    ]);
  });

  it("splits paragraph content around DOCX page break markers", () => {
    const result = importDocxHtml(
      `<h1>Page Break</h1><p><strong>Before</strong><span data-kdp-page-break="true"></span><em>After</em></p>`,
      "page-break.docx"
    );

    expect(result.chapters[0].content).toMatchObject([
      { type: "paragraph", text: "Before", html: "<strong>Before</strong>" },
      { type: "page-break" },
      { type: "paragraph", text: "After", html: "<em>After</em>" }
    ]);
  });

  it("round trips exported DOCX publishing break blocks through Mammoth HTML", async () => {
    const book = createBlankBook();
    book.title = "Round Trip Breaks";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Break Chapter";
    book.chapters[0].content = [
      { id: "before", type: "paragraph", text: "Before breaks." },
      { id: "divider", type: "divider" },
      { id: "page-break", type: "page-break" },
      { id: "scene", type: "scene-break", marker: "* * *" },
      { id: "ornament", type: "ornamental-break", ornament: "\u2767" },
      { id: "after", type: "paragraph", text: "After breaks." }
    ] as ContentBlock[];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const converted = await importDocxBuffer(buffer);
    const result = importDocxHtml(converted.html, "round-trip-breaks.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Break Chapter");

    expect(converted.html).toContain("---");
    expect(converted.html).toContain("* * *");
    expect(converted.html).toContain("\u2767");
    expect(chapter?.content).toMatchObject([
      { type: "paragraph", text: "Before breaks." },
      { type: "divider" },
      { type: "page-break" },
      { type: "scene-break", marker: "* * *" },
      { type: "ornamental-break", ornament: "\u2767" },
      { type: "paragraph", text: "After breaks." }
    ]);
  });

  it("round trips custom DOCX scene and ornamental break markers", async () => {
    const book = createBlankBook();
    book.title = "Custom Breaks";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Custom Break Chapter";
    book.chapters[0].content = [
      { id: "scene", type: "scene-break", marker: "~ ~ ~" },
      { id: "ornament", type: "ornamental-break", ornament: "\u2726" }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const converted = await importDocxBuffer(buffer);
    const result = importDocxHtml(converted.html, "custom-breaks.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Custom Break Chapter");

    expect(chapter?.content).toMatchObject([
      { type: "scene-break", marker: "~ ~ ~" },
      { type: "ornamental-break", ornament: "\u2726" }
    ]);
  });

  it("keeps break-like ordinary paragraphs distinct from publishing break blocks", async () => {
    const book = createBlankBook();
    book.title = "Literal Break Text";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Literal Break Chapter";
    book.chapters[0].content = [
      { id: "literal-divider", type: "paragraph", text: "---" },
      { id: "literal-scene", type: "paragraph", text: "* * *" },
      { id: "literal-ornament", type: "paragraph", text: "\u2767" },
      { id: "divider", type: "divider" },
      { id: "scene", type: "scene-break", marker: "* * *" },
      { id: "ornament", type: "ornamental-break", ornament: "\u2767" }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const converted = await importDocxBuffer(await zip.generateAsync({ type: "nodebuffer" }));
    const result = importDocxHtml(converted.html, "literal-break-text.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Literal Break Chapter");

    expect(chapter?.content).toMatchObject([
      { type: "paragraph", text: "---" },
      { type: "paragraph", text: "* * *" },
      { type: "paragraph", text: "\u2767" },
      { type: "divider" },
      { type: "scene-break", marker: "* * *" },
      { type: "ornamental-break", ornament: "\u2767" }
    ]);
  });

  it("round trips structured Verse blocks through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.title = "Round Trip Verse";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Verse Chapter";
    book.chapters[0].content = [
      {
        id: "verse",
        type: "verse",
        text: "First line\nSecond line",
        html: '<p style="text-align: center; line-height: 1.8"><em>First line</em></p><p><strong>Second line</strong></p>'
      }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const converted = await importDocxBuffer(buffer);
    const result = importDocxHtml(converted.html, "round-trip-verse.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Verse Chapter");

    expect(chapter?.content).toHaveLength(1);
    expect(chapter?.content[0]).toMatchObject({
      type: "verse",
      text: "First line\nSecond line"
    });
    const verse = chapter?.content[0];
    if (verse?.type !== "verse") throw new Error("Expected Verse block");
    expect(verse.html).toContain('<p style="text-align: center; line-height: 1.8">');
    expect(verse.html).toContain("<em>First line</em>");
    expect(verse.html).toContain("<strong>Second line</strong>");
  });

  it("keeps adjacent Verse blocks separate through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.title = "Adjacent Verses";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Verse Chapter";
    book.chapters[0].content = [
      { id: "verse-a", type: "verse", text: "First poem", html: "<p>First poem</p>" },
      { id: "verse-b", type: "verse", text: "Second poem", html: "<p>Second poem</p>" }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const converted = await importDocxBuffer(buffer);
    const result = importDocxHtml(converted.html, "adjacent-verses.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Verse Chapter");

    expect(chapter?.content).toMatchObject([
      { type: "verse", text: "First poem" },
      { type: "verse", text: "Second poem" }
    ]);
  });

  it("round trips adjacent Written Note blocks through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.title = "Round Trip Notes";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Note Chapter";
    book.chapters[0].content = [
      {
        id: "note-a",
        type: "written-note",
        title: "Private Title",
        titleHtml: "<em>Private</em> Title",
        titleTextAlign: "center",
        titleLineHeight: "1.5",
        text: "First paragraph\nSecond paragraph",
        html: '<p style="text-align: right; line-height: 1.5"><em>First paragraph</em></p><p><strong>Second paragraph</strong></p>'
      },
      {
        id: "note-b",
        type: "written-note",
        text: "Untitled note",
        html: "<p>Untitled note</p>"
      }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const converted = await importDocxBuffer(buffer);
    const result = importDocxHtml(converted.html, "round-trip-notes.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Note Chapter");

    expect(chapter?.content).toMatchObject([
      {
        type: "written-note",
        title: "Private Title",
        titleTextAlign: "center",
        titleLineHeight: "1.5",
        text: "First paragraph\nSecond paragraph"
      },
      { type: "written-note", text: "Untitled note" }
    ]);
    const firstNote = chapter?.content[0];
    if (firstNote?.type !== "written-note") throw new Error("Expected Written Note block");
    expect(firstNote.titleHtml).toContain("<em>Private</em>");
    expect(firstNote.html).toContain('<p style="text-align: right; line-height: 1.5">');
    expect(firstNote.html).toContain("<em>First paragraph</em>");
    expect(firstNote.html).toContain("<strong>Second paragraph</strong>");
  });

  it("round trips adjacent Text Message blocks through the DOCX conversion server", async () => {
    const book = createBlankBook();
    book.title = "Round Trip Messages";
    book.author = "";
    book.frontMatter = book.frontMatter.map((item) => ({ ...item, includeInExport: false }));
    book.chapters[0].title = "Message Chapter";
    book.chapters[0].content = [
      {
        id: "messages-a",
        type: "text-message",
        entries: [
          { id: "msg-a", sender: "Alex", direction: "incoming", text: "Are you there?" },
          { id: "msg-b", sender: "Morgan", direction: "outgoing", text: "Yes.\nOn my way." }
        ]
      },
      {
        id: "messages-b",
        type: "text-message",
        entries: [{ id: "msg-c", sender: "Sam", direction: "incoming", text: "Wait outside." }]
      }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    const converted = await importDocxBuffer(buffer);
    const result = importDocxHtml(converted.html, "round-trip-messages.docx", converted.messages);
    const chapter = result.chapters.find((candidate) => candidate.title === "Message Chapter");

    expect(chapter?.content).toMatchObject([
      {
        type: "text-message",
        entries: [
          { sender: "Alex", direction: "incoming", text: "Are you there?" },
          { sender: "Morgan", direction: "outgoing", text: "Yes.\nOn my way." }
        ]
      },
      {
        type: "text-message",
        entries: [{ sender: "Sam", direction: "incoming", text: "Wait outside." }]
      }
    ]);
  });

  it("sanitizes unsafe DOCX rich HTML during import", () => {
    const result = importDocxHtml(
      `
        <h1>Unsafe</h1>
        <p>Bad <a href="java&#10;script:alert(1)" onclick="evil()">link</a> <strong onmouseover="evil()">bold</strong><script>alert(1)</script></p>
        <table><tr><td><a href="javascript:alert(1)">cell</a></td></tr></table>
      `,
      "unsafe.docx"
    );

    const paragraph = result.chapters[0].content[0];
    if (paragraph.type !== "paragraph") throw new Error("Expected paragraph");
    expect(paragraph.html).toContain("<a>link</a>");
    expect(paragraph.html).toContain("<strong>bold</strong>");
    expect(paragraph.html).not.toContain("javascript");
    expect(paragraph.html).not.toContain("onclick");
    expect(paragraph.html).not.toContain("onmouseover");
    expect(paragraph.html).not.toContain("script");

    const table = result.chapters[0].content[1];
    if (table.type !== "table") throw new Error("Expected table");
    expect(table.rows[0][0]).toBe("<a>cell</a>");
  });

  it("keeps DOCX converter messages in the import diagnostics", () => {
    const result = importDocxHtml("<h1>Chapter</h1><p>Body text</p>", "draft.docx", [
      "Unrecognized paragraph style: Mystery"
    ]);

    expect(result.batch.diagnostics?.summary).toMatchObject({
      chapterCount: 1,
      imageCount: 0,
      tableCount: 0
    });
    expect(result.batch.diagnostics?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "converter-1",
          severity: "warning",
          type: "converter-message",
          message: "Unrecognized paragraph style: Mystery"
        })
      ])
    );
  });
});
