import type { Book, ContentBlock, ImageAsset } from "../domain/types";
import { normalizeHeadingLevel } from "../domain/headingLevel";
import { normalizeImageDisplayWidth } from "../domain/imageDisplayWidth";
import { normalizeOrderedListStart } from "../domain/orderedListStart";
import { normalizeFirstLineIndent, normalizeLineHeight, normalizeTextAlign } from "../domain/textFormatting";
import { normalizeTextMessageDirection } from "../domain/textMessageDirection";
import { isSafeImageSrc, sanitizeInlineOnlyEditorHtml } from "../editor/htmlSanitizer";
import { isSafeEditorUrl, normalizeUrlForSafety } from "../editor/urlSafety";
import { exportedFrontMatterItems } from "../export/frontMatter";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

function tableRows(block: Extract<ContentBlock, { type: "table" }>): string[][] {
  return Array.isArray(block.rows) ? block.rows.filter(Array.isArray).map((row) => row.filter((cell) => typeof cell === "string")) : [];
}

/** Elements that can run code, load other pages or restyle the whole document never belong in manuscript text. */
const blockedElementWithContent = /<(script|style|iframe|object|noscript|template|textarea|select|svg|math)\b[\s\S]*?<\/\1\s*>/gi;
const blockedStandaloneElement = /<\/?(script|style|iframe|object|embed|link|meta|base|form|input|button|frame|frameset|svg|math)\b[^>]*>/gi;

export function sanitizeInlineHtml(value: string): string {
  return value
    .replace(blockedElementWithContent, "")
    .replace(blockedStandaloneElement, "")
    .replace(/\s+srcdoc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*[^\s>]+/gi, "")
    .replace(/<img\b([^>]*)>/gi, (_match, attrs: string) => safeImageTag(attrs))
    .replace(/\s+href\s*=\s*"([^"]*)"/gi, (_match, href: string) => safeHrefAttribute(href))
    .replace(/\s+href\s*=\s*'([^']*)'/gi, (_match, href: string) => safeHrefAttribute(href))
    .replace(/\s+href\s*=\s*(?!["'])([^\s>]+)/gi, (_match, href: string) => safeHrefAttribute(href));
}

export function richInlineHtml(text: string, html?: unknown): string {
  return typeof html === "string" && html ? sanitizeInlineHtml(html) : escapeHtml(text);
}

function multilineInlineHtml(text: string, html?: unknown): string {
  return typeof html === "string" && html ? sanitizeInlineHtml(html) : escapeHtml(text).replaceAll("\n", "<br />");
}

function safeHrefAttribute(href: string): string {
  if (!isSafeEditorUrl(href)) return ' href="#"';
  return ` href="${escapeHtml(normalizeUrlForSafety(href))}"`;
}

function imageAttribute(attrs: string, name: string): string | null {
  const match = attrs.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
}

function safeImageTag(attrs: string): string {
  const src = imageAttribute(attrs, "src");
  if (!src || !isSafeImageSrc(src)) return "";
  const alt = imageAttribute(attrs, "alt");
  return `<img src="${escapeHtml(normalizeUrlForSafety(src))}"${alt ? ` alt="${escapeHtml(alt)}"` : ""} />`;
}

function blockStyle(block: Extract<ContentBlock, { type: "paragraph" | "heading" }>): string {
  const firstLineIndent = block.type === "paragraph" ? normalizeFirstLineIndent(block.firstLineIndent) : undefined;
  const textAlign = normalizeTextAlign(block.textAlign);
  const lineHeight = normalizeLineHeight(block.lineHeight);
  const styles = [
    ...(firstLineIndent ? [`text-indent: ${firstLineIndent}em`] : []),
    ...(textAlign ? [`text-align: ${textAlign}`] : []),
    ...(lineHeight ? [`line-height: ${lineHeight}`] : [])
  ];
  return styles.length ? ` style="${styles.join("; ")}"` : "";
}

function writtenNoteTitleStyle(block: Extract<ContentBlock, { type: "written-note" }>): string {
  const textAlign = normalizeTextAlign(block.titleTextAlign);
  const lineHeight = normalizeLineHeight(block.titleLineHeight);
  const styles = [
    ...(textAlign ? [`text-align: ${textAlign}`] : []),
    ...(lineHeight ? [`line-height: ${lineHeight}`] : [])
  ];
  return styles.length ? ` style="${styles.join("; ")}"` : "";
}

interface NumberedNote {
  id: string;
  text: string;
  number: number;
}

function decodeHtmlAttribute(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function richHtmlSnippets(block: ContentBlock): string[] {
  if ("html" in block && typeof block.html === "string") return [block.html];
  if ("htmlItems" in block) return stringArray(block.htmlItems);
  if (block.type === "table") return tableRows(block).flat();
  return [];
}

function collectInlineNoteAttributes(html: string, addNote: (id: string, text: string) => void) {
  const refs = html.matchAll(/<sup data-type="footnote-ref" data-note-id="([^"]+)"(?: data-note-kind="(?:footnote|endnote)")?(?: data-note-text="([^"]*)")?><\/sup>/g);
  for (const ref of refs) {
    if (ref[1] && ref[2]) addNote(ref[1], decodeHtmlAttribute(ref[2]));
  }
}

function collectNumberedNotes(blocks: ContentBlock[]): NumberedNote[] {
  const notes: NumberedNote[] = [];
  const addNote = (id: string, text: string) => {
    if (notes.some((note) => note.id === id)) return;
    notes.push({ id, text, number: notes.length + 1 });
  };

  blocks.forEach((block) => {
    if ((block.type === "paragraph" || block.type === "heading") && Array.isArray(block.notes) && block.notes.length) {
      block.notes.forEach((note) => {
        if (!note || typeof note !== "object") return;
        const noteId = stringValue(note.id);
        const noteText = stringValue(note.text);
        if (noteId && noteText) addNote(noteId, noteText);
      });
    }
    richHtmlSnippets(block).forEach((html) => collectInlineNoteAttributes(html, addNote));
  });
  return notes;
}

function renderNoteRefs(html: string, notes: NumberedNote[]): string {
  if (!notes.length) return html;
  return html.replace(
    /<sup data-type="footnote-ref" data-note-id="([^"]+)"(?: data-note-kind="(?:footnote|endnote)")?(?: data-note-text="[^"]*")?><\/sup>/g,
    (_match, noteId: string) => {
      const note = notes.find((candidate) => candidate.id === noteId);
      if (!note) return "";
      const safeId = escapeHtml(note.id);
      return `<sup id="ref-${safeId}" class="footnote-ref"><a href="#note-${safeId}">${note.number}</a></sup>`;
    }
  );
}

