import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { renderPdfPreviewHtml } from "../../src/preview/pdfPreview";

describe("renderPdfPreviewHtml", () => {
  it("uses trim size and disables headers by default", () => {
    const book = createBlankBook();
    const html = renderPdfPreviewHtml(book);

    expect(html).toContain("--page-width: 6in");
    expect(html).toContain("--page-height: 9in");
    expect(html).not.toContain("@top-center");
  });

  it("falls back from dirty PDF margins before rendering preview CSS", () => {
    const book = createBlankBook();
    book.settings.pdf.marginInches = '1; color:red' as never;

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain("--page-margin: 1in");
    expect(html).not.toContain("color:red");
  });

  it("falls back from dirty trim sizes before rendering PDF preview dimensions", () => {
    const book = createBlankBook();
    book.settings.pdf.trimSize = '6x9"; color:red' as never;

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain("--page-width: 6in");
    expect(html).toContain("--page-height: 9in");
    expect(html).not.toContain("color:red");
  });

  it("does not enable PDF headers or page numbers from dirty string booleans", () => {
    const book = createBlankBook();
    book.settings.pdf.showHeaders = "false" as never;
    book.settings.pdf.showPageNumbers = "false" as never;

    const html = renderPdfPreviewHtml(book);

    expect(html).not.toContain("@top-center");
    expect(html).not.toContain("counter(page)");
  });

  it("inlines core preview styles instead of depending on an unreachable stylesheet", () => {
    const book = createBlankBook();
    const html = renderPdfPreviewHtml(book);

    expect(html).not.toContain('href="/pdfPreview.css"');
    expect(html).toContain(".pdf-book");
    expect(html).toContain(".pdf-chapter");
    expect(html).toContain("box-sizing: border-box");
  });

  it("preserves rich inline HTML and actual image sources in PDF preview", () => {
    const book = createBlankBook();
    book.assets = [{ id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,abc" }];
    book.chapters[0].content = [
      { id: "p1", type: "paragraph", text: "Bold map", html: "Bold <strong>map</strong>" },
      { id: "img1", type: "image", assetId: "asset-map", alt: "Map" }
    ];

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain("<strong>map</strong>");
    expect(html).toContain('src="data:image/png;base64,abc"');
  });

  it("renders image captions and display width classes in PDF preview", () => {
    const book = createBlankBook();
    book.assets = [{ id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,abc" }];
    book.chapters[0].content = [
      { id: "img1", type: "image", assetId: "asset-map", alt: "Map", caption: "Route map", displayWidth: "small" }
    ];

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain('<figure class="image-block image-width-small">');
    expect(html).toContain(".image-width-small img");
    expect(html).toContain("width: 35%");
    expect(html).toContain("<figcaption>Route map</figcaption>");
  });

  it("renders table header rows with th cells in PDF preview", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "t1",
        type: "table",
        headerRow: true,
        rows: [
          ["Name", "Role"],
          ["Ada", "Author"]
        ]
      }
    ];

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain("<th>Name</th>");
    expect(html).toContain("<td>Ada</td>");
  });

  it("does not include chapter planning metadata in manuscript PDF preview", () => {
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

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain("Manuscript text");
    expect(html).not.toContain("Private planning synopsis");
    expect(html).not.toContain("Hidden POV");
    expect(html).not.toContain("Private board note");
  });

  it("does not crash on dirty chapter collections and title fields", () => {
    const book = createBlankBook();
    book.title = null as never;
    book.subtitle = null as never;
    book.author = null as never;
    book.chapters = [null, "dirty", { id: "valid", title: null, content: null }] as never;

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain('<section class="pdf-chapter">');
    expect(html).not.toContain("dirty");
  });

  it("renders included front matter after the title page and before chapters", () => {
    const book = createBlankBook();
    book.frontMatter[0].title = "Dedication";
    book.frontMatter[0].includeInExport = true;
    book.frontMatter[0].content = [
      { id: "fm-visible", type: "paragraph", text: "For the first readers", html: "For the <strong>first</strong> readers" }
    ];
    book.frontMatter[1].title = "Hidden Preface";
    book.frontMatter[1].includeInExport = false;
    book.frontMatter[1].content = [{ id: "fm-hidden", type: "paragraph", text: "Draft-only preface" }];
    book.chapters[0].title = "Opening Chapter";
    book.chapters[0].content = [{ id: "chapter-body", type: "paragraph", text: "Chapter body" }];

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain('<section class="pdf-frontmatter"');
    expect(html).toContain("<h1>Dedication</h1>");
    expect(html).toContain("For the <strong>first</strong> readers");
    expect(html).not.toContain("Hidden Preface");
    expect(html).not.toContain("Draft-only preface");
    expect(html.indexOf('<section class="title-page">')).toBeLessThan(html.indexOf('<section class="pdf-frontmatter"'));
    expect(html.indexOf('<section class="pdf-frontmatter"')).toBeLessThan(html.indexOf('<section class="pdf-chapter">'));
  });

  it("renders page numbers and mirrored margins for KDP print preview", () => {
    const book = createBlankBook();
    book.settings.pdf.marginInches = 1;
    book.settings.pdf.readingDirection = "ltr";
    book.settings.pdf.showPageNumbers = true;

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain("@page :right");
    expect(html).toContain("margin-left: var(--inner-margin)");
    expect(html).toContain("@bottom-center");
    expect(html).toContain("counter(page)");
  });

  it("can render optional headers when enabled", () => {
    const book = createBlankBook();
    book.title = 'Header "Title"';
    book.settings.pdf.showHeaders = true;

    const html = renderPdfPreviewHtml(book);

    expect(html).toContain("@top-center");
    expect(html).toContain('content: "Header \\"Title\\""');
  });

  describe("semantic typesetting blocks", () => {
    it("includes scene-break class and CSS in PDF preview", () => {
      const book = createBlankBook();
      book.chapters[0].content = [{ id: "sb1", type: "scene-break" }];

      const html = renderPdfPreviewHtml(book);

      expect(html).toContain('class="scene-break"');
      expect(html).toContain(".scene-break");
    });

    it("includes ornamental-break class and CSS in PDF preview", () => {
      const book = createBlankBook();
      book.chapters[0].content = [{ id: "ob1", type: "ornamental-break", ornament: "❧" }];

      const html = renderPdfPreviewHtml(book);

      expect(html).toContain('class="ornamental-break"');
      expect(html).toContain(".ornamental-break");
    });

    it("includes verse-block class and CSS in PDF preview", () => {
      const book = createBlankBook();
      book.chapters[0].content = [{ id: "v1", type: "verse", text: "Roses are red\nViolets are blue" }];

      const html = renderPdfPreviewHtml(book);

      expect(html).toContain('class="verse-block"');
      expect(html).toContain(".verse-block");
      expect(html).toContain("Roses are red");
      expect(html).toContain("Violets are blue");
    });

    it("includes written-note class and CSS in PDF preview with optional title", () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        { id: "wn1", type: "written-note", title: "Reminder", text: "Check references." },
      ];

      const html = renderPdfPreviewHtml(book);

      expect(html).toContain('class="written-note"');
      expect(html).toContain(".written-note");
      expect(html).toContain("Reminder");
      expect(html).toContain("Check references.");
    });

    it("includes text-message class, CSS, and message text in PDF preview", () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "tm1",
          type: "text-message",
          entries: [{ id: "msg-1", sender: "A", direction: "incoming", text: "Where are you?" }]
        }
      ];

      const html = renderPdfPreviewHtml(book);

      expect(html).toContain('class="text-message-block"');
      expect(html).toContain(".text-message-block");
      expect(html).toContain("A");
      expect(html).toContain("Where are you?");
    });

    it("includes footnote marker, notes section, and CSS in PDF preview", () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "p1",
          type: "paragraph",
          text: "Sentence.",
          html: 'Sentence.<sup data-type="footnote-ref" data-note-id="note-a"></sup>',
          notes: [{ id: "note-a", kind: "footnote", text: "Footnote body." }]
        }
      ];

      const html = renderPdfPreviewHtml(book);

      expect(html).toContain('class="footnote-ref"');
      expect(html).toContain('class="chapter-notes"');
      expect(html).toContain(".footnote-ref");
      expect(html).toContain(".chapter-notes");
      expect(html).toContain("Footnote body.");
    });
  });
});
