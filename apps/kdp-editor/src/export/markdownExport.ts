import type { Book, Chapter, ContentBlock, ImageAsset } from "../domain/types";
import { normalizeHeadingLevel } from "../domain/headingLevel";
import { normalizeImageDisplayWidth } from "../domain/imageDisplayWidth";
import { normalizeOrderedListStart } from "../domain/orderedListStart";
import { normalizeTextMessageDirection } from "../domain/textMessageDirection";
import { isSafeEditorUrl, normalizeUrlForSafety } from "../editor/urlSafety";
import { exportedFrontMatterItems } from "./frontMatter";

interface MarkdownNote {
  id: string;
  label: string;
  text: string;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function tableRows(block: Extract<ContentBlock, { type: "table" }>): string[][] {
  return Array.isArray(block.rows) ? block.rows.filter(Array.isArray).map((row) => row.filter((cell) => typeof cell === "string")) : [];
}

function contentBlocks(blocks: ContentBlock[]): ContentBlock[] {
  return Array.isArray(blocks) ? blocks.filter((block): block is ContentBlock => Boolean(block && typeof block === "object")) : [];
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

function collectMarkdownNotes(blocks: ContentBlock[]): MarkdownNote[] {
  const notes: MarkdownNote[] = [];
  const addNote = (id: string, text: string) => {
    if (notes.some((note) => note.id === id)) return;
    notes.push({ id, label: `note-${notes.length + 1}`, text });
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

function stripInlineTags(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}

function markdownLinkLabel(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/]/g, "\\]");
}

function markdownLinkDestination(value: string): string {
  return value.replace(/[()<>\\]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function inlineHtmlToMarkdown(html: string): string {
  return html
    .replace(/<\/p>\s*<p\b[^>]*>/gi, "\n")
    .replace(/<\/?p\b[^>]*>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_match, _tag, text) => `**${stripInlineTags(text)}**`)
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_match, _tag, text) => `*${stripInlineTags(text)}*`)
    .replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_match, href, text) => inlineLinkMarkdown(href, text))
    .replace(/<a\b[^>]*href='([^']+)'[^>]*>([\s\S]*?)<\/a>/gi, (_match, href, text) => inlineLinkMarkdown(href, text))
    .replace(/<\/?u\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, "");
}

function inlineLinkMarkdown(href: string, text: string): string {
  const label = markdownLinkLabel(stripInlineTags(text));
  if (!isSafeEditorUrl(href)) return label;
  return `[${label}](${markdownLinkDestination(normalizeUrlForSafety(href))})`;
}

function inlineMarkdown(text: string, html: unknown, notes: MarkdownNote[]): string {
  const safeHtml = optionalString(html);
  if (!safeHtml) return text;
  return inlineHtmlToMarkdown(
    safeHtml.replace(
      /<sup data-type="footnote-ref" data-note-id="([^"]+)"(?: data-note-kind="(?:footnote|endnote)")?(?: data-note-text="[^"]*")?><\/sup>/g,
      (_match, noteId: string) => {
        const note = notes.find((candidate) => candidate.id === noteId);
        return note ? `[^${note.label}]` : "";
      }
    )
  );
}

function noteDefinitions(notes: MarkdownNote[]): string {
  return notes
    .map((note) => `[^${note.label}]: ${note.text.replace(/\n/g, "\n    ")}`)
    .join("\n");
}

function tableCellMarkdown(cell: string, notes: MarkdownNote[]): string {
  const value = /<\/?[a-z][\s\S]*>/i.test(cell) ? inlineMarkdown(cell, cell, notes) : cell;
  return value.replace(/\r?\n/g, "<br />");
}

function tableMarkdown(block: Extract<ContentBlock, { type: "table" }>, notes: MarkdownNote[]): string {
  const safeRows = tableRows(block);
  const rows = safeRows.map((row) => `| ${row.map((cell) => tableCellMarkdown(cell, notes)).join(" | ")} |`);
  if (!block.headerRow || safeRows.length === 0) return rows.join("\n");

  const columnCount = Math.max(1, safeRows[0].length);
  const separator = `| ${Array.from({ length: columnCount }, () => "---").join(" | ")} |`;
  return [rows[0], separator, ...rows.slice(1)].join("\n");
}

function imageMarkdown(block: Extract<ContentBlock, { type: "image" }>, assets: ImageAsset[]): string {
  const asset = (Array.isArray(assets) ? assets : []).find((item) => item?.id === block.assetId);
  const alt = stringValue(block.alt);
  const dataUrl = stringValue(asset?.dataUrl);
  if (!dataUrl) return `[Missing image: ${markdownLinkLabel(alt || stringValue(block.assetId))}]`;
  const lines = [`![${markdownLinkLabel(alt)}](${markdownLinkDestination(dataUrl)})`];
  const caption = stringValue(block.caption);
  if (caption) lines.push(`_${caption}_`);
  const displayWidth = normalizeImageDisplayWidth(block.displayWidth);
  if (displayWidth) lines.push(`<!-- image-width: ${displayWidth} -->`);
  return lines.join("\n");
}

function blockquoteMarkdown(block: Extract<ContentBlock, { type: "blockquote" }>, notes: MarkdownNote[]): string {
  return inlineMarkdown(stringValue(block.text), block.html, notes)
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
}

function markedBlock(type: "verse" | "written-note" | "text-message", body: string): string {
  return [`<!-- kdp-block: ${type} -->`, body, "<!-- /kdp-block -->"].join("\n");
}

