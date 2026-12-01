import type { Book, Chapter, ContentBlock, FrontMatterItem } from "../domain/types";
import { summarizeBookWords } from "../domain/wordCount";
import { chapterBlocksToHtml, escapeHtml } from "../render/contentHtml";
import { chapterHeading, resolveLayout, sceneBreakGlyph, type ResolvedLayout } from "./bookLayout";
import { exportedFrontMatterItems } from "./frontMatter";

/**
 * Builds a print-ready HTML book that Paged.js (server side) turns into a KDP paperback PDF:
 * mirrored margins, running heads, folios, chapter openers with drop caps, real TOC page numbers.
 */

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function bookChapters(book: Book): Chapter[] {
  return Array.isArray(book.chapters) ? book.chapters.filter((chapter): chapter is Chapter => hasStringId(chapter)) : [];
}

function contentBlocks(blocks: unknown): ContentBlock[] {
  return Array.isArray(blocks) ? blocks.filter((block): block is ContentBlock => Boolean(block && typeof block === "object")) : [];
}

/** Text placed inside a CSS string. "<" and ">" become CSS escapes so a title can never close the <style> tag. */
function escapeCssString(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/</g, "\\3c ")
    .replace(/>/g, "\\3e ")
    .replace(/[\r\n]+/g, " ");
}

function hasContent(item: FrontMatterItem): boolean {
  return contentBlocks(item.content).some((block) => !("text" in block) || stringValue(block.text).trim() !== "");
}

/** Scene breaks follow the chosen layout style instead of whatever marker was typed. */
function renderChapterBody(book: Book, blocks: ContentBlock[], layout: ResolvedLayout): string {
  const html = chapterBlocksToHtml(book, blocks);
  return html.replace(/<div class="scene-break">([\s\S]*?)<\/div>/g, (_match, marker: string) => {
    const glyph = sceneBreakGlyph(layout, marker.replace(/&amp;/g, "&"));
    return glyph ? `<div class="scene-break" aria-hidden="true">${escapeHtml(glyph)}</div>` : '<div class="scene-break blank-break"></div>';
  });
}

function titlePage(book: Book): string {
  const subtitle = stringValue(book.subtitle);
  const author = stringValue(book.author);
  const imprint = stringValue(book.imprint) || stringValue(book.publisher);
  return `<section class="front-page title-page">
      <h1 class="book-title">${escapeHtml(stringValue(book.title) || "Untitled")}</h1>
      ${subtitle ? `<p class="book-subtitle">${escapeHtml(subtitle)}</p>` : ""}
      <div class="title-rule"></div>
      ${author ? `<p class="book-author">${escapeHtml(author)}</p>` : ""}
      ${imprint ? `<p class="book-imprint">${escapeHtml(imprint)}</p>` : ""}
    </section>`;
}

