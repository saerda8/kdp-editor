import { isOrnamentPresetText } from "../editor/ornamentPresets";
import type {
  Chapter,
  ContentBlock,
  ImageAsset,
  ImageDisplayWidth,
  ManuscriptNote,
  TextAlign,
  TextMessageDirection
} from "../domain/types";
import { sanitizeEditorHtml } from "../editor/htmlSanitizer";
import { createImportBatch, type ImportResult } from "./importBatch";
import { converterMessagesToDiagnosticIssues, createImportDiagnostics } from "./importDiagnostics";

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function escapeHtmlAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function stripExtension(sourceName: string): string {
  return sourceName.replace(/\.[^.]+$/, "") || "Imported DOCX";
}

function blockId(): string {
  return `block-${crypto.randomUUID()}`;
}

function chapterId(): string {
  return `chapter-${crypto.randomUUID()}`;
}

function assetId(): string {
  return `asset-${crypto.randomUUID()}`;
}

function messageId(): string {
  return `msg-${crypto.randomUUID()}`;
}

function importedImageBlock(
  image: Element,
  sourceName: string,
  assets: ImageAsset[],
  caption?: string,
  displayWidth?: ImageDisplayWidth,
  dimensions?: { width?: number; height?: number }
): Extract<ContentBlock, { type: "image" }> {
  const src = image.getAttribute("src") ?? "";
  const id = assetId();
  assets.push({
    id,
    name: image.getAttribute("alt") || `${sourceName}-image`,
    mimeType: src.match(/^data:([^;]+)/)?.[1] ?? "image/png",
    dataUrl: src,
    ...(dimensions?.width ? { width: dimensions.width } : {}),
    ...(dimensions?.height ? { height: dimensions.height } : {})
  });
  return {
    id: blockId(),
    type: "image",
    assetId: id,
    alt: image.getAttribute("alt") ?? "",
    ...(caption ? { caption } : {}),
    ...(displayWidth ? { displayWidth } : {})
  };
}

