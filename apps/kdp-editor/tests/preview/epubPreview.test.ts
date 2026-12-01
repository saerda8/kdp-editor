import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { renderEpubPreviewHtml } from "../../src/preview/epubPreview";

describe("renderEpubPreviewHtml", () => {
  it("renders included front matter before chapters and skips hidden front matter", () => {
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

    const html = renderEpubPreviewHtml(book);

    expect(html).toContain('<section class="epub-frontmatter"');
    expect(html).toContain("<h1>Dedication</h1>");
    expect(html).toContain("For the <strong>first</strong> readers");
    expect(html).not.toContain("Hidden Preface");
    expect(html).not.toContain("Draft-only preface");
    expect(html.indexOf('<section class="epub-frontmatter"')).toBeLessThan(html.indexOf('<section class="epub-chapter"'));
  });

  it("escapes chapter ids before rendering EPUB preview attributes", () => {
    const book = createBlankBook();
    book.chapters[0].id = 'chapter-1" onclick="steal';
    book.chapters[0].content = [{ id: "body", type: "paragraph", text: "Body" }];

    const html = renderEpubPreviewHtml(book);

    expect(html).not.toContain('" onclick="');
    expect(html).toContain('id="chapter-1&quot; onclick=&quot;steal"');
  });

  it("does not crash on dirty chapter collections and title fields", () => {
    const book = createBlankBook();
    book.title = null as never;
    book.author = null as never;
    book.chapters = [null, "dirty", { id: "valid", title: null, content: null }] as never;

    const html = renderEpubPreviewHtml(book);

    expect(html).toContain('<section class="epub-chapter" id="valid">');
    expect(html).not.toContain("dirty");
  });
});