function copyrightPage(book: Book, item: FrontMatterItem | undefined): string {
  const author = stringValue(book.author) || "the author";
  const year = new Date(book.updatedAt || Date.now()).getFullYear();
  const custom = item && hasContent(item) ? chapterBlocksToHtml(book, contentBlocks(item.content)) : "";
  return `<section class="front-page copyright-page">
      <div class="copyright-text">
        ${custom || `<p>Copyright © ${year} ${escapeHtml(author)}</p>
        <p>All rights reserved. No part of this book may be reproduced in any form without written permission from the author, except for brief quotations in reviews.</p>
        <p>This is a work of fiction. Names, characters, places, and incidents are products of the author's imagination.</p>`}
        ${stringValue(book.publisher) ? `<p>Published by ${escapeHtml(stringValue(book.publisher))}</p>` : ""}
      </div>
    </section>`;
}

function tocPage(chapters: Chapter[], layout: ResolvedLayout): string {
  const rows = chapters
    .map((chapter, index) => {
      const heading = chapterHeading(stringValue(chapter.title), index, layout.chapterTitleStyle);
      const text = heading.title && heading.label ? `${heading.label}: ${heading.title}` : heading.title || heading.label;
      return `<li><a href="#ch-${escapeHtml(chapter.id)}">${escapeHtml(text)}</a></li>`;
    })
    .join("");
  return `<section class="front-page toc-page"><h2 class="front-heading">Contents</h2><ol class="toc-list">${rows}</ol></section>`;
}

function genericFrontPage(book: Book, item: FrontMatterItem): string {
  return `<section class="front-page">
      <h2 class="front-heading">${escapeHtml(stringValue(item.title))}</h2>
      ${chapterBlocksToHtml(book, contentBlocks(item.content))}
    </section>`;
}

function frontMatterHtml(book: Book, chapters: Chapter[], layout: ResolvedLayout): string {
  const items = exportedFrontMatterItems(book);
  const parts: string[] = [];
  for (const item of items) {
    if (item.kind === "title-page") parts.push(titlePage(book));
    else if (item.kind === "copyright") parts.push(copyrightPage(book, item));
    else if (item.kind === "toc") parts.push(tocPage(chapters, layout));
    else if (hasContent(item)) parts.push(genericFrontPage(book, item));
  }
  if (!items.some((item) => item.kind === "title-page")) parts.unshift(titlePage(book));
  return parts.join("\n");
}

function chapterHtml(book: Book, chapter: Chapter, index: number, layout: ResolvedLayout): string {
  const heading = chapterHeading(stringValue(chapter.title), index, layout.chapterTitleStyle);
  const runningTitle = heading.title || heading.label || stringValue(chapter.title);
  return `<section class="book-chapter" id="ch-${escapeHtml(chapter.id)}" data-running-title="${escapeHtml(runningTitle)}">
      <header class="chapter-opener">
        ${heading.label ? `<p class="chapter-label">${escapeHtml(heading.label)}</p>` : ""}
        ${heading.title ? `<h1 class="chapter-title">${escapeHtml(heading.title)}</h1>` : ""}
        <span class="chapter-running" aria-hidden="true">${escapeHtml(runningTitle)}</span>
        <div class="chapter-ornament" aria-hidden="true">${escapeHtml(layout.theme.ornament)}</div>
      </header>
      <div class="chapter-body">${renderChapterBody(book, contentBlocks(chapter.content), layout)}</div>
    </section>`;
}

export function printBookCss(book: Book, layout: ResolvedLayout): string {
  const { trim, theme } = layout;
  const author = escapeCssString(stringValue(book.author) || stringValue(book.title));
  const inner = `${layout.gutterIn}in`;
  const outer = `${layout.outsideMarginIn}in`;
  const leftInside = layout.rtl ? outer : inner;
  const leftOutside = layout.rtl ? inner : outer;
  const folio = layout.showPageNumbers ? "counter(page)" : "none";
  const headFont = `font-family: ${theme.headingFont}; font-size: ${Math.max(7, layout.fontSizePt - 3)}pt; letter-spacing: 0.14em; text-transform: uppercase; color: #444;`;
  const folioFont = `font-family: ${theme.bodyFont}; font-size: ${Math.max(8, layout.fontSizePt - 2)}pt; color: #333;`;
  const versoHead = layout.showHeaders ? `"${author}"` : "none";
  const rectoHead = layout.showHeaders ? "string(chapterTitle)" : "none";
  const labelStyle =
    theme.chapterLabelCase === "small-caps"
      ? "font-variant: small-caps; letter-spacing: 0.22em; text-transform: lowercase;"
      : theme.chapterLabelCase === "uppercase"
        ? "text-transform: uppercase; letter-spacing: 0.28em; font-size: 0.78em; font-weight: 700;"
        : "font-style: italic; letter-spacing: 0.04em;";
  const openerAlign = theme.id === "modern" || theme.id === "thriller" ? "left" : "center";
  const titleWeight = theme.id === "thriller" ? 800 : theme.id === "modern" ? 600 : 400;
  const titleStyle = theme.id === "romance" || theme.id === "literary" ? "italic" : "normal";
  const titleTransform = theme.id === "thriller" ? "uppercase" : "none";

  return `
@page {
  size: ${trim.widthIn}in ${trim.heightIn}in;
  margin: ${layout.topMarginIn}in ${outer} ${layout.bottomMarginIn}in ${inner};
}
@page :left {
  margin-left: ${leftOutside};
  margin-right: ${leftInside};
  @top-left { content: ${layout.rtl ? rectoHead : versoHead}; ${headFont} vertical-align: bottom; padding-bottom: 0.18in; }
  @bottom-left { content: ${folio}; ${folioFont} vertical-align: top; padding-top: 0.15in; }
}
@page :right {
  margin-left: ${leftInside};
  margin-right: ${leftOutside};
  @top-right { content: ${layout.rtl ? versoHead : rectoHead}; ${headFont} vertical-align: bottom; padding-bottom: 0.18in; }
  @bottom-right { content: ${folio}; ${folioFont} vertical-align: top; padding-top: 0.15in; }
}
@page front {
  @top-left { content: none; } @top-right { content: none; }
  @bottom-left { content: none; } @bottom-right { content: none; }
}
@page chapter:first {
  @top-left { content: none; } @top-right { content: none; }
}
@page :blank {
  @top-left { content: none; } @top-right { content: none; }
  @bottom-left { content: none; } @bottom-right { content: none; }
}

html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body {
  margin: 0;
  color: #111;
  font-family: ${theme.bodyFont};
  font-size: ${layout.fontSizePt}pt;
  line-height: ${layout.lineSpacing};
  text-align: ${layout.justify ? "justify" : "left"};
  hyphens: ${layout.hyphenate ? "auto" : "manual"};
  font-kerning: normal;
  font-variant-ligatures: common-ligatures;
  direction: ${layout.rtl ? "rtl" : "ltr"};
}

.front-page { page: front; break-before: page; }
.front-page:first-child { break-before: auto; }
.title-page { text-align: center; padding-top: ${(trim.heightIn * (trim.widthIn > trim.heightIn ? 0.12 : 0.22)).toFixed(2)}in; }
.book-title { font-family: ${theme.headingFont}; font-size: ${(layout.fontSizePt * 2.4).toFixed(1)}pt; font-weight: ${titleWeight}; line-height: 1.15; margin: 0; text-transform: ${titleTransform}; }
.book-subtitle { font-style: italic; font-size: ${(layout.fontSizePt * 1.25).toFixed(1)}pt; margin: 0.18in 0 0; }
.title-rule { width: 0.9in; height: 1px; margin: 0.32in auto; background: ${theme.accent}; }
.book-author { font-size: ${(layout.fontSizePt * 1.3).toFixed(1)}pt; letter-spacing: 0.16em; text-transform: uppercase; margin: 0; }
.book-imprint { position: absolute; bottom: 0; left: 0; right: 0; font-size: ${Math.max(8, layout.fontSizePt - 2)}pt; letter-spacing: 0.12em; text-transform: uppercase; }
.title-page { position: relative; min-height: ${(trim.heightIn - layout.topMarginIn - layout.bottomMarginIn - 0.1).toFixed(2)}in; }
.copyright-page { display: flex; flex-direction: column; justify-content: flex-end; min-height: ${(trim.heightIn - layout.topMarginIn - layout.bottomMarginIn - 0.1).toFixed(2)}in; }
.copyright-text { font-size: ${Math.max(7.5, layout.fontSizePt - 2.5)}pt; line-height: 1.45; text-align: left; }
.copyright-text p { margin: 0 0 0.6em; text-indent: 0; }
.front-heading { font-family: ${theme.headingFont}; text-align: center; font-weight: ${titleWeight}; font-size: ${(layout.fontSizePt * 1.6).toFixed(1)}pt; margin: 0.9in 0 0.4in; }
.toc-list { list-style: none; padding: 0; margin: 0; }
.toc-list li { margin: 0 0 0.55em; text-align: left; }
.toc-list a { color: inherit; text-decoration: none; display: flex; gap: 0.4em; }
.toc-list a::after { content: target-counter(attr(href), page); margin-left: auto; padding-left: 0.4em; }

.book-chapter { page: chapter; break-before: ${layout.chaptersStartOnRight ? (layout.rtl ? "left" : "right") : "page"}; }
.chapter-opener { padding-top: ${(trim.heightIn * (trim.widthIn > trim.heightIn ? 0.08 : 0.2)).toFixed(2)}in; margin-bottom: ${(layout.fontSizePt * 2.6).toFixed(1)}pt; text-align: ${openerAlign}; }
.chapter-label { font-family: ${theme.headingFont}; margin: 0 0 0.6em; color: ${theme.accent}; ${labelStyle} }
.chapter-title { font-family: ${theme.headingFont}; font-size: ${(layout.fontSizePt * 1.9).toFixed(1)}pt; font-weight: ${titleWeight}; font-style: ${titleStyle}; text-transform: ${titleTransform}; line-height: 1.2; margin: 0; hyphens: none; text-align: ${openerAlign}; }
.chapter-running { string-set: chapterTitle content(text); display: block; height: 0; overflow: hidden; font-size: 0; }
.chapter-ornament { margin-top: 0.7em; color: ${theme.accent}; font-size: 1.1em; letter-spacing: 0.3em; ${theme.id === "modern" || theme.id === "thriller" ? "display: none;" : ""} }

.chapter-body p { margin: 0; text-indent: 1.4em; orphans: 2; widows: 2; }
/* Paged.js marks continuation fragments with data-split-from; they must not restart the chapter opening. */
.chapter-body p[data-split-from] { text-indent: 0; }
/* Only a paragraph that truly continues on the next page keeps a justified last line. */
.chapter-body p:not([data-split-to]) { text-align-last: auto !important; }
.chapter-body:not([data-split-from]) > p:first-child,
.chapter-body .scene-break + p,
.chapter-body h2 + p, .chapter-body h3 + p, .chapter-body h4 + p,
.chapter-body blockquote + p, .chapter-body .verse-block + p, .chapter-body .written-note + p,
.chapter-body .ornamental-break + p, .chapter-body hr + p, .chapter-body figure + p,
.chapter-body .text-message-block + p, .chapter-body ul + p, .chapter-body ol + p, .chapter-body table + p { text-indent: 0; }
.chapter-body:not([data-split-from]) > p:first-child:not([data-split-from])::first-line { font-variant: small-caps; letter-spacing: 0.05em; }
${layout.dropCaps ? `.chapter-body:not([data-split-from]) > p:first-child:not([data-split-from])::first-letter {
  float: ${layout.rtl ? "right" : "left"};
  font-family: ${theme.headingFont};
  font-size: ${(layout.lineSpacing * 3.05).toFixed(2)}em;
  line-height: 0.82;
  padding: 0.04em 0.08em 0 0;
  margin-top: 0.03em;
  color: ${theme.accent};
  font-weight: ${theme.id === "thriller" ? 800 : 400};
}` : ""}
.chapter-body h2, .chapter-body h3, .chapter-body h4 { font-family: ${theme.headingFont}; text-align: center; font-weight: ${titleWeight}; margin: 1.4em 0 0.8em; break-after: avoid; hyphens: none; }
.chapter-body h2 { font-size: 1.25em; } .chapter-body h3 { font-size: 1.1em; } .chapter-body h4 { font-size: 1em; font-style: italic; }
.scene-break, .ornamental-break { text-align: center; margin: 1.1em 0; text-indent: 0; letter-spacing: 0.35em; color: ${theme.accent}; break-inside: avoid; break-after: avoid; }
.blank-break { height: ${layout.lineSpacing}em; margin: 0; }
.ornamental-break { font-size: 1.15em; letter-spacing: 0.2em; }
hr { border: 0; text-align: center; margin: 1.2em 0; } hr::after { content: "${escapeCssString(theme.ornament)}"; color: ${theme.accent}; letter-spacing: 0.3em; }
.page-break { break-after: page; }
blockquote { margin: 0.9em 1.6em; font-style: italic; }
blockquote p { text-indent: 0; }
.verse-block { margin: 1em 0 1em 2em; text-align: left; break-inside: avoid; }
.verse-block p { margin: 0; text-indent: 0; font-style: italic; }
.written-note { margin: 1.1em 1.2em; padding: 0.8em 1em; border: 0.5pt solid #999; break-inside: avoid; text-align: left; }
.written-note-title { font-weight: 700; margin: 0 0 0.35em; text-indent: 0; }
.written-note blockquote { margin: 0; font-style: italic; }
.text-message-block { margin: 1em 0; break-inside: avoid; text-align: left; }
.text-message-row { max-width: 72%; margin: 0.35em 0; padding: 0.35em 0.6em; border: 0.5pt solid #bbb; border-radius: 0.6em; }
.text-message-row.outgoing { margin-left: auto; background: #f0f0f0; }
.text-message-row p { margin: 0; text-indent: 0; }
.text-message-sender { display: block; font-size: 0.8em; font-weight: 700; }
ul, ol { margin: 0.6em 0 0.6em 1.4em; padding: 0; text-align: left; }
table { width: 100%; border-collapse: collapse; margin: 0.8em 0; font-size: 0.9em; break-inside: avoid; }
td, th { border: 0.5pt solid #777; padding: 0.25em 0.4em; text-align: left; }
figure.image-block { margin: 1em 0; text-align: center; break-inside: avoid; }
figure.image-block img { max-width: 100%; max-height: ${(trim.heightIn * 0.55).toFixed(2)}in; }
.image-width-small img { width: 40%; } .image-width-medium img { width: 70%; } .image-width-full img { width: 100%; }
figcaption { font-size: 0.85em; font-style: italic; margin-top: 0.3em; }
.footnote-ref { font-size: 0.7em; vertical-align: super; line-height: 0; }
.chapter-notes { margin-top: 1.4em; border-top: 0.5pt solid #999; padding-top: 0.6em; font-size: 0.85em; }
.chapter-notes h2 { font-size: 1em; text-align: left; margin: 0 0 0.4em; }
.chapter-notes a { display: none; }
a { color: inherit; text-decoration: none; }
`;
}