function noteIdFromHref(href: string | null): string | null {
  return href?.match(/^#((?:footnote|endnote)-[^#\s"']+)$/)?.[1] ?? null;
}

function noteKindFromId(noteId: string): ManuscriptNote["kind"] {
  return noteId.startsWith("endnote-") ? "endnote" : "footnote";
}

function noteRefs(element: Element): HTMLAnchorElement[] {
  return Array.from(element.querySelectorAll<HTMLAnchorElement>('sup a[href^="#footnote-"], sup a[href^="#endnote-"]')).filter((anchor) =>
    Boolean(noteIdFromHref(anchor.getAttribute("href")))
  );
}

function textWithoutNoteRefs(element: Element): string {
  const clone = element.cloneNode(true) as Element;
  noteRefs(clone).forEach((anchor) => {
    const wrapper = anchor.closest("sup") ?? anchor;
    wrapper.remove();
  });
  return cleanText(clone.textContent ?? "");
}

function extractDocxNotes(document: Document): Map<string, string> {
  const notes = new Map<string, string>();
  Array.from(document.querySelectorAll<HTMLElement>("[data-kdp-note-definition]")).forEach((definition) => {
    const noteId = definition.getAttribute("data-kdp-note-definition");
    if (!noteId) return;
    const paragraphs = Array.from(definition.querySelectorAll(":scope > p"));
    const text = paragraphs
      .map((paragraph, index) => {
        const line = cleanText(paragraph.textContent ?? "");
        return index === 0 ? line.replace(/^\d+\.\s*/, "") : line;
      })
      .join("\n");
    notes.set(noteId, text);
  });
  Array.from(document.querySelectorAll("[data-kdp-notes]")).forEach((section) => section.remove());

  const noteLists = Array.from(document.querySelectorAll("ol, ul")).filter((list) => {
    const items = Array.from(list.children).filter((child): child is HTMLLIElement => child.tagName.toLowerCase() === "li");
    return items.length > 0 && items.every((item) => /^(footnote|endnote)-/.test(item.id));
  });

  noteLists.forEach((list) => {
    Array.from(list.children).forEach((item) => {
      if (item instanceof HTMLLIElement && /^(footnote|endnote)-/.test(item.id)) {
        notes.set(item.id, cleanText(item.textContent ?? ""));
      }
    });
    list.remove();
  });

  return notes;
}

function replaceNoteRefsHtml(html: string, notes: Map<string, string>): string {
  return html.replace(
    /<sup\b[^>]*>\s*<a\b[^>]*href=["']#((?:footnote|endnote)-[^"']+)["'][^>]*>[\s\S]*?<\/a>\s*<\/sup>/gi,
    (_match, noteId: string) => {
      const noteText = notes.get(noteId);
      if (noteText === undefined) return "";
      const noteKind = noteKindFromId(noteId);
      const kindAttr = noteKind === "endnote" ? ` data-note-kind="${noteKind}"` : "";
      return `<sup data-type="footnote-ref" data-note-id="${escapeHtmlAttribute(noteId)}"${kindAttr} data-note-text="${escapeHtmlAttribute(noteText)}"></sup>`;
    }
  );
}

function elementNotes(element: Element, noteDefinitions: Map<string, string>): ManuscriptNote[] | undefined {
  const notes: ManuscriptNote[] = [];
  noteRefs(element).forEach((anchor) => {
    const noteId = noteIdFromHref(anchor.getAttribute("href"));
    const noteText = noteId ? noteDefinitions.get(noteId) : undefined;
    if (noteId && noteText !== undefined && !notes.some((note) => note.id === noteId)) {
      notes.push({ id: noteId, kind: noteKindFromId(noteId), text: noteText });
    }
  });
  return notes.length ? notes : undefined;
}

function richDocxHtml(html: string, noteDefinitions: Map<string, string>): string {
  return sanitizeEditorHtml(replaceNoteRefsHtml(html.trim(), noteDefinitions));
}

function blockFormatting(element: Element, includeFirstLineIndent = false) {
  const style = (element as HTMLElement).style;
  const textAlign: TextAlign | undefined =
    style.textAlign === "left" || style.textAlign === "center" || style.textAlign === "right"
      ? style.textAlign
      : undefined;
  const lineHeight = Number(style.lineHeight);
  const indentMatch = includeFirstLineIndent ? style.textIndent.match(/^(\d+(?:\.\d+)?)em$/) : null;
  const firstLineIndent = indentMatch ? Number(indentMatch[1]) : 0;

  return {
    ...(textAlign ? { textAlign } : {}),
    ...(Number.isFinite(lineHeight) && lineHeight > 0 ? { lineHeight: String(lineHeight) } : {}),
    ...(firstLineIndent > 0 ? { firstLineIndent } : {})
  };
}

function structuredParagraphHtml(html: string): string | null {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const children = Array.from(parsed.body.children);
  if (!children.length || children.some((child) => child.tagName.toLowerCase() !== "p")) return null;
  if (children.length === 1 && !children[0].hasAttribute("style")) return null;
  return children.map((child) => child.outerHTML).join("");
}

function cellContent(cell: HTMLTableCellElement, noteDefinitions: Map<string, string>): string {
  const richHtml = richDocxHtml(cell.innerHTML, noteDefinitions).trim();
  const structuredHtml = structuredParagraphHtml(richHtml);
  if (structuredHtml) return structuredHtml;

  const html = richHtml
    .replace(/<\/p>\s*<p\b[^>]*>/gi, "<br />")
    .replace(/<\/?p\b[^>]*>/gi, "")
    .trim();
  return /<\/?[a-z][\s\S]*>/i.test(html) ? html : textWithoutNoteRefs(cell);
}

function tableRows(table: HTMLTableElement, noteDefinitions: Map<string, string>): string[][] {
  return Array.from(table.rows).map((row) =>
    Array.from(row.cells).map((cell) => cellContent(cell, noteDefinitions))
  );
}

function tableHasHeaderRow(table: HTMLTableElement): boolean {
  const firstRow = table.rows[0];
  if (!firstRow) return false;
  return Boolean(table.tHead) || Array.from(firstRow.cells).every((cell) => cell.tagName.toLowerCase() === "th");
}

function normalizeConvertedLists(document: Document) {
  Array.from(document.querySelectorAll<HTMLParagraphElement>("p[data-kdp-list-continuation]")).forEach((continuation) => {
    const key = continuation.getAttribute("data-kdp-list");
    const list = continuation.previousElementSibling;
    if (!key || !list || !/^(ol|ul)$/i.test(list.tagName) || list.getAttribute("data-kdp-list") !== key) return;
    const items = Array.from(list.children).filter((child): child is HTMLLIElement => child.tagName.toLowerCase() === "li");
    const item = items.at(-1);
    if (!item) return;

    if (!Array.from(item.children).some((child) => child.tagName.toLowerCase() === "p")) {
      const firstParagraph = document.createElement("p");
      while (item.firstChild) firstParagraph.appendChild(item.firstChild);
      item.appendChild(firstParagraph);
    }
    continuation.removeAttribute("data-kdp-list");
    continuation.removeAttribute("data-kdp-list-continuation");
    item.appendChild(continuation);
  });

  Array.from(document.querySelectorAll<HTMLOListElement | HTMLUListElement>("ol[data-kdp-list], ul[data-kdp-list]")).forEach((list) => {
    const key = list.getAttribute("data-kdp-list");
    let next = list.nextElementSibling;
    while (key && next && next.tagName === list.tagName && next.getAttribute("data-kdp-list") === key) {
      const following = next.nextElementSibling;
      while (next.firstChild) list.appendChild(next.firstChild);
      next.remove();
      next = following;
    }
    list.removeAttribute("data-kdp-list");
  });
}

function normalizePageBreakParagraphs(document: Document) {
  const paragraphs = Array.from(document.body.children).filter(
    (element): element is HTMLParagraphElement =>
      element.tagName.toLowerCase() === "p" && Boolean(element.querySelector("[data-kdp-page-break]"))
  );

  paragraphs.forEach((paragraph) => {
    const markers = Array.from(paragraph.querySelectorAll("[data-kdp-page-break]"));
    const replacements: HTMLElement[] = [];
    let previousMarker: Element | null = null;

    const appendSegment = (nextMarker: Element | null) => {
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      if (previousMarker) range.setStartAfter(previousMarker);
      if (nextMarker) range.setEndBefore(nextMarker);
      const segment = paragraph.cloneNode(false) as HTMLParagraphElement;
      segment.appendChild(range.cloneContents());
      if (cleanText(segment.textContent ?? "") || segment.querySelector("img, br, sup, a")) replacements.push(segment);
    };

    markers.forEach((marker) => {
      appendSegment(marker);
      const pageBreak = document.createElement("p");
      pageBreak.setAttribute("data-kdp-page-break", "true");
      replacements.push(pageBreak);
      previousMarker = marker;
    });
    appendSegment(null);
    paragraph.replaceWith(...replacements);
  });
}

function isSceneBreakText(text: string): boolean {
  return /^(\*\s*){3,}$/.test(text) || /^(#\s*){3,}$/.test(text);
}

function isOrnamentalBreakText(text: string): boolean {
  return isOrnamentPresetText(text);
}

function listBlock(element: Element, ordered: boolean, noteDefinitions: Map<string, string>): ContentBlock {
  const listItems = Array.from(element.querySelectorAll(":scope > li"));
  const items = listItems.map((item) => {
    const paragraphs = Array.from(item.querySelectorAll(":scope > p"));
    return paragraphs.length
      ? paragraphs.map((paragraph) => cleanText(paragraph.textContent ?? "")).join(" ")
      : cleanText(item.textContent ?? "");
  });
  const htmlItems = listItems.map((item) => richDocxHtml(item.innerHTML, noteDefinitions));
  const start = ordered ? Number(element.getAttribute("start") ?? "1") : 1;
  return ordered
    ? {
        id: blockId(),
        type: "ordered-list",
        items,
        htmlItems,
        ...(Number.isInteger(start) && start > 1 ? { start } : {})
      }
    : { id: blockId(), type: "unordered-list", items, htmlItems };
}

function blockquoteBlock(element: Element, noteDefinitions: Map<string, string>): ContentBlock {
  const paragraphs = Array.from(element.querySelectorAll(":scope > p"));
  if (paragraphs.length) {
    const richHtml = richDocxHtml(element.innerHTML, noteDefinitions).trim();
    return {
      id: blockId(),
      type: "blockquote",
      text: paragraphs.map((paragraph) => cleanText(paragraph.textContent ?? "")).join("\n"),
      html:
        structuredParagraphHtml(richHtml) ??
        paragraphs.map((paragraph) => richDocxHtml(paragraph.innerHTML, noteDefinitions)).join("<br />")
    };
  }
  return {
    id: blockId(),
    type: "blockquote",
    text: cleanText(element.textContent ?? ""),
    html: richDocxHtml(element.innerHTML, noteDefinitions)
  };
}

function verseBlock(element: Element, noteDefinitions: Map<string, string>): ContentBlock {
  const paragraphs = Array.from(element.querySelectorAll(":scope > p"));
  return {
    id: blockId(),
    type: "verse",
    text: paragraphs.map((paragraph) => cleanText(paragraph.textContent ?? "")).join("\n"),
    html: richDocxHtml(element.innerHTML, noteDefinitions)
  };
}

function writtenNoteBlock(element: Element, noteDefinitions: Map<string, string>): ContentBlock {
  const titleElement = element.querySelector(":scope > [data-kdp-written-note-title]");
  const paragraphs = Array.from(element.querySelectorAll(":scope > p"));
  const title = cleanText(titleElement?.textContent ?? "");
  const titleFormatting = titleElement ? blockFormatting(titleElement) : {};
  const titleHtml = titleElement
    ? richDocxHtml(titleElement.innerHTML, noteDefinitions).replace(/<\/?(?:strong|b)\b[^>]*>/gi, "")
    : "";
  return {
    id: blockId(),
    type: "written-note",
    text: paragraphs.map((paragraph) => textWithoutNoteRefs(paragraph)).join("\n"),
    html: richDocxHtml(paragraphs.map((paragraph) => paragraph.outerHTML).join(""), noteDefinitions),
    ...(title ? { title } : {}),
    ...(titleHtml && /<[^>]+>/.test(titleHtml) ? { titleHtml } : {}),
    ...(titleFormatting.textAlign ? { titleTextAlign: titleFormatting.textAlign } : {}),
    ...(titleFormatting.lineHeight ? { titleLineHeight: titleFormatting.lineHeight } : {})
  };
}

function textMessageBlock(element: Element): ContentBlock {
  const entries = Array.from(element.querySelectorAll(":scope > [data-kdp-message-entry]")).map((entry) => {
    const senderText = cleanText(entry.querySelector(":scope > [data-kdp-message-sender]")?.textContent ?? "");
    const sender = senderText.match(/^\[(.*)]$/)?.[1] ?? senderText;
    const direction: TextMessageDirection = entry.getAttribute("data-direction") === "outgoing" ? "outgoing" : "incoming";
    const text = Array.from(entry.querySelectorAll(":scope > p"))
      .map((paragraph) => cleanText(paragraph.textContent ?? ""))
      .join("\n");
    return { id: messageId(), sender, direction, text };
  });
  return { id: blockId(), type: "text-message", entries };
}

function createChapter(title: string): Chapter {
  return {
    id: chapterId(),
    title: title || "Untitled Chapter",
    content: []
  };
}

export function importDocxHtml(html: string, sourceName: string, converterMessages: string[] = []): ImportResult {
  const document = new DOMParser().parseFromString(html, "text/html");
  const noteDefinitions = extractDocxNotes(document);
  normalizePageBreakParagraphs(document);
  normalizeConvertedLists(document);
  const chapters: Chapter[] = [];
  const assets: ImageAsset[] = [];
  let currentChapter = createChapter(stripExtension(sourceName));

  const pushCurrentChapter = () => {
    if (currentChapter.content.length || chapters.length === 0) {
      chapters.push(currentChapter);
    }
  };

  Array.from(document.body.children).forEach((element) => {
    const tagName = element.tagName.toLowerCase();
    const text = cleanText(element.textContent ?? "");

    const isContentHeadingOne = tagName === "h1" && element.hasAttribute("data-kdp-content-heading");
    if (tagName === "h1" && !isContentHeadingOne) {
      if (currentChapter.content.length || chapters.length > 0) {
        pushCurrentChapter();
      }
      currentChapter = createChapter(text);
      return;
    }

    if (isContentHeadingOne || tagName === "h2" || tagName === "h3" || tagName === "h4") {
      const notes = elementNotes(element, noteDefinitions);
      currentChapter.content.push({
        id: blockId(),
        type: "heading",
        level: isContentHeadingOne ? 1 : tagName === "h2" ? 2 : tagName === "h3" ? 3 : 4,
        text: textWithoutNoteRefs(element),
        html: richDocxHtml(element.innerHTML, noteDefinitions),
        ...blockFormatting(element),
        ...(notes ? { notes } : {})
      });
      return;
    }

    if (tagName === "p") {
      if (element.hasAttribute("data-kdp-book-title") || element.hasAttribute("data-kdp-book-author")) return;
      const images = Array.from(element.querySelectorAll("img"));
      const paragraphText = textWithoutNoteRefs(element);
      const isExportedParagraph = element.hasAttribute("data-kdp-paragraph");
      if (element.hasAttribute("data-kdp-divider")) {
        currentChapter.content.push({ id: blockId(), type: "divider" });
        return;
      }
      if (element.hasAttribute("data-kdp-page-break")) {
        currentChapter.content.push({ id: blockId(), type: "page-break" });
        return;
      }
      if (element.hasAttribute("data-kdp-scene-break")) {
        currentChapter.content.push({ id: blockId(), type: "scene-break", ...(paragraphText ? { marker: paragraphText } : {}) });
        return;
      }
      if (element.hasAttribute("data-kdp-ornamental-break")) {
        currentChapter.content.push({ id: blockId(), type: "ornamental-break", ornament: paragraphText });
        return;
      }
      if (!isExportedParagraph && paragraphText === "---") {
        currentChapter.content.push({ id: blockId(), type: "divider" });
        return;
      }
      if (!isExportedParagraph && isSceneBreakText(paragraphText)) {
        currentChapter.content.push({ id: blockId(), type: "scene-break", marker: paragraphText });
        return;
      }
      if (!isExportedParagraph && isOrnamentalBreakText(paragraphText)) {
        currentChapter.content.push({ id: blockId(), type: "ornamental-break", ornament: paragraphText });
        return;
      }
      if (paragraphText || isExportedParagraph) {
        const notes = elementNotes(element, noteDefinitions);
        currentChapter.content.push({
          id: blockId(),
          type: "paragraph",
          text: paragraphText,
          html: richDocxHtml(element.innerHTML, noteDefinitions),
          ...blockFormatting(element, true),
          ...(notes ? { notes } : {})
        });
      }
      images.forEach((image) => {
        currentChapter.content.push(importedImageBlock(image, sourceName, assets));
      });
      return;
    }

    if (tagName === "blockquote") {
      currentChapter.content.push(blockquoteBlock(element, noteDefinitions));
      return;
    }

    if (tagName === "div" && element.hasAttribute("data-kdp-verse")) {
      currentChapter.content.push(verseBlock(element, noteDefinitions));
      return;
    }

    if (tagName === "div" && element.hasAttribute("data-kdp-written-note")) {
      currentChapter.content.push(writtenNoteBlock(element, noteDefinitions));
      return;
    }

    if (tagName === "div" && element.hasAttribute("data-kdp-text-message")) {
      currentChapter.content.push(textMessageBlock(element));
      return;
    }

    if (tagName === "div" && element.hasAttribute("data-kdp-image")) {
      const image = element.querySelector(":scope > [data-kdp-image-asset] img");
      if (!image) return;
      const caption = cleanText(element.querySelector(":scope > [data-kdp-image-caption]")?.textContent ?? "");
      const width = element.getAttribute("data-display-width");
      const displayWidth: ImageDisplayWidth | undefined =
        width === "small" || width === "medium" || width === "full" ? width : undefined;
      const imageWidth = Number(element.getAttribute("data-image-width"));
      const imageHeight = Number(element.getAttribute("data-image-height"));
      currentChapter.content.push(
        importedImageBlock(image, sourceName, assets, caption || undefined, displayWidth, {
          ...(Number.isFinite(imageWidth) && imageWidth > 0 ? { width: imageWidth } : {}),
          ...(Number.isFinite(imageHeight) && imageHeight > 0 ? { height: imageHeight } : {})
        })
      );
      return;
    }

    if (tagName === "ol" || tagName === "ul") {
      currentChapter.content.push(listBlock(element, tagName === "ol", noteDefinitions));
      return;
    }

    if (tagName === "table") {
      const table = element as HTMLTableElement;
      currentChapter.content.push({
        id: blockId(),
        type: "table",
        rows: tableRows(table, noteDefinitions),
        ...(tableHasHeaderRow(table) ? { headerRow: true } : {})
      });
      return;
    }

    if (tagName === "hr") {
      currentChapter.content.push({ id: blockId(), type: "divider" });
      return;
    }

    if (tagName === "img") {
      currentChapter.content.push(importedImageBlock(element, sourceName, assets));
    }
  });

  pushCurrentChapter();

  for (const chapter of chapters) {
    if (chapter.content.length === 0) {
      chapter.content.push({ id: blockId(), type: "paragraph", text: "" });
    }
  }

  const diagnostics = createImportDiagnostics(
    chapters,
    assets,
    converterMessagesToDiagnosticIssues(converterMessages)
  );

  return {
    chapters,
    assets,
    batch: createImportBatch(sourceName, "docx", chapters, assets, diagnostics)
  };
}
