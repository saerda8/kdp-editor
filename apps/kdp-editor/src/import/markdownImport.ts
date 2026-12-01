import { isOrnamentPresetText } from "../editor/ornamentPresets";
import type { Chapter, ContentBlock, ImageAsset, ImageDisplayWidth, ManuscriptNote, TextMessageDirection, TextMessageEntry } from "../domain/types";
import { isSafeEditorUrl, normalizeUrlForSafety } from "../editor/urlSafety";
import { createImportBatch, type ImportResult } from "./importBatch";
import { createImportDiagnostics } from "./importDiagnostics";

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function assetId(): string {
  return id("asset");
}

function paragraph(text: string): ContentBlock {
  return { id: id("block"), type: "paragraph", text };
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function chapter(title: string): Chapter {
  return { id: id("chapter"), title, content: [] };
}

function isTableLine(line: string): boolean {
  const trimmed = line.trim();
  if (/^\|.*\|$/.test(trimmed)) return parseTableRow(trimmed).length >= 1;
  return trimmed.includes("|") && parseTableRow(trimmed).length >= 2;
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isSceneBreakLine(line: string): boolean {
  return /^(\*\s*){3,}$/.test(line) || /^(#\s*){3,}$/.test(line);
}

function isOrnamentalBreakLine(line: string): boolean {
  return isOrnamentPresetText(line);
}

function imageDisplayWidth(value: string): ImageDisplayWidth | undefined {
  return value === "small" || value === "medium" || value === "full" ? value : undefined;
}

function imageMimeType(dataUrl: string): string {
  return dataUrl.match(/^data:([^;]+);base64,/)?.[1] ?? "image/png";
}

function isSeparatorRow(row: string[]): boolean {
  return row.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function extractFootnoteDefinitions(lines: string[]): { lines: string[]; definitions: Map<string, string> } {
  const definitions = new Map<string, string>();
  const kept: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const definition = lines[index].match(/^\[\^([^\]]+)]:\s*(.*)$/);
    if (!definition) {
      kept.push(lines[index]);
      index += 1;
      continue;
    }

    const body = [definition[2]];
    index += 1;
    while (index < lines.length && /^( {2,}|\t)/.test(lines[index])) {
      body.push(lines[index].trim());
      index += 1;
    }
    definitions.set(definition[1], body.join("\n").trim());
  }

  return { lines: kept, definitions };
}

function textWithFootnotes(text: string, definitions: Map<string, string>) {
  return inlineMarkdownContent(text, definitions);
}

function plainInlineMarkdownText(value: string, definitions: Map<string, string>): string {
  return value
    .replace(/\[\^([^\]]+)]/g, (match, noteId: string) => (definitions.has(noteId) ? "" : match))
    .replace(/\[([^\]]+)]\(([^)]+)\)/g, (_match, label: string) => plainInlineMarkdownText(label, definitions))
    .replace(/\*\*([^*]+)\*\*/g, (_match, text: string) => plainInlineMarkdownText(text, definitions))
    .replace(/\*([^*]+)\*/g, (_match, text: string) => plainInlineMarkdownText(text, definitions));
}

function inlineMarkdownContent(text: string, definitions: Map<string, string>) {
  const notes: ManuscriptNote[] = [];
  const tokens: string[] = [];
  const addToken = (html: string) => {
    const token = `@@KDP_INLINE_${tokens.length}@@`;
    tokens.push(html);
    return token;
  };

  let htmlSource = text
    .replace(/\[([^\]]+)]\(([^)]+)\)/g, (_match, label: string, href: string) => {
      const visibleText = plainInlineMarkdownText(label, definitions);
      if (!isSafeEditorUrl(href)) return addToken(escapeHtml(visibleText));
      return addToken(`<a href="${escapeHtml(normalizeUrlForSafety(href))}">${escapeHtml(visibleText)}</a>`);
    })
    .replace(/\*\*([^*]+)\*\*/g, (_match, value: string) => addToken(`<strong>${escapeHtml(plainInlineMarkdownText(value, definitions))}</strong>`))
    .replace(/\*([^*]+)\*/g, (_match, value: string) => addToken(`<em>${escapeHtml(plainInlineMarkdownText(value, definitions))}</em>`))
    .replace(/\[\^([^\]]+)]/g, (match, noteId: string) => {
      if (!definitions.has(noteId)) return match;
      const noteText = definitions.get(noteId) ?? "";
      if (!notes.some((note) => note.id === noteId)) notes.push({ id: noteId, kind: "footnote", text: noteText });
      return addToken(`<sup data-type="footnote-ref" data-note-id="${escapeHtml(noteId)}" data-note-text="${escapeHtml(noteText)}"></sup>`);
    });

  let html = escapeHtml(htmlSource);
  tokens.forEach((tokenHtml, index) => {
    html = html.replaceAll(`@@KDP_INLINE_${index}@@`, tokenHtml);
  });

  const plainText = plainInlineMarkdownText(text, definitions);
  return {
    text: plainText,
    html: tokens.length ? html : undefined,
    notes: notes.length ? notes : undefined
  };
}