export function renderPrintBookHtml(book: Book): string {
  const wordCount = summarizeBookWords(book).totalWords;
  const layout = resolveLayout(book.settings?.pdf, wordCount);
  const chapters = bookChapters(book);
  const body = [frontMatterHtml(book, chapters, layout), ...chapters.map((chapter, index) => chapterHtml(book, chapter, index, layout))].join("\n");
  return `<!doctype html>
<html lang="${escapeHtml(stringValue(book.language) || "en")}">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(stringValue(book.title))}</title>
    <style>${printBookCss(book, layout)}</style>
  </head>
  <body class="theme-${layout.theme.id}">
${body}
  </body>
</html>`;
}


const PREVIEW_PX_PER_INCH = 96;

function blockHasText(block: ContentBlock): boolean {
  if ("text" in block && typeof block.text === "string") return block.text.trim() !== "";
  if ("items" in block && Array.isArray(block.items)) return block.items.some((item) => typeof item === "string" && item.trim() !== "");
  return block.type !== "divider" && block.type !== "page-break";
}

export interface PagePreview {
  html: string;
  widthPx: number;
  heightPx: number;
}

/**
 * One page of the export preview, built from the book's real first chapter with text.
 * pageIndex 0 is the chapter opening page, 1 is the page that follows it.
 * Text flows through CSS columns exactly one text-block wide, so the second page is simply the second column.
 * The dashed box marks the text area, so the margins around it are visible.
 */
