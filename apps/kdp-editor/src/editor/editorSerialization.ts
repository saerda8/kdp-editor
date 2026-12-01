import type { JSONContent } from "@tiptap/react";
import { normalizeHeadingLevel } from "../domain/headingLevel";
import { normalizeImageDisplayWidth } from "../domain/imageDisplayWidth";
import { normalizeOrderedListStart } from "../domain/orderedListStart";
import { normalizeFirstLineIndent, normalizeLineHeight, normalizeTextAlign } from "../domain/textFormatting";
import { normalizeTextMessageDirection } from "../domain/textMessageDirection";
import type { ContentBlock, ImageAsset, ManuscriptNote, TextAlign } from "../domain/types";
import { isSafeImageSrc, sanitizeEditorHtml, sanitizeInlineOnlyEditorHtml } from "./htmlSanitizer";
import { isSafeEditorUrl, normalizeUrlForSafety } from "./urlSafety";

export interface EditorContentUpdate {
  content: ContentBlock[];
  assets: ImageAsset[];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function storedHtmlOrText(html: unknown, text: unknown): string {
  return optionalString(html) ?? escapeHtml(stringValue(text));
}

function childContent(node?: JSONContent): JSONContent[] {
  return Array.isArray(node?.content) ? node.content : [];
}

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function existingId(previousBlocks: ContentBlock[], index: number, prefix = "block"): string {
  return previousBlocks[index]?.id ?? id(prefix);
}

function isSafeBlockId(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]+$/.test(value);
}

function blockId(node: JSONContent, previousBlocks: ContentBlock[], index: number): string {
  if (isSafeBlockId(node.attrs?.blockId)) {
    return node.attrs.blockId;
  }
  return existingId(previousBlocks, index);
}

function hasBlockId(node: JSONContent): boolean {
  return isSafeBlockId(node.attrs?.blockId);
}

function firstLineIndent(node: JSONContent): number | undefined {
  return normalizeFirstLineIndent(node.attrs?.firstLineIndent);
}

function textAlignValue(value: unknown): TextAlign | undefined {
  return normalizeTextAlign(value);
}

function textAlign(node: JSONContent): TextAlign | undefined {
  return textAlignValue(node.attrs?.textAlign);
}

function lineHeightValue(value: unknown): string | undefined {
  return normalizeLineHeight(value);
}

function lineHeight(node: JSONContent): string | undefined {
  return lineHeightValue(node.attrs?.lineHeight);
}

function orderedListStart(node: JSONContent): number | undefined {
  return normalizeOrderedListStart(node.attrs?.start);
}

function imageAssetId(node: JSONContent): string | undefined {
  const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
  if (!isSafeImageSrc(src)) return undefined;
  if (typeof node.attrs?.assetId === "string" && node.attrs.assetId) return node.attrs.assetId;
  return normalizeUrlForSafety(src);
}

function imageMimeTypeFromDataUrl(value: string): string | null {
  const match = value.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
  return match ? match[1].toLowerCase() : null;
}

function imageExtensionFromMimeType(mimeType: string): string {
  if (mimeType === "image/jpeg") return "jpg";
  const subtype = mimeType.split("/")[1]?.replace("svg+xml", "svg");
  return subtype || "image";
}

function positiveNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function blockStyleAttribute(styles: string[]): string {
  return styles.length ? ` style="${styles.join("; ")}"` : "";
}

function paragraphStyleAttribute(node: JSONContent): string {
  const indent = firstLineIndent(node);
  const alignment = textAlign(node);
  const height = lineHeight(node);
  return blockStyleAttribute([
    ...(indent ? [`text-indent: ${indent}em`] : []),
    ...(alignment ? [`text-align: ${alignment}`] : []),
    ...(height ? [`line-height: ${height}`] : [])
  ]);
}

function textContent(node?: JSONContent): string {
  if (!node) return "";
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  return childContent(node).map(textContent).join("");
}

function listItemText(node: JSONContent): string {
  const parts: string[] = [];
  childContent(node).forEach((child) => {
    if (child.type === "paragraph") {
      const text = textContent(child).trim();
      if (text) parts.push(text);
      return;
    }
    if (child.type === "orderedList" || child.type === "bulletList") {
      childContent(child).forEach((item) => {
        const text = listItemText(item).trim();
        if (text) parts.push(text);
      });
      return;
    }
    const text = textContent(child).trim();
    if (text) parts.push(text);
  });
  return parts.join(" ");
}