function richLines(lines: string[], definitions: Map<string, string>): { text: string; html?: string; notes?: ManuscriptNote[] } {
  const contents = lines.map((line) => inlineMarkdownContent(line, definitions));
  const notes = contents.flatMap((content) => content.notes ?? []);
  return {
    text: contents.map((content) => content.text).join("\n"),
    ...(contents.some((content) => content.html) ? { html: contents.map((content) => content.html ?? escapeHtml(content.text)).join("<br />") } : {}),
    ...(notes.length ? { notes } : {})
  };
}

function paragraphWithFootnotes(text: string, definitions: Map<string, string>): ContentBlock {
  const content = textWithFootnotes(text, definitions);
  return {
    id: id("block"),
    type: "paragraph",
    text: content.text,
    ...(content.html ? { html: content.html } : {}),
    ...(content.notes ? { notes: content.notes } : {})
  };
}

function smartBlockMarker(line: string): "verse" | "written-note" | "text-message" | null {
  const marker = line.match(/^<!--\s*kdp-block:\s*(verse|written-note|text-message)\s*-->\s*$/);
  return marker ? (marker[1] as "verse" | "written-note" | "text-message") : null;
}

function isSmartBlockEnd(line: string): boolean {
  return /^<!--\s*\/kdp-block\s*-->\s*$/.test(line);
}

function headingLevelMarker(line: string): 1 | 2 | 3 | 4 | null {
  const marker = line.match(/^<!--\s*kdp-heading-level:\s*([1-4])\s*-->\s*$/);
  return marker ? (Number(marker[1]) as 1 | 2 | 3 | 4) : null;
}

function parseWrittenNote(
  lines: string[],
  definitions: Map<string, string>
): { title?: string; titleHtml?: string; text: string; html?: string } {
  const quoted = lines
    .filter((line) => /^>\s?/.test(line.trim()))
    .map((line) => line.trim().replace(/^>\s?/, ""));
  const firstBlank = quoted.findIndex((line) => line.trim() === "");
  if (firstBlank > 0) {
    const title = richLines(quoted.slice(0, firstBlank), definitions);
    const body = richLines(quoted.slice(firstBlank + 1), definitions);
    return {
      title: title.text.trim(),
      ...(title.html ? { titleHtml: title.html } : {}),
      text: body.text.trim(),
      ...(body.html ? { html: body.html } : {})
    };
  }
  const body = richLines(quoted, definitions);
  return { text: body.text.trim(), ...(body.html ? { html: body.html } : {}) };
}

function parseTextMessages(lines: string[]): TextMessageEntry[] {
  const quoted = lines
    .filter((line) => /^>\s?/.test(line.trim()))
    .map((line) => line.trim().replace(/^>\s?/, ""));
  const entries: TextMessageEntry[] = [];
  let current: { sender: string; direction?: TextMessageDirection; lines: string[] } | null = null;

  for (const line of quoted) {
    const sender = line.match(/^\[([^\]]+)](?:\s*<!--\s*direction:\s*(incoming|outgoing)\s*-->)?$/);
    if (sender) {
      if (current) {
        entries.push({
          id: id("entry"),
          sender: current.sender,
          direction: current.direction ?? (entries.length % 2 === 0 ? "incoming" : "outgoing"),
          text: current.lines.join("\n").trim()
        });
      }
      current = { sender: sender[1], direction: sender[2] as TextMessageDirection | undefined, lines: [] };
      continue;
    }
    if (current && line.trim()) current.lines.push(line);
  }

  if (current) {
    entries.push({
      id: id("entry"),
      sender: current.sender,
      direction: current.direction ?? (entries.length % 2 === 0 ? "incoming" : "outgoing"),
      text: current.lines.join("\n").trim()
    });
  }

  return entries;
}