export function renderPagePreviewHtml(book: Book, pageIndex: 0 | 1): PagePreview {
  const layout = resolveLayout(book.settings?.pdf, summarizeBookWords(book).totalWords);
  const chapters = bookChapters(book);
  const chapterIndex = Math.max(0, chapters.findIndex((chapter) => contentBlocks(chapter.content).some(blockHasText)));
  const chapter = chapters[chapterIndex];
  const px = (inches: number) => Math.round(inches * PREVIEW_PX_PER_INCH);
  const widthPx = px(layout.trim.widthIn);
  const heightPx = px(layout.trim.heightIn);
  // The opening page is a right-hand page; the page after it is a left-hand page, so the margins mirror.
  const isRightHand = pageIndex === 0;
  const insidePx = px(layout.gutterIn);
  const outsidePx = px(layout.outsideMarginIn);
  const leftPx = isRightHand !== layout.rtl ? insidePx : outsidePx;
  const rightPx = isRightHand !== layout.rtl ? outsidePx : insidePx;
  const topPx = px(layout.topMarginIn);
  const bottomPx = px(layout.bottomMarginIn);
  const textWidthPx = widthPx - leftPx - rightPx;
  const textHeightPx = heightPx - topPx - bottomPx;
  const columnGapPx = 40;
  const author = stringValue(book.author) || stringValue(book.title) || "Author";
  const pageAlign = isRightHand ? "right" : "left";
  const body = chapter ? chapterHtml(book, chapter, chapterIndex, layout) : '<p class="preview-empty">Write a chapter to see it here.</p>';

  const html = `<!doctype html>
<html lang="${escapeHtml(stringValue(book.language) || "en")}">
<head>
<meta charset="utf-8" />
<style>
${printBookCss(book, layout)}
html, body { margin: 0; padding: 0; overflow: hidden; background: #fffdf7; }
.preview-page { position: relative; width: ${widthPx}px; height: ${heightPx}px; overflow: hidden; background: #fffdf7; }
.preview-text-area {
  position: absolute; left: ${leftPx}px; top: ${topPx}px; width: ${textWidthPx}px; height: ${textHeightPx}px;
  overflow: hidden; outline: 1.5px dashed rgba(176, 132, 62, 0.6); outline-offset: 4px;
}
.preview-flow {
  width: ${textWidthPx}px; height: ${textHeightPx}px;
  column-width: ${textWidthPx}px; column-gap: ${columnGapPx}px; column-fill: auto;
  transform: translateX(-${pageIndex * (textWidthPx + columnGapPx)}px);
}
.preview-flow .book-chapter { break-before: auto; }
.preview-head, .preview-folio { position: absolute; left: ${leftPx}px; width: ${textWidthPx}px; color: #444; }
.preview-head { top: ${Math.max(8, topPx - 34)}px; text-align: ${pageAlign}; font-family: ${layout.theme.headingFont}; font-size: ${Math.max(7, layout.fontSizePt - 3)}pt; letter-spacing: 0.14em; text-transform: uppercase; }
.preview-folio { bottom: ${Math.max(8, bottomPx - 34)}px; text-align: ${pageAlign}; font-family: ${layout.theme.bodyFont}; font-size: ${Math.max(8, layout.fontSizePt - 2)}pt; }
.preview-empty { color: #8a7a60; font-style: italic; text-align: center; margin-top: 40%; }
</style>
</head>
<body>
<div class="preview-page">
  ${layout.showHeaders && !isRightHand ? `<div class="preview-head">${escapeHtml(author)}</div>` : ""}
  <div class="preview-text-area"><div class="preview-flow">${body}</div></div>
  ${layout.showPageNumbers ? `<div class="preview-folio">${pageIndex + 1}</div>` : ""}
</div>
</body>
</html>`;
  return { html, widthPx, heightPx };
}
