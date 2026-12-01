import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { Table } from "docx";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { blockToParagraphs, exportDocxBlob, htmlToDocxRuns } from "../../src/export/docxExport";
import type { ContentBlock } from "../../src/domain/types";

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function paragraphContaining(xml: string, text: string) {
  const escapedText = escapeRegExp(text);
  const paragraphs = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];
  const paragraph = paragraphs.find((item) => new RegExp(`<w:t\\b[^>]*>${escapedText}</w:t>`).test(item));
  expect(paragraph, `Expected DOCX paragraph containing "${text}"`).toBeDefined();
  return paragraph ?? "";
}

function expectIndent(paragraphXml: string, left: number, right: number) {
  expect(paragraphXml).toMatch(new RegExp(`<w:ind\\b[^>]*w:left="${left}"[^>]*w:right="${right}"`));
}

function firstImageWidth(documentXml: string) {
  const match = documentXml.match(/<wp:extent cx="(\d+)"/);
  expect(match, "Expected DOCX image extent").not.toBeNull();
  return Number(match?.[1] ?? 0);
}

describe("docxExport", () => {
  it("creates DOCX runs for rich inline HTML", () => {
    const runs = htmlToDocxRuns('A <strong>bold</strong> <a href="https://example.com">link</a>');

    expect(runs.length).toBeGreaterThan(2);
  });

  it("preserves font, size, color, and highlight in rich DOCX runs and links", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "rich-run-styles",
        type: "paragraph",
        text: "Styled run and linked run",
        html:
          '<span style="font-family: Noto Serif; font-size: 18pt; color: #1f4e79; background-color: #fff2a8">Styled run</span> and ' +
          '<a href="https://example.com/styled"><span style="font-size: 14pt; color: #c1121f; background-color: gold">linked run</span></a>'
      }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
    const relationshipsXml = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";
    const paragraph = paragraphContaining(documentXml, "Styled run");

    expect(paragraph).toContain('w:ascii="Noto Serif"');
    expect(paragraph).toContain('<w:sz w:val="36"/>');
    expect(paragraph).toContain('<w:color w:val="1F4E79"/>');
    expect(paragraph).toContain('w:fill="FFF2A8"');
    expect(paragraph).toContain('<w:sz w:val="28"/>');
    expect(paragraph).toContain('<w:color w:val="C1121F"/>');
    expect(paragraph).toContain('w:fill="FFD700"');
    expect(paragraph).toContain('<w:rStyle w:val="Hyperlink"/>');
    expect(relationshipsXml).toContain("https://example.com/styled");
  });

  it("does not create DOCX hyperlinks for unsafe rich inline links", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "unsafe-rich",
        type: "paragraph",
        text: "Bad link and safe",
        html:
          'Bad <a href="java\nscript:alert(1)"><span style="color: #c1121f"><strong>link</strong></span></a> and ' +
          '<a href="https://safe.example/path">safe</a>'
      }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
    const relsXml = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";

    expect(documentXml).toContain("link");
    expect(documentXml).toContain("safe");
    expect(paragraphContaining(documentXml, "link")).toContain('<w:color w:val="C1121F"/>');
    expect(paragraphContaining(documentXml, "link")).toContain("<w:b/>");
    expect(relsXml).toContain("https://safe.example/path");
    expect(relsXml).not.toContain("javascript");
    expect(relsXml).not.toContain("alert(1)");
  });

  it("does not include chapter planning metadata in manuscript DOCX XML", async () => {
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

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = await zip.file("word/document.xml")?.async("string");

    expect(documentXml).toContain("Manuscript text");
    expect(documentXml).not.toContain("Private planning synopsis");
    expect(documentXml).not.toContain("Hidden POV");
    expect(documentXml).not.toContain("Private board note");
  });

  it("does not export dirty scalar chapters as empty DOCX headings", async () => {
    const book = createBlankBook();
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters = ["dirty"] as never;

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

    expect(documentXml).not.toContain('<w:pStyle w:val="Heading1"/>');
  });

  it("does not crash on dirty top-level collections and block fields", async () => {
    const book = createBlankBook();
    book.title = null as never;
    book.author = null as never;
    book.frontMatter = [null, { id: null, title: null, includeInExport: true, content: null }] as never;
    book.chapters = [
      null,
      {
        id: null,
        title: null,
        content: [
          "dirty-block",
          { id: "list-dirty", type: "unordered-list", items: null, htmlItems: null },
          { id: "table-dirty", type: "table", rows: null },
          { id: "image-dirty", type: "image", assetId: "asset-1", alt: 123, caption: null },
          { id: "paragraph-dirty", type: "paragraph", text: null, html: null, notes: [null] }
        ]
      }
    ] as never;
    book.assets = null as never;

    await expect(exportDocxBlob(book)).resolves.toBeInstanceOf(Blob);
  });

  it("drops non-positive first-line paragraph indents before DOCX export", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "bad-indent", type: "paragraph", text: "Bad indent", firstLineIndent: -2 } as ContentBlock
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

    expect(paragraphContaining(documentXml, "Bad indent")).not.toContain("w:firstLine");
  });

  it("embeds assetized images instead of falling back to placeholder text", async () => {
    const book = createBlankBook();
    book.assets = [
      { id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=", width: 120, height: 80 }
    ];
    book.chapters[0].content = [{ id: "img1", type: "image", assetId: "asset-map", alt: "Map", caption: "Route map" }];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = await zip.file("word/document.xml")?.async("string");

    expect(documentXml).toContain("<w:drawing>");
    expect(documentXml).not.toContain("[Image: Map]");
  });

  it("falls back to placeholder text for invalid DOCX image data", async () => {
    const book = createBlankBook();
    book.assets = [
      { id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,%%%", width: 120, height: 80 }
    ];
    book.chapters[0].content = [{ id: "img1", type: "image", assetId: "asset-map", alt: "Map" }];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

    expect(documentXml).not.toContain("<w:drawing>");
    expect(documentXml).toContain("[Image: Map]");
  });

  it("exports image captions as visible text in DOCX", async () => {
    const book = createBlankBook();
    book.assets = [
      { id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=", width: 120, height: 80 }
    ];
    book.chapters[0].content = [
      { id: "img1", type: "image", assetId: "asset-map", alt: "Map", caption: "Route map" } as ContentBlock
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

    expect(documentXml).toContain("<w:drawing>");
    expect(paragraphContaining(documentXml, "Route map")).toContain("<w:i/>");
  });

  it("uses display width when sizing images in DOCX", async () => {
    const imageXmlFor = async (displayWidth: "small" | "full") => {
      const book = createBlankBook();
      book.assets = [
        { id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=", width: 600, height: 400 }
      ];
      book.chapters[0].content = [
        { id: "img1", type: "image", assetId: "asset-map", alt: "Map", displayWidth } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      return (await zip.file("word/document.xml")?.async("string")) ?? "";
    };

    const smallWidth = firstImageWidth(await imageXmlFor("small"));
    const fullWidth = firstImageWidth(await imageXmlFor("full"));

    expect(smallWidth).toBeLessThan(fullWidth);
  });

  it("drops unsafe image display widths from DOCX style ids", async () => {
    const book = createBlankBook();
    book.assets = [
      { id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=", width: 600, height: 400 }
    ];
    book.chapters[0].content = [
      { id: "img1", type: "image", assetId: "asset-map", alt: "Map", displayWidth: 'small" onclick="steal' as never } as ContentBlock
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const stylesXml = (await zip.file("word/styles.xml")?.async("string")) ?? "";

    expect(stylesXml).not.toContain("onclick");
    expect(stylesXml).toMatch(/KdpImageAsset_img1_[^"]+_auto_600x400/);
  });

  it("exports included front matter before manuscript chapters", async () => {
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

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

    expect(documentXml).toContain("Opening Title Page");
    expect(documentXml).toContain("Front title body");
    expect(documentXml).toContain("Reader Contents");
    expect(documentXml).toContain("Front TOC body");
    expect(documentXml).not.toContain("Hidden Copyright");
    expect(documentXml).not.toContain("Hidden copyright body");
    expect(documentXml.indexOf("Opening Title Page")).toBeLessThan(documentXml.indexOf("First Chapter"));
    expect(documentXml.indexOf("Reader Contents")).toBeLessThan(documentXml.indexOf("First Chapter"));
  });

  it("exports native ordered and unordered lists with starts and multi-paragraph items", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "ordered-three",
        type: "ordered-list",
        start: 3,
        items: ["Third first Third second", "Fourth"],
        htmlItems: ["<p>Third <strong>first</strong></p><p>Third second</p>", "Fourth"]
      },
      {
        id: "bullet-one",
        type: "unordered-list",
        items: ["Bullet item"],
        htmlItems: ["Bullet <em>item</em>"]
      }
    ];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
    const numberingXml = (await zip.file("word/numbering.xml")?.async("string")) ?? "";

    expect(documentXml.match(/<w:numPr>/g)).toHaveLength(3);
    expect(documentXml).toContain("Third ");
    expect(documentXml).toContain("Third second");
    expect(documentXml).toContain("Fourth");
    expect(documentXml).toContain("Bullet ");
    expect(numberingXml).toContain('<w:numFmt w:val="decimal"/>');
    expect(numberingXml).toContain('<w:start w:val="3"/>');
    expect(numberingXml).toContain('<w:numFmt w:val="bullet"/>');
  });

  it("drops non-positive ordered-list starts before DOCX numbering export", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "bad-start", type: "ordered-list", start: 0, items: ["Zero"] } as ContentBlock];

    const zip = await JSZip.loadAsync(await exportDocxBlob(book));
    const numberingXml = (await zip.file("word/numbering.xml")?.async("string")) ?? "";

    expect(numberingXml).not.toContain('<w:start w:val="0"/>');
  });

  describe("table block export", () => {
    const emptyAssets: never[] = [];

    it("converts a table block into a Table object", () => {
      const block: ContentBlock = {
        id: "t1",
        type: "table",
        rows: [
          ["A", "B"],
          ["C", "D"],
        ],
      };

      const result = blockToParagraphs(block, emptyAssets);

      expect(result.length).toBe(1);
      expect(result[0]).toBeInstanceOf(Table);
    });

    it("writes table rows and cell text into DOCX XML", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [{
        id: "t2",
        type: "table",
        rows: [["Cell 1", "Cell 2"]],
      }];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = await zip.file("word/document.xml")?.async("string");

      expect(documentXml).toContain("<w:tbl>");
      expect(documentXml).toMatch(/<w:t\b[^>]*>Cell 1<\/w:t>/);
      expect(documentXml).toMatch(/<w:t\b[^>]*>Cell 2<\/w:t>/);
    });

    it("marks header-row table rows with Word table header semantics", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [{
        id: "t-header",
        type: "table",
        headerRow: true,
        rows: [
          ["Name", "Role"],
          ["Ada", "Author"]
        ],
      }];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = await zip.file("word/document.xml")?.async("string");
      const stylesXml = await zip.file("word/styles.xml")?.async("string");

      expect(documentXml).toContain("<w:tblHeader");
      expect(documentXml).toMatch(/<w:tblHeader\/>[\s\S]*<w:t\b[^>]*>Name<\/w:t>/);
      expect(documentXml).toMatch(/<w:rStyle w:val="KdpTableHeader"\/>[\s\S]*<w:t\b[^>]*>Role<\/w:t>/);
      expect(stylesXml).toMatch(/<w:style[^>]*w:styleId="KdpTableHeader"[\s\S]*?<w:b\/>[\s\S]*?<\/w:style>/);
    });

    it("preserves rich inline HTML inside table cells", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [{
        id: "t-rich",
        type: "table",
        rows: [['A <strong>bold</strong> <em>italic</em> <a href="https://example.com/cell">link</a>']],
      }];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
      const relationshipsXml = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";

      expect(paragraphContaining(documentXml, "bold")).toContain("<w:b/>");
      expect(paragraphContaining(documentXml, "italic")).toContain("<w:i/>");
      expect(documentXml).toContain("link");
      expect(relationshipsXml).toContain("https://example.com/cell");
      expect(documentXml).not.toContain("&lt;strong&gt;");
    });

    it("keeps rich header cells bold across multiple paragraphs", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "t-rich-header",
          type: "table",
          headerRow: true,
          rows: [["<p>Primary <em>name</em></p><p>Secondary label</p>"]]
        }
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
      const stylesXml = (await zip.file("word/styles.xml")?.async("string")) ?? "";
      const cellXml = documentXml.match(/<w:tc>[\s\S]*?<\/w:tc>/)?.[0] ?? "";
      const paragraphs = cellXml.match(/<w:p>[\s\S]*?<\/w:p>/g) ?? [];

      expect(paragraphs).toHaveLength(2);
      expect(paragraphs[0]).toMatch(/<w:rStyle w:val="KdpTableHeader"\/>[\s\S]*<w:t\b[^>]*>Primary <\/w:t>/);
      expect(paragraphs[0]).toMatch(/<w:rStyle w:val="KdpTableHeader"\/>[\s\S]*<w:i\/>[\s\S]*<w:t\b[^>]*>name<\/w:t>/);
      expect(paragraphs[1]).toMatch(/<w:rStyle w:val="KdpTableHeader"\/>[\s\S]*<w:t\b[^>]*>Secondary label<\/w:t>/);
      expect(stylesXml).toMatch(/<w:style[^>]*w:styleId="KdpTableHeader"[\s\S]*?<w:b\/>[\s\S]*?<\/w:style>/);
    });

    it("preserves multiple rich paragraphs inside table cells", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "t-multi-paragraph",
          type: "table",
          rows: [["<p>First <strong>line</strong></p><p>Second <em>line</em></p>"]]
        }
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
      const cellXml = documentXml.match(/<w:tc>[\s\S]*?<\/w:tc>/)?.[0] ?? "";

      expect(cellXml.match(/<w:p>/g)).toHaveLength(2);
      expect(cellXml).toMatch(/<w:b\/>[\s\S]*<w:t\b[^>]*>line<\/w:t>/);
      expect(cellXml).toMatch(/<w:i\/>[\s\S]*<w:t\b[^>]*>line<\/w:t>/);
    });

    it("handles empty table rows gracefully", () => {
      const block: ContentBlock = {
        id: "t3",
        type: "table",
        rows: [],
      };

      const result = blockToParagraphs(block, emptyAssets);

      // Empty tables produce a placeholder empty paragraph rather than crashing
      expect(result.length).toBe(1);
      expect(result[0]).not.toBeInstanceOf(Table);
    });

    it("handles single-cell table", () => {
      const block: ContentBlock = {
        id: "t4",
        type: "table",
        rows: [["Single cell"]],
      };

      const result = blockToParagraphs(block, emptyAssets);

      expect(result.length).toBe(1);
      expect(result[0]).toBeInstanceOf(Table);
    });

    it("keeps heading block unchanged", () => {
      const block: ContentBlock = {
        id: "h1",
        type: "heading",
        level: 1,
        text: "Title",
      };

      const result = blockToParagraphs(block, emptyAssets);

      expect(result.length).toBe(1);
      expect(result[0]).not.toBeInstanceOf(Table);
    });

    it("keeps paragraph block unchanged", () => {
      const block: ContentBlock = {
        id: "p1",
        type: "paragraph",
        text: "Hello world",
      };

      const result = blockToParagraphs(block, emptyAssets);

      expect(result.length).toBe(1);
      expect(result[0]).not.toBeInstanceOf(Table);
    });
  });

  describe("semantic typesetting blocks", () => {
    const emptyAssets: never[] = [];

    it("includes visible scene marker paragraph for scene-break", () => {
      const block = { id: "sb1", type: "scene-break" } as ContentBlock;

      const result = blockToParagraphs(block, emptyAssets);

      expect(result.length).toBeGreaterThanOrEqual(1);
      expect(result[0]).not.toBeInstanceOf(Table);
    });

    it("exports multiline blockquotes as indented rich paragraphs", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "q1",
          type: "blockquote",
          text: "First line\nSecond line",
          html: "First <strong>line</strong><br />Second <em>line</em>"
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
      const firstLine = paragraphContaining(documentXml, "First ");
      const secondLine = paragraphContaining(documentXml, "Second ");

      expect(firstLine).toContain("<w:b/>");
      expectIndent(firstLine, 720, 720);
      expect(secondLine).toContain("<w:i/>");
      expectIndent(secondLine, 720, 720);
    });

    it("exports legacy blockquote paragraph HTML as separate rich paragraphs", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "q1",
          type: "blockquote",
          text: "First line Second line",
          html: "<p>First <strong>line</strong></p><p>Second <em>line</em></p>"
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

      const allParagraphs = documentXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [];
      expect(allParagraphs.length).toBeGreaterThanOrEqual(2);

      const firstPara = allParagraphs.find((p) => p.includes("First "));
      const secondPara = allParagraphs.find((p) => p.includes("Second "));
      expect(firstPara, "Expected a w:p containing 'First '").toBeDefined();
      expect(secondPara, "Expected a w:p containing 'Second '").toBeDefined();
      expect(firstPara).not.toEqual(secondPara);

      expect(firstPara).toContain("<w:b/>");
      expectIndent(firstPara ?? "", 720, 720);
      expect(secondPara).toContain("<w:i/>");
      expectIndent(secondPara ?? "", 720, 720);
    });

    it("includes visible scene marker with custom marker", () => {
      const block = { id: "sb2", type: "scene-break", marker: "###" } as ContentBlock;

      const result = blockToParagraphs(block, emptyAssets);

      expect(result.length).toBeGreaterThanOrEqual(1);
    });

    it("includes ornament paragraph for ornamental-break", () => {
      const block = { id: "ob1", type: "ornamental-break", ornament: "❧" } as ContentBlock;

      const result = blockToParagraphs(block, emptyAssets);

      expect(result.length).toBeGreaterThanOrEqual(1);
      expect(result[0]).not.toBeInstanceOf(Table);
    });

    it("preserves verse lines as separate paragraphs", () => {
      const block = {
        id: "v1",
        type: "verse",
        text: "Roses are red\nViolets are blue",
      } as ContentBlock;

      const result = blockToParagraphs(block, emptyAssets);

      expect(result.length).toBe(2);
      expect(result[0]).not.toBeInstanceOf(Table);
      expect(result[1]).not.toBeInstanceOf(Table);
    });

    it("preserves structured rich verse lines as separate paragraphs", () => {
      const block = {
        id: "v-rich-lines",
        type: "verse",
        text: "Roses are red\nViolets are blue",
        html: '<p style="text-align: center"><em>Roses are red</em></p><p>Violets are blue</p>'
      } as ContentBlock;

      const result = blockToParagraphs(block, emptyAssets);

      expect(result).toHaveLength(2);
      expect(result[0]).not.toBeInstanceOf(Table);
      expect(result[1]).not.toBeInstanceOf(Table);
    });

    it("preserves structured verse paragraph formatting", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "v-styled-lines",
          type: "verse",
          text: "Styled verse",
          html: '<p style="text-align: center; line-height: 1.8; text-indent: 2em"><em>Styled verse</em></p>'
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
      const paragraph = paragraphContaining(documentXml, "Styled verse");

      expect(paragraph).toContain('<w:jc w:val="center"/>');
      expect(paragraph).toContain('w:line="432"');
      expect(paragraph).toContain('w:left="720"');
      expect(paragraph).toContain('w:firstLine="720"');
      expect(paragraph).toContain("<w:i/>");
    });

    it("preserves paragraph formatting across structured container blocks", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "styled-quote",
          type: "blockquote",
          text: "Styled quote",
          html: '<p style="text-align: right; line-height: 1.5; text-indent: 1em">Styled quote</p>'
        },
        {
          id: "styled-list",
          type: "ordered-list",
          items: ["Styled list"],
          htmlItems: ['<p style="text-align: center; line-height: 1.25">Styled list</p>']
        },
        {
          id: "styled-table",
          type: "table",
          rows: [['<p style="text-align: right; line-height: 2">Styled cell</p>']]
        },
        {
          id: "styled-note",
          type: "written-note",
          text: "Styled note",
          html: '<p style="text-align: center; line-height: 1.5">Styled note</p>'
        }
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
      const quote = paragraphContaining(documentXml, "Styled quote");
      const list = paragraphContaining(documentXml, "Styled list");
      const cell = paragraphContaining(documentXml, "Styled cell");
      const note = paragraphContaining(documentXml, "Styled note");

      expect(quote).toContain('<w:jc w:val="right"/>');
      expect(quote).toContain('w:line="360"');
      expect(quote).toContain('w:firstLine="360"');
      expectIndent(quote, 720, 720);
      expect(list).toContain('<w:jc w:val="center"/>');
      expect(list).toContain('w:line="300"');
      expect(list).toContain("<w:numPr>");
      expect(cell).toContain('<w:jc w:val="right"/>');
      expect(cell).toContain('w:line="480"');
      expect(note).toContain('<w:jc w:val="center"/>');
      expect(note).toContain('w:line="360"');
      expectIndent(note, 720, 720);
    });

    it("includes written-note title and body paragraphs", () => {
      const block = {
        id: "wn1",
        type: "written-note",
        title: "Reminder",
        text: "Check references.\nReview index.",
      } as ContentBlock;

      const result = blockToParagraphs(block, emptyAssets);

      expect(result).toHaveLength(3);
    });

    it("preserves structured written-note body paragraphs", () => {
      const block = {
        id: "wn-structured",
        type: "written-note",
        title: "Reminder",
        text: "First body line\nSecond body line",
        html: '<p><em>First body line</em></p><p>Second body line</p>'
      } as ContentBlock;

      const result = blockToParagraphs(block, emptyAssets);

      expect(result).toHaveLength(3);
      result.forEach((paragraph) => expect(paragraph).not.toBeInstanceOf(Table));
    });

    it("handles written-note without title", () => {
      const block = {
        id: "wn2",
        type: "written-note",
        text: "Just a note.",
      } as ContentBlock;

      const result = blockToParagraphs(block, emptyAssets);

      expect(result.length).toBeGreaterThanOrEqual(1);
    });

    it("preserves rich inline HTML in verse and written-note blocks", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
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
          titleHtml: '<strong>Styled</strong> <span style="color: rgb(193, 18, 31)"><em>Title</em></span>',
          titleTextAlign: "center",
          titleLineHeight: "1.5",
          text: "Italic note",
          html: '<em>Italic note</em>'
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
      const relationshipsXml = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";

      expect(paragraphContaining(documentXml, "Red line")).toContain("<w:b/>");
      expect(documentXml).toContain("Linked line");
      expect(relationshipsXml).toContain("https://example.com/poem");
      const title = paragraphContaining(documentXml, "Styled");
      expect(title).toContain("<w:b/>");
      expect(title).toContain("<w:i/>");
      expect(title).toContain('<w:color w:val="C1121F"/>');
      expect(title).toContain('<w:jc w:val="center"/>');
      expect(title).toContain('w:line="360"');
      expect(paragraphContaining(documentXml, "Italic note")).toContain("<w:i/>");
    });

    it("includes text-message sender and message text", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "tm1",
          type: "text-message",
          entries: [{ id: "msg-1", sender: "A", direction: "incoming", text: "Where are you?" }]
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = await zip.file("word/document.xml")?.async("string");

      expect(documentXml).toContain("[A]");
      expect(documentXml).toContain("Where are you?");
    });

    it("exports text-message directions and multiline outgoing entries", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "tm1",
          type: "text-message",
          entries: [
            { id: "msg-1", sender: "Detective", direction: "incoming", text: "Where are you?" },
            { id: "msg-2", sender: "Captain", direction: "outgoing", text: "Outside.\r\nStay hidden." }
          ]
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = await zip.file("word/document.xml")?.async("string");
      const xml = documentXml ?? "";

      expectIndent(paragraphContaining(xml, "[Detective]"), 360, 1440);
      expectIndent(paragraphContaining(xml, "Where are you?"), 360, 1440);
      expectIndent(paragraphContaining(xml, "[Captain]"), 1440, 360);
      expectIndent(paragraphContaining(xml, "Outside."), 1440, 360);
      expectIndent(paragraphContaining(xml, "Stay hidden."), 1440, 360);
      expect(xml).not.toContain("\r");
    });

    it("normalizes text-message directions before DOCX style ids", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "tm1",
          type: "text-message",
          entries: [{ id: "msg-1", sender: "A", direction: 'outgoing" onclick="steal' as never, text: "Hi" }]
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const stylesXml = (await zip.file("word/styles.xml")?.async("string")) ?? "";

      expect(stylesXml).not.toContain("onclick");
      expect(stylesXml).toContain("_incoming");
    });

    it("does not crash on dirty text-message entries", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "tm1",
          type: "text-message",
          entries: [null, "dirty", { id: "msg-1", sender: "A", direction: "incoming", text: "Visible\nline" }]
        } as never
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

      expect(documentXml).not.toContain("[Unknown]");
      expect(documentXml).toContain("[A]");
      expect(documentXml).toContain("Visible");
      expect(documentXml).toContain("line");
    });

    it("exports footnote markers and chapter-end notes", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "p1",
          type: "paragraph",
          text: "Sentence.",
          html: 'Sentence.<sup data-type="footnote-ref" data-note-id="note-a"></sup>',
          notes: [{ id: "note-a", kind: "footnote", text: "Footnote body." }]
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = await zip.file("word/document.xml")?.async("string");

      expect(documentXml).toContain("Sentence.");
      expect(documentXml).toContain("[1]");
      expect(documentXml).toContain("Notes");
      expect(documentXml).toContain("1. Footnote body.");
    });

    it("drops dirty primitive manuscript notes from chapter-end notes", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [{ id: "p1", type: "paragraph", text: "Sentence.", notes: [null, "dirty"] } as never];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

      expect(documentXml).toContain("Sentence.");
      expect(documentXml).not.toContain(">Notes<");
    });

    it("drops dirty primitive list HTML items before collecting DOCX notes", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "list-1",
          type: "unordered-list",
          items: ["First", "Second"],
          htmlItems: [null, 'Second<sup data-type="footnote-ref" data-note-id="note-1" data-note-text="List note."></sup>'] as never
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

      expect(documentXml).toContain("Second");
      expect(documentXml).toContain("1. List note.");
    });

    it("ignores dirty non-array list HTML items when exporting DOCX lists", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "list-1",
          type: "unordered-list",
          items: ["Visible item"],
          htmlItems: "<strong>Dirty item</strong>" as never
        } as ContentBlock
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

      expect(documentXml).toContain("Visible item");
      expect(documentXml).not.toContain("Dirty item");
    });

    it("ignores dirty non-string stored HTML when exporting DOCX text", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [{ id: "p1", type: "paragraph", text: "Visible text", html: 123 as never }];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

      expect(documentXml).toContain("Visible text");
    });

    it("exports footnote markers and notes from lists and table cells", async () => {
      const book = createBlankBook();
      book.chapters[0].content = [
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
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

      expect(documentXml).toContain("List item");
      expect(documentXml).toContain("Table item");
      expect(documentXml).toContain("[1]");
      expect(documentXml).toContain("[2]");
      expect(documentXml).toContain("Notes");
      expect(documentXml).toContain("1. List note body.");
      expect(documentXml).toContain("2. Table note body.");
    });

    it("applies layout chapter headings, sceneBreakGlyph, font size, line spacing, justify, drop caps, headers, page numbers, and mirror margins", async () => {
      const book = createBlankBook();
      book.title = "Night Train";
      book.author = "Clara Vale";
      book.settings.pdf = {
        ...book.settings.pdf,
        trimSize: "6x9",
        fontSizePt: 12,
        lineSpacing: 1.5,
        justify: true,
        dropCaps: true,
        showHeaders: true,
        showPageNumbers: true,
        chapterTitleStyle: "number-and-title",
        sceneBreakStyle: "ornament",
        theme: "romance"
      };
      book.chapters[0].title = "Chapter 1: Midnight Platform";
      book.chapters[0].content = [
        { id: "p1", type: "paragraph", text: "Steam rose along the iron rails." },
        { id: "sb1", type: "scene-break", marker: "* * *" },
        { id: "p2", type: "paragraph", text: "A whistle echoed." }
      ];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";
      const stylesXml = (await zip.file("word/styles.xml")?.async("string")) ?? "";
      const settingsXml = (await zip.file("word/settings.xml")?.async("string")) ?? "";
      const headerFiles = Object.keys(zip.files).filter((name) => /^word\/header\d+\.xml$/.test(name));
      const footerFiles = Object.keys(zip.files).filter((name) => /^word\/footer\d+\.xml$/.test(name));
      const headersXml = (await Promise.all(headerFiles.map((name) => zip.file(name)!.async("string")))).join("\n");
      const footersXml = (await Promise.all(footerFiles.map((name) => zip.file(name)!.async("string")))).join("\n");

      expect(documentXml).toContain("Chapter One");
      expect(documentXml).toContain("Midnight Platform");
      expect(documentXml).toContain("❧");
      expect(documentXml).toContain('w:dropCap="drop"');
      expect(stylesXml).toContain('<w:sz w:val="24"/>');
      expect(stylesXml).toContain('w:line="360"');
      expect(stylesXml).toContain('<w:jc w:val="both"/>');
      expect(settingsXml).toContain("<w:evenAndOddHeaders/>");
      expect(headersXml).toContain("Night Train");
      expect(headersXml).toContain("Clara Vale");
      expect(footersXml).toContain("PAGE");
    });

    it("exports blank scene breaks as empty paragraphs when sceneBreakStyle is blank", async () => {
      const book = createBlankBook();
      book.settings.pdf = {
        ...book.settings.pdf,
        sceneBreakStyle: "blank"
      };
      book.chapters[0].content = [{ id: "sb-blank", type: "scene-break", marker: "* * *" }];

      const zip = await JSZip.loadAsync(await exportDocxBlob(book));
      const documentXml = (await zip.file("word/document.xml")?.async("string")) ?? "";

      expect(documentXml).toContain('w:val="KdpSceneBreak"');
      expect(documentXml).not.toContain("* * *");
    });
  });
});