const SAFE_INLINE_STYLE_VALUE = /^[#(),.%\w\s"'-]+$/;

function safeInlineStyleValue(value: string): boolean {
  return Boolean(value && SAFE_INLINE_STYLE_VALUE.test(value) && !/url\s*\(|expression\s*\(/i.test(value));
}

function renderMarkedText(text: string, marks: JSONContent["marks"] = []): string {
  const safeMarks = Array.isArray(marks) ? marks : [];
  return safeMarks.reduce((value, mark) => {
    if (mark.type === "bold") return `<strong>${value}</strong>`;
    if (mark.type === "italic") return `<em>${value}</em>`;
    if (mark.type === "underline") return `<u>${value}</u>`;
    if (mark.type === "code") return `<code>${value}</code>`;
    if (mark.type === "textStyle") {
      const styles = [];
      if (typeof mark.attrs?.fontFamily === "string" && safeInlineStyleValue(mark.attrs.fontFamily)) {
        styles.push(`font-family: ${escapeHtml(mark.attrs.fontFamily)}`);
      }
      if (typeof mark.attrs?.fontSize === "string" && Number.parseFloat(mark.attrs.fontSize) > 0 && safeInlineStyleValue(mark.attrs.fontSize)) {
        styles.push(`font-size: ${escapeHtml(mark.attrs.fontSize)}`);
      }
      if (typeof mark.attrs?.color === "string" && safeInlineStyleValue(mark.attrs.color)) {
        styles.push(`color: ${escapeHtml(mark.attrs.color)}`);
      }
      if (typeof mark.attrs?.backgroundColor === "string" && safeInlineStyleValue(mark.attrs.backgroundColor)) {
        styles.push(`background-color: ${escapeHtml(mark.attrs.backgroundColor)}`);
      }
      return styles.length ? `<span style="${styles.join("; ")}">${value}</span>` : value;
    }
    if (mark.type === "link") {
      const href = String(mark.attrs?.href ?? "");
      return isSafeEditorUrl(href) ? `<a href="${escapeHtml(normalizeUrlForSafety(href))}">${value}</a>` : `<a>${value}</a>`;
    }
    return value;
  }, escapeHtml(text));
}

function manuscriptNotes(notes: ManuscriptNote[] | undefined): ManuscriptNote[] {
  return Array.isArray(notes)
    ? notes.filter((note): note is ManuscriptNote => Boolean(note && typeof note === "object" && typeof note.id === "string"))
    : [];
}

function noteTextAttribute(notes: ManuscriptNote[] | undefined, noteId: string): string {
  const note = manuscriptNotes(notes).find((item) => item.id === noteId);
  return typeof note?.text === "string" ? note.text : "";
}

function noteKindAttribute(notes: ManuscriptNote[] | undefined, noteId: string): ManuscriptNote["kind"] {
  const kind = manuscriptNotes(notes).find((note) => note.id === noteId)?.kind;
  return kind === "endnote" ? "endnote" : "footnote";
}

function renderFootnoteReference(noteId: string, noteText = "", includeText = false, noteKind: ManuscriptNote["kind"] = "footnote"): string {
  const kindAttr = noteKind === "endnote" ? ` data-note-kind="${noteKind}"` : "";
  const textAttr = includeText && noteText ? ` data-note-text="${escapeHtml(noteText)}"` : "";
  return `<sup data-type="footnote-ref" data-note-id="${escapeHtml(noteId)}"${kindAttr}${textAttr}></sup>`;
}

function collectInlineNotes(content?: JSONContent[]): ManuscriptNote[] | undefined {
  const notes: ManuscriptNote[] = [];

  (Array.isArray(content) ? content : []).forEach((node) => {
    if (node.type !== "footnoteReference") return;
    const noteId = typeof node.attrs?.noteId === "string" && node.attrs.noteId ? node.attrs.noteId : id("note");
    if (notes.some((note) => note.id === noteId)) return;
    notes.push({
      id: noteId,
      kind: node.attrs?.noteKind === "endnote" ? "endnote" : "footnote",
      text: typeof node.attrs?.noteText === "string" ? node.attrs.noteText : ""
    });
  });

  return notes.length ? notes : undefined;
}

function renderInline(nodes: JSONContent[] = [], includeNoteText = false): string {
  return (Array.isArray(nodes) ? nodes : [])
    .map((node) => {
      if (node.type === "text") return renderMarkedText(node.text ?? "", node.marks);
      if (node.type === "hardBreak") return "<br />";
      if (node.type === "footnoteReference") {
        const noteId = typeof node.attrs?.noteId === "string" && node.attrs.noteId ? node.attrs.noteId : id("note");
        const noteText = typeof node.attrs?.noteText === "string" ? node.attrs.noteText : "";
        const noteKind = node.attrs?.noteKind === "endnote" ? "endnote" : "footnote";
        return renderFootnoteReference(noteId, noteText, includeNoteText, noteKind);
      }
      if (node.type === "image") {
        const rawSrc = String(node.attrs?.src ?? "");
        if (!isSafeImageSrc(rawSrc)) return "";
        const src = escapeHtml(normalizeUrlForSafety(rawSrc));
        const alt = escapeHtml(String(node.attrs?.alt ?? ""));
        return `<img src="${src}" alt="${alt}" />`;
      }
      return renderInline(childContent(node), includeNoteText);
    })
    .join("");
}

function renderListItemContent(item: JSONContent): string {
  return childContent(item)
    .map((child) => {
      if (child.type === "paragraph") return `<p${paragraphStyleAttribute(child)}>${renderInline(childContent(child))}</p>`;
      if (child.type === "orderedList" || child.type === "bulletList") return renderNestedList(child);
      return renderInline(childContent(child));
    })
    .join("");
}

function renderNestedList(node: JSONContent): string {
  const tagName = node.type === "orderedList" ? "ol" : "ul";
  const start = node.type === "orderedList" ? orderedListStart(node) : undefined;
  const items = childContent(node)
    .filter((child) => child.type === "listItem")
    .map((item) => `<li>${renderListItemContent(item)}</li>`)
    .join("");
  return `<${tagName}${start !== undefined ? ` start="${start}"` : ""}>${items}</${tagName}>`;
}

function blockquoteText(node: JSONContent): string {
  const children = childContent(node);
  if (!children.length) return textContent(node);
  return children.map(textContent).join("\n");
}

function renderHeadingBlock(node: JSONContent, allowNotes = false): string {
      const level = normalizeHeadingLevel(node.attrs?.level);
  return `<h${level}${paragraphStyleAttribute(node)}>${renderInline(childContent(node), allowNotes)}</h${level}>`;
}

function blockquoteHtml(node: JSONContent): string {
  const children = childContent(node);
  if (!children.length) return renderInline(childContent(node), true);
  if (children.some((child) => child.type === "paragraph" || child.type === "heading")) {
    return children
      .map((child) =>
        child.type === "paragraph"
          ? `<p${paragraphStyleAttribute(child)}>${renderInline(childContent(child), true)}</p>`
          : child.type === "heading"
            ? renderHeadingBlock(child, true)
          : renderInline(childContent(child), true)
      )
      .join("");
  }
  return children.map((child) => renderInline(childContent(child), true)).join("<br />");
}

function isMeaningfulListItem(item: JSONContent): boolean {
  const text = listItemText(item).trim();
  if (text) return true;
  return childContent(item).some((child) => {
    if (child.type === "image") return true;
    if (child.type === "orderedList" || child.type === "bulletList") {
      return childContent(child).some((nestedItem) => isMeaningfulListItem(nestedItem));
    }
    return false;
  });
}

function listItems(node: JSONContent): { items: string[]; htmlItems: string[] } {
  const items = childContent(node).filter(isMeaningfulListItem);
  return {
    items: items.map(listItemText),
    htmlItems: items.map((item) => {
      const children = childContent(item);
      const paragraphs = children.filter((child) => child.type === "paragraph");
      const hasNestedList = children.some((child) => child.type === "orderedList" || child.type === "bulletList");
      const hasParagraphStyle = paragraphs.some((paragraph) => paragraphStyleAttribute(paragraph));
      if (hasNestedList || hasParagraphStyle || paragraphs.length > 1) {
        return renderListItemContent(item);
      }
      return paragraphs.map((paragraph) => renderInline(childContent(paragraph))).join("<br />");
    })
  };
}

function hasBlockHtml(value?: string): boolean {
  return Boolean(value && /<(?:p|ol|ul|blockquote|table|div|h[1-4])(?:\s|>)/i.test(value));
}

function listItemEditorHtml(text: string, html?: string): string {
  const content = sanitizeEditorHtml(html ?? escapeHtml(text));
  return hasBlockHtml(html) ? content : `<p>${content}</p>`;
}

function blockquoteEditorHtml(block: Extract<ContentBlock, { type: "blockquote" }>): string {
  const html = optionalString(block.html);
  const content = sanitizeEditorHtml(storedHtmlOrText(block.html, block.text));
  return hasBlockHtml(html) ? content : `<p>${content}</p>`;
}

function isRichCell(cell: JSONContent): boolean {
  const children = childContent(cell);
  if (children.length === 0) return false;
  if (children.length > 1) return true;
  const firstChild = children[0];
  if (firstChild.type !== "paragraph") return true;
  if (paragraphStyleAttribute(firstChild)) return true;
  const inlineNodes = childContent(firstChild);
  return inlineNodes.some((node) => {
    if (node.type !== "text") return true;
    if (node.marks && node.marks.length > 0) return true;
    return false;
  });
}

function renderTableCellContent(cell: JSONContent): string {
  const children = childContent(cell);
  if (children.length === 1 && children[0].type === "paragraph") {
    const styleAttribute = paragraphStyleAttribute(children[0]);
    if (styleAttribute) return `<p${styleAttribute}>${renderInline(childContent(children[0]), true)}</p>`;
    return renderInline(childContent(children[0]), true);
  }
  return children
    .map((child) => {
      if (child.type === "paragraph") {
        return `<p${paragraphStyleAttribute(child)}>${renderInline(childContent(child), true)}</p>`;
      }
      if (child.type === "heading") return renderHeadingBlock(child, true);
      if (child.type === "text" || child.type === "hardBreak" || child.type === "footnoteReference" || child.type === "image") {
        return renderInline([child], true);
      }
      return renderInline(childContent(child), true);
    })
    .join("");
}

function tableRows(node: JSONContent): string[][] {
  return childContent(node)
    .filter((row) => row.type === "tableRow")
    .map((row) =>
      childContent(row)
        .filter((cell) => cell.type === "tableCell" || cell.type === "tableHeader")
        .map((cell) => {
          if (isRichCell(cell)) {
            return renderTableCellContent(cell).trim();
          }
          return textContent(cell).trim();
        })
    );
}

function hasHeaderRow(node: JSONContent): boolean {
  const firstRow = childContent(node).find((row) => row.type === "tableRow");
  const cells = childContent(firstRow);
  return Boolean(cells.length && cells.every((cell) => cell.type === "tableHeader"));
}

function textMessageEntries(
  node: JSONContent,
  previousBlock?: Extract<ContentBlock, { type: "text-message" }>
): Extract<ContentBlock, { type: "text-message" }>["entries"] {
  const rawEntries = Array.isArray(node.attrs?.entries) ? node.attrs.entries : [];
  return rawEntries.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const previousEntry = previousBlock?.entries[index];
    return [
      {
        id: typeof entry.id === "string" && entry.id ? entry.id : previousEntry?.id ?? id("msg"),
        sender: typeof entry.sender === "string" ? entry.sender : previousEntry?.sender ?? "",
        direction: normalizeTextMessageDirection(entry.direction),
        text: typeof entry.text === "string" ? entry.text : previousEntry?.text ?? ""
      }
    ];
  });
}

function textMessageEntriesAttribute(entries: Extract<ContentBlock, { type: "text-message" }>["entries"]): string {
  return escapeHtml(JSON.stringify(entries.map((entry) => ({ ...entry, direction: normalizeTextMessageDirection(entry.direction) }))));
}

function renderTextMessageEditorHtml(block: Extract<ContentBlock, { type: "text-message" }>): string {
  const entries = (Array.isArray(block.entries) ? block.entries : []).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    return [
      {
        id: typeof entry.id === "string" && entry.id ? entry.id : id("msg"),
        sender: typeof entry.sender === "string" ? entry.sender : "",
        direction: normalizeTextMessageDirection(entry.direction),
        text: typeof entry.text === "string" ? entry.text : ""
      }
    ];
  });
  const rows = entries
    .map((entry) => {
      return (
        `<div data-entry-id="${escapeHtml(entry.id)}" data-direction="${entry.direction}" class="text-message-editor-row ${entry.direction}">` +
        `<span class="text-message-editor-sender">${escapeHtml(entry.sender)}</span>` +
        `<p>${escapeHtml(entry.text).replaceAll("\n", "<br />")}</p>` +
        "</div>"
      );
    })
    .join("");
  return `<div data-block-id="${escapeHtml(stringValue(block.id))}" data-type="text-message" data-entries="${textMessageEntriesAttribute(entries)}">${rows}</div>`;
}