function headingMarkdown(block: Extract<ContentBlock, { type: "heading" }>, notes: MarkdownNote[]): string {
  const level = normalizeHeadingLevel(block.level);
  const depth = Math.min(level + 2, 6);
  return [`<!-- kdp-heading-level: ${level} -->`, `${"#".repeat(depth)} ${inlineMarkdown(stringValue(block.text), block.html, notes)}`].join("\n");
}

function structuredListItemParagraphs(html: string | undefined, notes: MarkdownNote[]): string[] | null {
  if (!html) return null;
  const paragraphs = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)];
  if (!paragraphs.length || html.replace(/<p\b[^>]*>[\s\S]*?<\/p>/gi, "").trim()) return null;
  return paragraphs.map((paragraph) => inlineMarkdown("", paragraph[1], notes));
}

function listItemMarkdown(marker: string, text: string, html: string | undefined, notes: MarkdownNote[]): string {
  const paragraphs = structuredListItemParagraphs(html, notes);
  const indent = " ".repeat(marker.length);
  if (paragraphs) {
    return paragraphs
      .map((paragraph, paragraphIndex) =>
        paragraph
          .split("\n")
          .map((line, lineIndex) => (paragraphIndex === 0 && lineIndex === 0 ? `${marker}${line}` : `${indent}${line}`))
          .join("\n")
      )
      .join("\n\n");
  }
  return inlineMarkdown(text, html, notes)
    .split("\n")
    .map((line, index) => (index === 0 ? `${marker}${line}` : `${indent}${line}`))
    .join("\n");
}

function blockToMarkdown(block: ContentBlock, notes: MarkdownNote[] = [], assets: ImageAsset[] = []): string {
  switch (block.type) {
    case "heading":
      return headingMarkdown(block, notes);
    case "paragraph":
      return inlineMarkdown(stringValue(block.text), block.html, notes);
    case "blockquote":
      return blockquoteMarkdown(block, notes);
    case "ordered-list": {
      const htmlItems = stringArray(block.htmlItems);
      return (Array.isArray(block.items) ? block.items : [])
        .filter((item) => typeof item === "string")
        .map((item, index) =>
          listItemMarkdown(
            `${(normalizeOrderedListStart(block.start) ?? 1) + index}. `,
            item,
            htmlItems[index],
            notes
          )
        )
        .join("\n");
    }
    case "unordered-list": {
      const htmlItems = stringArray(block.htmlItems);
      return (Array.isArray(block.items) ? block.items : [])
        .filter((item) => typeof item === "string")
        .map((item, index) => listItemMarkdown("- ", item, htmlItems[index], notes))
        .join("\n");
    }
    case "table":
      return tableMarkdown(block, notes);
    case "image":
      return imageMarkdown(block, assets);
    case "page-break":
      return "<!-- page-break -->";
    case "divider":
      return "---";
    case "scene-break":
      return stringValue(block.marker) || "* * *";
    case "ornamental-break":
      return stringValue(block.ornament);
    case "verse":
      return markedBlock("verse", inlineMarkdown(stringValue(block.text), block.html, notes));
    case "written-note": {
      const lines: string[] = [];
      const title = stringValue(block.title);
      const text = stringValue(block.text);
      const titleMarkdown = inlineMarkdown(title, block.titleHtml, notes);
      if (titleMarkdown) lines.push(...titleMarkdown.split("\n").map((line) => `> ${line}`));
      if (titleMarkdown && text) lines.push(">");
      lines.push(...inlineMarkdown(text, block.html, notes).split("\n").map((line) => `> ${line}`));
      return markedBlock("written-note", lines.join("\n"));
    }
    case "text-message":
      return markedBlock("text-message", (Array.isArray(block.entries) ? block.entries : [])
        .flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const sender = typeof entry.sender === "string" && entry.sender ? entry.sender : "Unknown";
          const text = typeof entry.text === "string" ? entry.text : "";
          return [
            `> [${sender}] <!-- direction: ${normalizeTextMessageDirection(entry.direction)} -->`,
            ...text.split("\n").map((line) => `> ${line}`),
            ">"
          ];
        })
        .join("\n"));
  }
}

export function exportMarkdown(book: Book): string {
  const parts = [`# ${stringValue(book.title)}`, "<!-- kdp-export: book -->", stringValue(book.subtitle), stringValue(book.author)].filter(Boolean);

  for (const item of exportedFrontMatterItems(book)) {
    const content = contentBlocks(item.content);
    const notes = collectMarkdownNotes(content);
    const body = content.map((block) => blockToMarkdown(block, notes, book.assets)).join("\n\n");
    const definitions = noteDefinitions(notes);
    parts.push(`## ${stringValue(item.title)}`);
    parts.push([body, definitions].filter(Boolean).join("\n\n"));
  }

  for (const chapter of Array.isArray(book.chapters) ? book.chapters.filter((item): item is Chapter => hasStringId(item)) : []) {
    const content = contentBlocks(chapter.content);
    const notes = collectMarkdownNotes(content);
    const body = content.map((block) => blockToMarkdown(block, notes, book.assets)).join("\n\n");
    const definitions = noteDefinitions(notes);
    parts.push(`## ${stringValue(chapter.title)}`);
    parts.push([body, definitions].filter(Boolean).join("\n\n"));
  }

  return `${parts.join("\n\n")}\n`;
}
