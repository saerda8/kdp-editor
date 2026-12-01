import type { Book, Chapter, TrimSize } from "../domain/types";
import { trimSizeOptions } from "../export/bookLayout";
import { chapterBlocksToHtml, escapeHtml, frontMatterSectionsToHtml } from "../render/contentHtml";

const trimSizes = Object.fromEntries(
  trimSizeOptions.map((option) => [option.id, { width: `${option.widthIn}in`, height: `${option.heightIn}in` }])
) as Record<TrimSize, { width: string; height: string }>;

const previewCss = `
      @page {
        size: var(--page-width) var(--page-height);
        margin: var(--page-margin);
      }

      MIRRORED_PAGE_RULES

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        color: #111;
        font-family: "Noto Serif", Georgia, serif;
      }

      .pdf-book {
        max-width: var(--page-width);
        margin: 0 auto;
      }

      .title-page,
      .pdf-chapter {
        break-after: page;
      }

      .title-page {
        display: grid;
        min-height: calc(var(--page-height) - 2in);
        place-content: center;
        text-align: center;
      }

      .pdf-chapter h1 {
        margin-top: 0;
        text-align: center;
      }

      .page-break {
        break-after: page;
      }

      blockquote {
        margin-left: 1.5rem;
        border-left: 2px solid #aaa;
        padding-left: 1rem;
      }

      table {
        width: 100%;
        border-collapse: collapse;
      }

      td,
      th {
        border: 1px solid #aaa;
        padding: 4px;
      }
      img {
        display: block;
        max-width: 100%;
        margin: 1rem auto;
      }

      .image-block {
        margin: 1rem 0;
        text-align: center;
      }

      .image-width-small img {
        width: 35%;
      }

      .image-width-medium img {
        width: 65%;
      }

      .image-width-full img {
        width: 100%;
      }

      .scene-break {
        text-align: center;
        margin: 1.5rem 0;
        font-size: 1.1em;
        letter-spacing: 0.3em;
      }

      .ornamental-break {
        text-align: center;
        margin: 1.5rem 0;
        font-size: 1.4em;
      }

      .verse-block p {
        margin: 0;
        padding-left: 1.5rem;
        font-style: italic;
        line-height: 1.6;
      }

      .verse-block {
        margin: 1rem 0;
      }

      .written-note {
        margin: 1rem 0;
        padding: 0.5rem 1rem;
        border: 1px solid #ccc;
        background: #f9f9f9;
      }

      .written-note-title {
        font-weight: bold;
        margin-bottom: 0.25rem;
      }

      .written-note blockquote {
        margin: 0;
        border-left: none;
        padding-left: 0;
      }

      .text-message-block {
        margin: 1.2em 0;
      }

      .text-message-row {
        max-width: 72%;
        margin: 0.35em 0;
        padding: 0.35em 0.55em;
        border: 1px solid #d9d9d9;
        border-radius: 0.45em;
        background: #f8f8f8;
      }

      .text-message-row.outgoing {
        margin-left: auto;
      }

      .text-message-sender {
        display: block;
        font-size: 0.82em;
        font-weight: 700;
      }

      .footnote-ref {
        font-size: 0.72em;
        vertical-align: super;
      }

      .chapter-notes {
        margin-top: 1.5rem;
        border-top: 1px solid #d7d7d7;
        padding-top: 0.75rem;
        font-size: 0.9em;
      }
`;

function mirroredPageRules(book: Book): string {
  const headerRule = book.settings.pdf.showHeaders === true
    ? `
        @top-center {
          content: "${escapeCssString(stringValue(book.title))}";
          font-size: 9pt;
        }`
    : "";
  const pageNumberRule = book.settings.pdf.showPageNumbers === true
    ? `
        @bottom-center {
          content: counter(page);
          font-size: 9pt;
        }`
    : "";

  if (book.settings.pdf.readingDirection === "rtl") {
    return `
      @page :right {
        margin-left: var(--page-margin);
        margin-right: var(--inner-margin);
        ${headerRule}
        ${pageNumberRule}
      }

      @page :left {
        margin-left: var(--inner-margin);
        margin-right: var(--page-margin);
        ${headerRule}
        ${pageNumberRule}
      }`;
  }

  return `
      @page :right {
        margin-left: var(--inner-margin);
        margin-right: var(--page-margin);
        ${headerRule}
        ${pageNumberRule}
      }

      @page :left {
        margin-left: var(--page-margin);
        margin-right: var(--inner-margin);
        ${headerRule}
        ${pageNumberRule}
      }`;
}

function escapeCssString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ");
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function pdfMarginInches(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1;
}

function pdfTrimSize(value: unknown): TrimSize {
  return typeof value === "string" && value in trimSizes ? (value as TrimSize) : "6x9";
}

export function renderPdfPreviewHtml(book: Book): string {
  const size = trimSizes[pdfTrimSize(book.settings.pdf.trimSize)];
  const margin = `${pdfMarginInches(book.settings.pdf.marginInches)}in`;
  const innerMargin = `calc(${margin} + 0.25in)`;
  const directionClass = book.settings.pdf.readingDirection === "rtl" ? "rtl-book" : "ltr-book";
  const css = previewCss.replace("MIRRORED_PAGE_RULES", mirroredPageRules(book));

  const chapters = (Array.isArray(book.chapters) ? book.chapters.filter((chapter): chapter is Chapter => hasStringId(chapter)) : [])
    .map(
      (chapter) => `
    <section class="pdf-chapter">
      <h1>${escapeHtml(stringValue(chapter.title))}</h1>
      ${chapterBlocksToHtml(book, chapter.content)}
    </section>
  `
    )
    .join("");

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      :root { --page-width: ${size.width}; --page-height: ${size.height}; --page-margin: ${margin}; --inner-margin: ${innerMargin}; }
${css}
    </style>
  </head>
  <body class="${directionClass}">
    <main class="pdf-book">
      <section class="title-page">
        <h1>${escapeHtml(stringValue(book.title))}</h1>
        <p>${escapeHtml(stringValue(book.subtitle))}</p>
        <p>${escapeHtml(stringValue(book.author))}</p>
      </section>
      ${frontMatterSectionsToHtml(book, "pdf-frontmatter")}
      ${chapters}
    </main>
  </body>
</html>`;
}