function isBlockStart(line: string): boolean {
  return (
    /^#{1,5}\s+/.test(line) ||
    /^<!--\s*kdp-heading-level:\s*[1-4]\s*-->\s*$/.test(line) ||
    isSceneBreakLine(line) ||
    isOrnamentalBreakLine(line) ||
    /^>\s?/.test(line) ||
    /^[-*+]\s+/.test(line) ||
    /^\d+[.)]\s+/.test(line) ||
    /^!\[.*?]\(.+?\)\s*$/.test(line) ||
    /^<!--\s*page-break\s*-->\s*$/.test(line) ||
    /^---+$/.test(line) ||
    isTableLine(line)
  );
}

function kdpBookExportStart(lines: string[]): number | null {
  const firstContentIndex = lines.findIndex((line) => line.trim());
  if (firstContentIndex < 0) return null;
  if (!/^#\s+/.test(lines[firstContentIndex].trim())) return null;

  const nextContentIndex = lines.findIndex((line, index) => index > firstContentIndex && line.trim());
  if (nextContentIndex < 0 || !/^<!--\s*kdp-export:\s*book\s*-->\s*$/.test(lines[nextContentIndex].trim())) {
    return null;
  }

  const firstChapterIndex = lines.findIndex((line, index) => index > nextContentIndex && /^##\s+/.test(line.trim()));
  return firstChapterIndex >= 0 ? firstChapterIndex : null;
}

export function importMarkdown(markdown: string, sourceName: string): ImportResult {
  const extracted = extractFootnoteDefinitions(markdown.split(/\r?\n/));
  const lines = extracted.lines;
  const footnoteDefinitions = extracted.definitions;
  const kdpExportStart = kdpBookExportStart(lines);
  const isKdpBookExport = kdpExportStart !== null;
  const chapters: Chapter[] = [];
  const assets: ImageAsset[] = [];
  let current: Chapter | null = null;
  let index = kdpExportStart ?? 0;

  const ensureCurrent = () => {
    if (!current) {
      current = chapter("Imported Markdown");
      chapters.push(current);
    }
    return current;
  };

  const parseListItem = (firstText: string, contentIndent: number) => {
    const paragraphLines = [[firstText]];
    let nextIndex = index + 1;

    while (nextIndex < lines.length) {
      const continuation = lines[nextIndex];
      const indentation = continuation.match(/^(\s*)/)?.[1].length ?? 0;
      const trimmed = continuation.trim();
      if (trimmed && indentation >= contentIndent && !/^[-*+]\s+/.test(trimmed) && !/^\d+[.)]\s+/.test(trimmed)) {
        paragraphLines[paragraphLines.length - 1].push(trimmed);
        nextIndex += 1;
        continue;
      }

      const nextParagraph = lines[nextIndex + 1];
      const nextIndentation = nextParagraph?.match(/^(\s*)/)?.[1].length ?? 0;
      const nextTrimmed = nextParagraph?.trim() ?? "";
      if (
        !trimmed &&
        nextTrimmed &&
        nextIndentation >= contentIndent &&
        !/^[-*+]\s+/.test(nextTrimmed) &&
        !/^\d+[.)]\s+/.test(nextTrimmed)
      ) {
        paragraphLines.push([nextTrimmed]);
        nextIndex += 2;
        continue;
      }
      break;
    }

    const paragraphs = paragraphLines.map((group) => {
      const content = richLines(group, footnoteDefinitions);
      return {
        ...content,
        html: content.html ?? (group.length > 1 ? group.map(escapeHtml).join("<br />") : undefined)
      };
    });
    const text = paragraphs.map((paragraph) => paragraph.text).join("\n");
    const html =
      paragraphs.length > 1
        ? paragraphs.map((paragraph) => `<p>${paragraph.html ?? escapeHtml(paragraph.text)}</p>`).join("")
        : paragraphs[0].html;
    const notes = paragraphs
      .flatMap((paragraph) => paragraph.notes ?? [])
      .filter((note, noteIndex, allNotes) => allNotes.findIndex((candidate) => candidate.id === note.id) === noteIndex);
    return { text, html, notes: notes.length ? notes : undefined, nextIndex };
  };

  while (index < lines.length) {
    const line = lines[index].trim();

    if (!line) {
      index += 1;
      continue;
    }

    const smartType = smartBlockMarker(line);
    if (smartType) {
      const blockLines: string[] = [];
      index += 1;
      while (index < lines.length && !isSmartBlockEnd(lines[index].trim())) {
        blockLines.push(lines[index]);
        index += 1;
      }
      if (index < lines.length && isSmartBlockEnd(lines[index].trim())) index += 1;

      if (smartType === "verse") {
        const verse = richLines(blockLines, footnoteDefinitions);
        ensureCurrent().content.push({
          id: id("block"),
          type: "verse",
          text: verse.text.trim(),
          ...(verse.html ? { html: verse.html } : {})
        });
      } else if (smartType === "written-note") {
        const note = parseWrittenNote(blockLines, footnoteDefinitions);
        ensureCurrent().content.push({
          id: id("block"),
          type: "written-note",
          ...(note.title ? { title: note.title } : {}),
          ...(note.titleHtml ? { titleHtml: note.titleHtml } : {}),
          text: note.text,
          ...(note.html ? { html: note.html } : {})
        });
      } else {
        ensureCurrent().content.push({ id: id("block"), type: "text-message", entries: parseTextMessages(blockLines) });
      }
      continue;
    }

    const markedHeadingLevel = headingLevelMarker(line);
    if (markedHeadingLevel) {
      const headingLine = lines[index + 1]?.trim() ?? "";
      const heading = headingLine.match(/^#{2,6}\s+(.+)$/);
      if (heading) {
        const target = ensureCurrent();
        const headingContent = textWithFootnotes(heading[1].trim(), footnoteDefinitions);
        target.content.push({
          id: id("block"),
          type: "heading",
          level: markedHeadingLevel,
          text: headingContent.text,
          ...(headingContent.html ? { html: headingContent.html } : {}),
          ...(headingContent.notes ? { notes: headingContent.notes } : {})
        });
        index += 2;
        continue;
      }
    }

    if (isSceneBreakLine(line)) {
      ensureCurrent().content.push({ id: id("block"), type: "scene-break", marker: line });
      index += 1;
      continue;
    }

    if (isOrnamentalBreakLine(line)) {
      ensureCurrent().content.push({ id: id("block"), type: "ornamental-break", ornament: line });
      index += 1;
      continue;
    }

    const chapterHeading = isKdpBookExport ? line.match(/^##\s+(.+)$/) : line.match(/^#\s+(.+)$/);
    if (chapterHeading) {
      current = chapter(chapterHeading[1].trim());
      chapters.push(current);
      index += 1;
      continue;
    }

    const target = ensureCurrent();
    const heading = isKdpBookExport ? line.match(/^(#{3,5})\s+(.+)$/) : line.match(/^(#{2,4})\s+(.+)$/);
    if (heading) {
      const headingContent = textWithFootnotes(heading[2].trim(), footnoteDefinitions);
      target.content.push({
        id: id("block"),
        type: "heading",
        level: (isKdpBookExport ? heading[1].length - 1 : heading[1].length) as 2 | 3 | 4,
        text: headingContent.text,
        ...(headingContent.html ? { html: headingContent.html } : {}),
        ...(headingContent.notes ? { notes: headingContent.notes } : {})
      });
      index += 1;
      continue;
    }

    if (/^<!--\s*page-break\s*-->\s*$/.test(line)) {
      target.content.push({ id: id("block"), type: "page-break" });
      index += 1;
      continue;
    }

    if (/^---+$/.test(line)) {
      target.content.push({ id: id("block"), type: "divider" });
      index += 1;
      continue;
    }

    const image = line.match(/^!\[(.*?)]\((.+?)\)\s*$/);
    if (image) {
      let caption: string | undefined;
      let displayWidth: ImageDisplayWidth | undefined;
      while (index + 1 < lines.length) {
        const nextLine = lines[index + 1].trim();
        const captionMatch = nextLine.match(/^_([^_]+)_$/);
        const widthMatch = nextLine.match(/^<!--\s*image-width:\s*(small|medium|full)\s*-->\s*$/);
        if (captionMatch) {
          caption = captionMatch[1];
          index += 1;
          continue;
        }
        if (widthMatch) {
          displayWidth = imageDisplayWidth(widthMatch[1]);
          index += 1;
          continue;
        }
        break;
      }
      let blockAssetId = image[2];
      if (/^data:[^;]+;base64,/.test(image[2])) {
        const asset: ImageAsset = {
          id: assetId(),
          name: image[1] || `${sourceName}-image`,
          mimeType: imageMimeType(image[2]),
          dataUrl: image[2]
        };
        assets.push(asset);
        blockAssetId = asset.id;
      }
      target.content.push({
        id: id("block"),
        type: "image",
        alt: image[1],
        assetId: blockAssetId,
        ...(caption ? { caption } : {}),
        ...(displayWidth ? { displayWidth } : {})
      });
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index].trim())) {
        quoted.push(lines[index].trim().replace(/^>\s?/, ""));
        index += 1;
      }
      const quote = richLines(quoted, footnoteDefinitions);
      target.content.push({ id: id("block"), type: "blockquote", text: quote.text, ...(quote.html ? { html: quote.html } : {}) });
      continue;
    }

    if (/^[-*+]\s+/.test(line)) {
      const itemContents: ReturnType<typeof inlineMarkdownContent>[] = [];
      while (index < lines.length && /^[-*+]\s+/.test(lines[index].trim())) {
        const marker = lines[index].trim().match(/^[-*+]\s+/)?.[0] ?? "- ";
        const item = parseListItem(lines[index].trim().replace(/^[-*+]\s+/, ""), marker.length);
        itemContents.push(item);
        index = item.nextIndex;
      }
      target.content.push({
        id: id("block"),
        type: "unordered-list",
        items: itemContents.map((item) => item.text),
        ...(itemContents.some((item) => item.html) ? { htmlItems: itemContents.map((item) => item.html ?? escapeHtml(item.text)) } : {})
      });
      continue;
    }

    if (/^\d+[.)]\s+/.test(line)) {
      const start = Number(line.match(/^(\d+)[.)]\s+/)?.[1] ?? 1);
      const itemContents: ReturnType<typeof inlineMarkdownContent>[] = [];
      while (index < lines.length && /^\d+[.)]\s+/.test(lines[index].trim())) {
        const marker = lines[index].trim().match(/^\d+[.)]\s+/)?.[0] ?? "1. ";
        const item = parseListItem(lines[index].trim().replace(/^\d+[.)]\s+/, ""), marker.length);
        itemContents.push(item);
        index = item.nextIndex;
      }
      target.content.push({
        id: id("block"),
        type: "ordered-list",
        items: itemContents.map((item) => item.text),
        ...(start !== 1 ? { start } : {}),
        ...(itemContents.some((item) => item.html) ? { htmlItems: itemContents.map((item) => item.html ?? escapeHtml(item.text)) } : {})
      });
      continue;
    }

    if (isTableLine(line)) {
      const rows: string[][] = [];
      let headerRow = false;
      while (index < lines.length && isTableLine(lines[index].trim())) {
        const row = parseTableRow(lines[index]);
        if (isSeparatorRow(row)) {
          headerRow = rows.length === 1;
        } else {
          rows.push(row.map((cell) => {
            const content = inlineMarkdownContent(cell.replaceAll("<br />", "\n"), footnoteDefinitions);
            return content.html ? content.html.replace(/\r?\n/g, "<br />") : content.text.replace(/\r?\n/g, "<br />");
          }));
        }
        index += 1;
      }
      target.content.push({ id: id("block"), type: "table", rows, ...(headerRow ? { headerRow: true } : {}) });
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index].trim())) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }
    if (paragraphLines.length) {
      target.content.push(paragraphWithFootnotes(paragraphLines.join(" "), footnoteDefinitions));
      continue;
    }

    target.content.push(paragraphWithFootnotes(line, footnoteDefinitions));
    index += 1;
  }

  if (chapters.length === 0) {
    chapters.push({
      id: id("chapter"),
      title: "Imported Markdown",
      content: markdown.trim() ? [paragraph(markdown.trim())] : []
    });
  }

  const diagnostics = createImportDiagnostics(chapters, assets);

  return {
    chapters,
    assets,
    batch: createImportBatch(sourceName, "markdown", chapters, assets, diagnostics)
  };
}