function renderChapterNotes(notes: NumberedNote[]): string {
  if (!notes.length) return "";
  const items = notes
    .map((note) => {
      const safeId = escapeHtml(note.id);
      const text = escapeHtml(note.text).replaceAll("\n", "<br />");
      return `<li id="note-${safeId}">${text} <a href="#ref-${safeId}">back</a></li>`;
    })
    .join("");
  return `<section class="chapter-notes"><h2>Notes</h2><ol>${items}</ol></section>`;
}

export function imageSource(block: Extract<ContentBlock, { type: "image" }>, assets: ImageAsset[]): string {
  const asset = (Array.isArray(assets) ? assets : []).find((item) => item?.id === block.assetId);
  return stringValue(asset?.dataUrl) || stringValue(block.assetId);
}

function tableCells(block: Extract<ContentBlock, { type: "table" }>, row: string[], rowIndex: number, notes: NumberedNote[]): string {
  const tagName = block.headerRow && rowIndex === 0 ? "th" : "td";
  return row
    .map((cell) => {
      const content = /<\/?[a-z][\s\S]*>/i.test(cell) ? sanitizeInlineHtml(cell) : escapeHtml(cell);
      return `<${tagName}>${renderNoteRefs(content, notes)}</${tagName}>`;
    })
    .join("");
}