function hydrateFootnoteRefs(html: string, notes?: ManuscriptNote[]): string {
  if (!notes?.length) return html;

  return html.replace(
    /<sup data-type="footnote-ref" data-note-id="([^"]+)"(?: data-note-kind="(?:footnote|endnote)")?(?: data-note-text="[^"]*")?><\/sup>/g,
    (_match, noteId: string) => renderFootnoteReference(noteId, noteTextAttribute(notes, noteId), true, noteKindAttribute(notes, noteId))
  );
}

export function editorJsonToContentBlocks(json: JSONContent, previousBlocks: ContentBlock[] = []): ContentBlock[] {
  const nodes = childContent(json);
  const blocks: ContentBlock[] = [];

  nodes.forEach((node) => {
    const blockIndex = blocks.length;

    if (node.type === "heading") {
      const notes = collectInlineNotes(childContent(node));
      blocks.push({
        id: blockId(node, previousBlocks, blockIndex),
        type: "heading",
        level: normalizeHeadingLevel(node.attrs?.level),
        text: textContent(node),
        html: renderInline(childContent(node)),
        ...(notes ? { notes } : {}),
        textAlign: textAlign(node),
        lineHeight: lineHeight(node)
      });
      return;
    }

    if (node.type === "paragraph") {
      const text = textContent(node);
      const html = renderInline(childContent(node));
      const notes = collectInlineNotes(childContent(node));
      if (text || html || hasBlockId(node)) {
        blocks.push({
          id: blockId(node, previousBlocks, blockIndex),
          type: "paragraph",
          text,
          html,
          ...(notes ? { notes } : {}),
          firstLineIndent: firstLineIndent(node),
          textAlign: textAlign(node),
          lineHeight: lineHeight(node)
        });
      }
      return;
    }

    if (node.type === "blockquote") {
      blocks.push({
        id: blockId(node, previousBlocks, blockIndex),
        type: "blockquote",
        text: blockquoteText(node),
        html: blockquoteHtml(node)
      });
      return;
    }

    if (node.type === "orderedList") {
      const { items, htmlItems } = listItems(node);
      if (!items.length) return;
      const start = orderedListStart(node);
      blocks.push({
        id: blockId(node, previousBlocks, blockIndex),
        type: "ordered-list",
        items,
        htmlItems,
        ...(start !== undefined ? { start } : {})
      });
      return;
    }

    if (node.type === "bulletList") {
      const { items, htmlItems } = listItems(node);
      if (!items.length) return;
      blocks.push({ id: blockId(node, previousBlocks, blockIndex), type: "unordered-list", items, htmlItems });
      return;
    }

    if (node.type === "image") {
      const assetId = imageAssetId(node);
      if (!assetId) return;
      const caption = typeof node.attrs?.caption === "string" && node.attrs.caption ? node.attrs.caption : undefined;
      const displayWidth = normalizeImageDisplayWidth(node.attrs?.displayWidth);
      blocks.push({
        id: blockId(node, previousBlocks, blockIndex),
        type: "image",
        assetId,
        alt: String(node.attrs?.alt ?? ""),
        ...(caption ? { caption } : {}),
        ...(displayWidth ? { displayWidth } : {})
      });
      return;
    }

    if (node.type === "table") {
      const headerRow = hasHeaderRow(node);
      blocks.push({
        id: blockId(node, previousBlocks, blockIndex),
        type: "table",
        rows: tableRows(node),
        ...(headerRow ? { headerRow } : {})
      });
      return;
    }

    if (node.type === "pageBreak") {
      blocks.push({ id: blockId(node, previousBlocks, blockIndex), type: "page-break" });
      return;
    }

    if (node.type === "horizontalRule") {
      blocks.push({ id: blockId(node, previousBlocks, blockIndex), type: "divider" });
      return;
    }

    if (node.type === "sceneBreak") {
      const marker = typeof node.attrs?.marker === "string" && node.attrs.marker ? node.attrs.marker : undefined;
      blocks.push({ id: blockId(node, previousBlocks, blockIndex), type: "scene-break", ...(marker ? { marker } : {}) });
      return;
    }

    if (node.type === "ornamentalBreak") {
      blocks.push({
        id: blockId(node, previousBlocks, blockIndex),
        type: "ornamental-break",
        ornament: String(node.attrs?.ornament ?? "")
      });
      return;
    }

    if (node.type === "verseBlock") {
      const lines = childContent(node);
      const text = lines.map((line) => textContent(line)).join("\n");
      const hasParagraphs = lines.some((line) => line.type === "paragraph");
      const html = hasParagraphs
        ? lines
            .map((line) =>
              line.type === "paragraph"
                ? `<p${paragraphStyleAttribute(line)}>${renderInline(childContent(line))}</p>`
                : renderInline([line])
            )
            .join("")
        : lines.map((line) => renderInline([line])).join("<br />");
      blocks.push({
        id: blockId(node, previousBlocks, blockIndex),
        type: "verse",
        text,
        ...(html ? { html } : {})
      });
      return;
    }

    if (node.type === "writtenNote") {
      const children = childContent(node);
      const titleNode = children[0]?.type === "heading" ? children[0] : undefined;
      const firstChildTitle = titleNode ? textContent(titleNode) : undefined;
      const title =
        typeof node.attrs?.title === "string" && node.attrs.title
          ? node.attrs.title
          : firstChildTitle || undefined;
      const bodyChildren = firstChildTitle && title === firstChildTitle ? children.slice(1) : children;
      const renderedTitleHtml = titleNode ? renderInline(childContent(titleNode)) : "";
      const plainTitleHtml = firstChildTitle ? escapeHtml(firstChildTitle).replaceAll("\n", "<br />") : "";
      const titleHtml = renderedTitleHtml && renderedTitleHtml !== plainTitleHtml ? renderedTitleHtml : undefined;
      const titleTextAlign = titleNode ? textAlign(titleNode) : undefined;
      const titleLineHeight = titleNode ? lineHeight(titleNode) : undefined;
      const text = bodyChildren.map(textContent).filter(Boolean).join("\n");
      const hasParagraphs = bodyChildren.some((child) => child.type === "paragraph");
      const html = hasParagraphs
        ? bodyChildren
            .map((child) =>
              child.type === "paragraph"
                ? `<p${paragraphStyleAttribute(child)}>${renderInline(childContent(child))}</p>`
                : renderInline(childContent(child))
            )
            .filter(Boolean)
            .join("")
        : bodyChildren
            .map((child) => renderInline(childContent(child)))
            .filter(Boolean)
            .join("<br />");
      blocks.push({
        id: blockId(node, previousBlocks, blockIndex),
        type: "written-note",
        text,
        ...(html ? { html } : {}),
        ...(title ? { title } : {}),
        ...(titleHtml ? { titleHtml } : {}),
        ...(titleTextAlign ? { titleTextAlign } : {}),
        ...(titleLineHeight ? { titleLineHeight } : {})
      });
      return;
    }

    if (node.type === "textMessage") {
      const previousBlock = previousBlocks[blockIndex]?.type === "text-message" ? previousBlocks[blockIndex] : undefined;
      const entries = textMessageEntries(node, previousBlock);
      blocks.push({
        id: blockId(node, previousBlocks, blockIndex),
        type: "text-message",
        entries: entries.length
          ? entries
          : [
              { id: previousBlock?.entries[0]?.id ?? id("msg"), sender: "A", direction: "incoming", text: "" },
              { id: previousBlock?.entries[1]?.id ?? id("msg"), sender: "B", direction: "outgoing", text: "" }
            ]
      });
      return;
    }
  });

  return blocks.length ? blocks : [{ id: previousBlocks[0]?.id ?? id("block"), type: "paragraph", text: "" }];
}

function recoverImageAssets(json: JSONContent): ImageAsset[] {
  const assets = new Map<string, ImageAsset>();
  const visit = (node: JSONContent) => {
    if (node.type === "image") {
      const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
      const mimeType = isSafeImageSrc(src) ? imageMimeTypeFromDataUrl(src) : null;
      const assetId = typeof node.attrs?.assetId === "string" && node.attrs.assetId ? node.attrs.assetId : "";
      if (assetId && mimeType) {
        const name =
          typeof node.attrs?.assetName === "string" && node.attrs.assetName
            ? node.attrs.assetName
            : `${assetId}.${imageExtensionFromMimeType(mimeType)}`;
        assets.set(assetId, {
          id: assetId,
          name,
          mimeType,
          dataUrl: src,
          ...(positiveNumber(node.attrs?.assetWidth) ? { width: positiveNumber(node.attrs?.assetWidth) } : {}),
          ...(positiveNumber(node.attrs?.assetHeight) ? { height: positiveNumber(node.attrs?.assetHeight) } : {})
        });
      }
    }
    childContent(node).forEach(visit);
  };

  visit(json);
  return [...assets.values()];
}

export function editorJsonToContentUpdate(json: JSONContent, previousBlocks: ContentBlock[] = []): EditorContentUpdate {
  return {
    content: editorJsonToContentBlocks(json, previousBlocks),
    assets: recoverImageAssets(json)
  };
}