export function blockToHtml(block: ContentBlock, assets: ImageAsset[], notes: NumberedNote[] = []): string {
  switch (block.type) {
    case "heading":
      return `<h${normalizeHeadingLevel(block.level)}${blockStyle(block)}>${renderNoteRefs(richInlineHtml(stringValue(block.text), block.html), notes)}</h${normalizeHeadingLevel(block.level)}>`;
    case "paragraph":
      return `<p${blockStyle(block)}>${renderNoteRefs(richInlineHtml(stringValue(block.text), block.html), notes)}</p>`;
    case "blockquote":
      return `<blockquote>${renderNoteRefs(multilineInlineHtml(stringValue(block.text), block.html), notes)}</blockquote>`;
    case "ordered-list": {
      const htmlItems = stringArray(block.htmlItems);
      return `<ol${normalizeOrderedListStart(block.start) ? ` start="${normalizeOrderedListStart(block.start)}"` : ""}>${(Array.isArray(block.items) ? block.items : [])
        .filter((item) => typeof item === "string")
        .map((item, index) => `<li>${renderNoteRefs(richInlineHtml(item, htmlItems[index]), notes)}</li>`)
        .join("")}</ol>`;
    }
    case "unordered-list": {
      const htmlItems = stringArray(block.htmlItems);
      return `<ul>${(Array.isArray(block.items) ? block.items : [])
        .filter((item) => typeof item === "string")
        .map((item, index) => `<li>${renderNoteRefs(richInlineHtml(item, htmlItems[index]), notes)}</li>`)
        .join("")}</ul>`;
    }
    case "table":
      return `<table>${tableRows(block)
        .map((row, rowIndex) => `<tr>${tableCells(block, row, rowIndex, notes)}</tr>`)
        .join("")}</table>`;
    case "image": {
      const src = imageSource(block, assets);
      const captionText = stringValue(block.caption);
      const caption = captionText ? `<figcaption>${escapeHtml(captionText)}</figcaption>` : "";
      const width = normalizeImageDisplayWidth(block.displayWidth) ?? "medium";
      return `<figure class="image-block image-width-${width}"><img src="${escapeHtml(src)}" alt="${escapeHtml(stringValue(block.alt))}" />${caption}</figure>`;
    }
    case "page-break":
      return `<div class="page-break"></div>`;
    case "divider":
      return "<hr />";
    case "scene-break":
      return `<div class="scene-break">${escapeHtml(stringValue(block.marker) || "* * *")}</div>`;
    case "ornamental-break":
      return `<div class="ornamental-break">${escapeHtml(stringValue(block.ornament))}</div>`;
    case "verse":
      if (typeof block.html === "string" && block.html) {
        const content = renderNoteRefs(sanitizeInlineHtml(block.html), notes);
        return `<div class="verse-block">${/<p(?:\s|>)/i.test(content) ? content : `<p>${content}</p>`}</div>`;
      }
      return `<div class="verse-block">${stringValue(block.text)
        .split("\n")
        .map((line: string) => `<p>${escapeHtml(line)}</p>`)
        .join("")}</div>`;
    case "written-note": {
      const titleText = stringValue(block.title);
      const titleContent = sanitizeInlineOnlyEditorHtml(
        block.titleHtml,
        escapeHtml(titleText).replaceAll("\n", "<br />")
      );
      const title = titleContent
        ? `<p class="written-note-title"${writtenNoteTitleStyle(block)}>${titleContent}</p>`
        : "";
      return `<div class="written-note">${title}<blockquote>${renderNoteRefs(richInlineHtml(stringValue(block.text), block.html), notes)}</blockquote></div>`;
    }
    case "text-message":
      return `<div class="text-message-block">${(Array.isArray(block.entries) ? block.entries : [])
        .map((entry) => {
          if (!entry || typeof entry !== "object") return "";
          const direction = normalizeTextMessageDirection(entry.direction);
          const sender = typeof entry.sender === "string" ? entry.sender : "";
          const text = typeof entry.text === "string" ? entry.text : "";
          return (
            `<div class="text-message-row ${direction}">` +
            `<span class="text-message-sender">${escapeHtml(sender)}</span>` +
            `<p>${escapeHtml(text).replaceAll("\n", "<br />")}</p>` +
            `</div>`
          );
        })
        .join("")}</div>`;
  }
}

export function chapterBlocksToHtml(book: Pick<Book, "assets">, blocks: ContentBlock[]): string {
  const safeBlocks = Array.isArray(blocks) ? blocks.filter((block): block is ContentBlock => Boolean(block && typeof block === "object")) : [];
  const notes = collectNumberedNotes(safeBlocks);
  return `${safeBlocks.map((block) => blockToHtml(block, book.assets, notes)).join("")}${renderChapterNotes(notes)}`;
}

export function frontMatterSectionsToHtml(book: Book, className: string): string {
  return exportedFrontMatterItems(book)
    .map(
      (item) => `<section class="${className}" id="${escapeHtml(item.id)}">
      <h1>${escapeHtml(item.title)}</h1>
      ${chapterBlocksToHtml(book, item.content)}
    </section>`
    )
    .join("");
}