export function blocksToEditorHtml(blocks: ContentBlock[], assets: ImageAsset[] = []): string {
  const safeAssets = Array.isArray(assets) ? assets.filter((asset): asset is ImageAsset => Boolean(asset && typeof asset === "object")) : [];
  const safeBlocks = Array.isArray(blocks) ? blocks.filter((block): block is ContentBlock => Boolean(block && typeof block === "object")) : [];
  const assetMap = new Map(safeAssets.map((asset) => [asset.id, asset]));

  return safeBlocks
    .map((block) => {
      const safeBlockId = escapeHtml(stringValue(block.id));
      if (block.type === "paragraph") {
        const styles = [
          ...(normalizeFirstLineIndent(block.firstLineIndent) ? [`text-indent: ${normalizeFirstLineIndent(block.firstLineIndent)}em`] : []),
          ...(textAlignValue(block.textAlign) ? [`text-align: ${textAlignValue(block.textAlign)}`] : []),
          ...(lineHeightValue(block.lineHeight) ? [`line-height: ${lineHeightValue(block.lineHeight)}`] : [])
        ];
        const content = hydrateFootnoteRefs(storedHtmlOrText(block.html, block.text), block.notes);
        return `<p data-block-id="${safeBlockId}"${blockStyleAttribute(styles)}>${sanitizeEditorHtml(content)}</p>`;
      }
      if (block.type === "heading") {
        const level = normalizeHeadingLevel(block.level);
        const styles = [
          ...(textAlignValue(block.textAlign) ? [`text-align: ${textAlignValue(block.textAlign)}`] : []),
          ...(lineHeightValue(block.lineHeight) ? [`line-height: ${lineHeightValue(block.lineHeight)}`] : [])
        ];
        const content = hydrateFootnoteRefs(storedHtmlOrText(block.html, block.text), block.notes);
        return `<h${level} data-block-id="${safeBlockId}"${blockStyleAttribute(styles)}>${sanitizeEditorHtml(content)}</h${level}>`;
      }
      if (block.type === "blockquote") return `<blockquote data-block-id="${safeBlockId}">${blockquoteEditorHtml(block)}</blockquote>`;
      if (block.type === "ordered-list") {
        const start = normalizeOrderedListStart(block.start);
        const startAttribute = start ? ` start="${start}"` : "";
        const htmlItems = Array.isArray(block.htmlItems) ? block.htmlItems : [];
        return `<ol data-block-id="${safeBlockId}"${startAttribute}>${(Array.isArray(block.items) ? block.items : [])
          .flatMap((item, index) => (typeof item === "string" ? [`<li>${listItemEditorHtml(item, optionalString(htmlItems[index]))}</li>`] : []))
          .join("")}</ol>`;
      }
      if (block.type === "unordered-list") {
        const htmlItems = Array.isArray(block.htmlItems) ? block.htmlItems : [];
        return `<ul data-block-id="${safeBlockId}">${(Array.isArray(block.items) ? block.items : [])
          .flatMap((item, index) => (typeof item === "string" ? [`<li>${listItemEditorHtml(item, optionalString(htmlItems[index]))}</li>`] : []))
          .join("")}</ul>`;
      }
      if (block.type === "image") {
        const asset = assetMap.get(block.assetId);
        const assetId = stringValue(block.assetId);
        const rawSrc = stringValue(asset?.dataUrl) || assetId;
        if (!isSafeImageSrc(rawSrc)) return `<p data-block-id="${safeBlockId}"></p>`;
        const src = escapeHtml(normalizeUrlForSafety(rawSrc));
        const caption = stringValue(block.caption);
        const captionAttr = caption ? ` data-caption="${escapeHtml(caption)}"` : "";
        const displayWidth = normalizeImageDisplayWidth(block.displayWidth);
        const widthAttr = displayWidth ? ` data-display-width="${displayWidth}"` : "";
        const assetWidth = positiveNumber(asset?.width);
        const assetHeight = positiveNumber(asset?.height);
        const assetAttrs = asset
          ? ` data-asset-name="${escapeHtml(stringValue(asset.name))}" data-asset-mime="${escapeHtml(stringValue(asset.mimeType))}"` +
            `${assetWidth ? ` data-asset-width="${assetWidth}"` : ""}` +
            `${assetHeight ? ` data-asset-height="${assetHeight}"` : ""}`
          : "";
        return `<img data-block-id="${safeBlockId}" data-asset-id="${escapeHtml(assetId)}"${assetAttrs} src="${src}" alt="${escapeHtml(stringValue(block.alt))}"${captionAttr}${widthAttr} />`;
      }
      if (block.type === "table") {
        return `<table data-block-id="${safeBlockId}"><tbody>${(Array.isArray(block.rows) ? block.rows : [])
          .map((row, rowIndex) => {
            const cellTag = block.headerRow && rowIndex === 0 ? "th" : "td";
            return `<tr>${(Array.isArray(row) ? row : [])
              .map((cell) => {
                const content = sanitizeEditorHtml(stringValue(cell));
                const wrapped = hasBlockHtml(cell) ? content : `<p>${content}</p>`;
                return `<${cellTag}>${wrapped}</${cellTag}>`;
              })
              .join("")}</tr>`;
          })
          .join("")}</tbody></table>`;
      }
      if (block.type === "page-break") return `<div data-block-id="${safeBlockId}" data-type="page-break"></div>`;
      if (block.type === "scene-break") {
        const marker = stringValue(block.marker);
        const markerAttr = marker ? ` data-marker="${escapeHtml(marker)}"` : "";
        return `<div data-block-id="${safeBlockId}" data-type="scene-break"${markerAttr}></div>`;
      }
      if (block.type === "ornamental-break") {
        return `<div data-block-id="${safeBlockId}" data-type="ornamental-break" data-ornament="${escapeHtml(stringValue(block.ornament))}"></div>`;
      }
      if (block.type === "verse") {
        const content = sanitizeEditorHtml(storedHtmlOrText(block.html, block.text).replaceAll("\n", "<br />"));
        return `<div data-block-id="${safeBlockId}" data-type="verse">${content}</div>`;
      }
      if (block.type === "written-note") {
        const title = stringValue(block.title);
        const titleContent = sanitizeInlineOnlyEditorHtml(block.titleHtml, escapeHtml(title).replaceAll("\n", "<br />"));
        const titleStyles = [
          ...(textAlignValue(block.titleTextAlign) ? [`text-align: ${textAlignValue(block.titleTextAlign)}`] : []),
          ...(lineHeightValue(block.titleLineHeight) ? [`line-height: ${lineHeightValue(block.titleLineHeight)}`] : [])
        ];
        const titleHtml = titleContent ? `<h3${blockStyleAttribute(titleStyles)}>${titleContent}</h3>` : "";
        const content = sanitizeEditorHtml(storedHtmlOrText(block.html, block.text).replaceAll("\n", "<br />"));
        return `<div data-block-id="${safeBlockId}" data-type="written-note">${titleHtml}${content}</div>`;
      }
      if (block.type === "text-message") {
        return renderTextMessageEditorHtml(block);
      }
      return `<hr data-block-id="${safeBlockId}" />`;
    })
    .join("");
}
