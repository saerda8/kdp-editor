import {
  AlignmentType,
  Document,
  DropCapType,
  ExternalHyperlink,
  Footer,
  FrameAnchorType,
  FrameWrap,
  Header,
  PageNumber,
  PageOrientation,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  type ParagraphChild
} from "docx";
import { normalizeHeadingLevel } from "../domain/headingLevel";
import { summarizeBookWords } from "../domain/wordCount";
import { chapterHeading, resolveLayout, sceneBreakGlyph, type ResolvedLayout } from "./bookLayout";
import { normalizeImageDisplayWidth } from "../domain/imageDisplayWidth";
import { normalizeOrderedListStart } from "../domain/orderedListStart";
import { normalizeFirstLineIndent } from "../domain/textFormatting";
import { normalizeTextMessageDirection } from "../domain/textMessageDirection";
import type { Book, Chapter, ContentBlock, ImageAsset, ManuscriptNote } from "../domain/types";
import { isSafeEditorUrl, normalizeUrlForSafety } from "../editor/urlSafety";
import { exportedFrontMatterItems } from "./frontMatter";

interface InlineMarks {
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  backgroundColor?: string;
  runStyle?: string;
}

interface NumberedNote {
  id: string;
  kind: ManuscriptNote["kind"];
  text: string;
  number: number;
}

interface StructuredParagraph {
  html: string;
  textAlign: string;
  lineHeight: string;
  textIndent: string;
}

const KDP_BLOCKQUOTE_STYLE = "KdpBlockquote";
const KDP_BOOK_TITLE_STYLE = "KdpBookTitle";
const KDP_BOOK_AUTHOR_STYLE = "KdpBookAuthor";
const KDP_PARAGRAPH_STYLE = "KdpParagraph";
const KDP_DIVIDER_STYLE = "KdpDivider";
const KDP_CONTENT_HEADING_1_STYLE = "KdpContentHeading1";
const KDP_SCENE_BREAK_STYLE = "KdpSceneBreak";
const KDP_ORNAMENTAL_BREAK_STYLE = "KdpOrnamentalBreak";
const KDP_VERSE_STYLE_PREFIX = "KdpVerse";
const KDP_WRITTEN_NOTE_STYLE_PREFIX = "KdpWrittenNote";
const KDP_TEXT_MESSAGE_STYLE_PREFIX = "KdpTextMessage";
const KDP_IMAGE_STYLE_PREFIX = "KdpImage";
const KDP_TABLE_HEADER_RUN_STYLE = "KdpTableHeader";
const KDP_NOTES_HEADING_STYLE = "KdpNotesHeading";
const KDP_NOTE_REFERENCE_STYLE_PREFIX = "KdpNoteRef";
const KDP_NOTE_BODY_STYLE_PREFIX = "KdpNoteBody";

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

function chapters(book: Book): Chapter[] {
  return Array.isArray(book.chapters) ? book.chapters.filter((chapter): chapter is Chapter => hasStringId(chapter)) : [];
}

function imageAssets(value: ImageAsset[]): ImageAsset[] {
  return Array.isArray(value) ? value.filter((asset): asset is ImageAsset => Boolean(asset)) : [];
}

function contentBlocks(blocks: ContentBlock[]): ContentBlock[] {
  return Array.isArray(blocks) ? blocks.filter((block): block is ContentBlock => Boolean(block && typeof block === "object")) : [];
}

function tableRows(block: Extract<ContentBlock, { type: "table" }>): string[][] {
  return Array.isArray(block.rows) ? block.rows.filter(Array.isArray).map((row) => row.filter((cell) => typeof cell === "string")) : [];
}

function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  let binary = "";
  try {
    binary = atob(match[2]);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function imageType(mimeType: string): "jpg" | "png" | "gif" | "bmp" {
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("gif")) return "gif";
  if (mimeType.includes("bmp")) return "bmp";
  return "png";
}

function imageDimensions(block: Extract<ContentBlock, { type: "image" }>, asset: ImageAsset) {
  const sourceWidth = asset.width && asset.width > 0 ? asset.width : 480;
  const sourceHeight = asset.height && asset.height > 0 ? asset.height : 320;
  const displayWidth = normalizeImageDisplayWidth(block.displayWidth);
  const maxWidth =
    displayWidth === "small"
      ? 240
      : displayWidth === "medium"
        ? 420
        : displayWidth === "full"
          ? 600
          : sourceWidth;
  const width = Math.min(sourceWidth, maxWidth);
  return {
    width,
    height: Math.max(1, Math.round(sourceHeight * (width / sourceWidth)))
  };
}

function cssColorToHex(value: string): string | undefined {
  const normalized = value.trim();
  const hex = normalized.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const expanded = hex[1].length === 3 ? [...hex[1]].map((channel) => channel.repeat(2)).join("") : hex[1];
    return expanded.toUpperCase();
  }

  const rgb = normalized.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(1(?:\.0*)?))?\s*\)$/i);
  if (rgb) {
    const channels = rgb.slice(1, 4).map(Number);
    if (channels.every((channel) => channel >= 0 && channel <= 255)) {
      return channels.map((channel) => channel.toString(16).padStart(2, "0")).join("").toUpperCase();
    }
  }

  if (typeof document === "undefined" || typeof window === "undefined") return undefined;
  const probe = document.createElement("span");
  probe.style.color = normalized;
  if (!probe.style.color) return undefined;
  document.body?.appendChild(probe);
  const computed = window.getComputedStyle?.(probe).color || probe.style.color;
  probe.remove();
  return computed === normalized ? undefined : cssColorToHex(computed);
}

function cssFontSizeToHalfPoints(value: string): number | undefined {
  const match = value.trim().match(/^(\d+(?:\.\d+)?)(pt|px)$/i);
  if (!match) return undefined;
  const size = Number(match[1]);
  if (!Number.isFinite(size) || size <= 0) return undefined;
  return Math.round(size * (match[2].toLowerCase() === "px" ? 1.5 : 2));
}

function cssFontFamily(value: string): string | undefined {
  const family = value.split(",")[0]?.trim().replace(/^['"]|['"]$/g, "");
  return family || undefined;
}

function textRun(text: string, marks: InlineMarks = {}): TextRun {
  return new TextRun({
    text,
    ...(marks.runStyle ? { style: marks.runStyle } : {}),
    ...(marks.bold ? { bold: true } : {}),
    ...(marks.italics ? { italics: true } : {}),
    ...(marks.underline ? { underline: { type: "single" as const } } : {}),
    ...(marks.fontFamily ? { font: marks.fontFamily } : {}),
    ...(marks.fontSize ? { size: marks.fontSize } : {}),
    ...(marks.color ? { color: marks.color } : {}),
    ...(marks.backgroundColor ? { shading: { fill: marks.backgroundColor } } : {})
  });
}

function marksFromElement(node: Element, marks: InlineMarks): InlineMarks {
  const tagName = node.tagName.toLowerCase();
  const style = (node as HTMLElement).style;
  return {
    ...marks,
    bold: marks.bold || tagName === "strong" || tagName === "b",
    italics: marks.italics || tagName === "em" || tagName === "i",
    underline: marks.underline || tagName === "u",
    fontFamily: cssFontFamily(style.fontFamily) ?? marks.fontFamily,
    fontSize: cssFontSizeToHalfPoints(style.fontSize) ?? marks.fontSize,
    color: cssColorToHex(style.color) ?? marks.color,
    backgroundColor: cssColorToHex(style.backgroundColor) ?? marks.backgroundColor,
    runStyle: node.getAttribute("data-kdp-note-style") ?? marks.runStyle
  };
}

function textRunsFromNode(node: Node, marks: InlineMarks = {}): ParagraphChild[] {
  if (node.nodeType === Node.TEXT_NODE) {
    return [textRun(node.textContent ?? "", marks)];
  }

  if (!(node instanceof Element)) return [];

  const tagName = node.tagName.toLowerCase();
  const nextMarks = marksFromElement(node, marks);
  if (tagName === "br") {
    return [new TextRun({ break: 1 })];
  }
  if (tagName === "a") {
    const link = node.getAttribute("href") ?? "";
    const children = Array.from(node.childNodes).flatMap((child) =>
      textRunsFromNode(child, { ...nextMarks, runStyle: "Hyperlink" })
    );
    if (!isSafeEditorUrl(link)) {
      return Array.from(node.childNodes).flatMap((child) => textRunsFromNode(child, nextMarks));
    }
    return [
      new ExternalHyperlink({
        link: normalizeUrlForSafety(link),
        children: children.length ? children : [textRun("", { ...nextMarks, runStyle: "Hyperlink" })]
      })
    ];
  }

  return Array.from(node.childNodes).flatMap((child) => textRunsFromNode(child, nextMarks));
}

export function htmlToDocxRuns(html: string, marks: InlineMarks = {}): ParagraphChild[] {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const runs = Array.from(parsed.body.childNodes).flatMap((node) => textRunsFromNode(node, marks));
  return runs.length ? runs : [new TextRun("")];
}

function topLevelParagraphs(html: string): StructuredParagraph[] | null {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const children = Array.from(parsed.body.children);
  if (!children.length || children.some((child) => child.tagName.toLowerCase() !== "p")) return null;
  return children.map((child) => {
    const style = (child as HTMLElement).style;
    return {
      html: child.innerHTML,
      textAlign: style.textAlign,
      lineHeight: style.lineHeight,
      textIndent: style.textIndent
    };
  });
}

function docxAlignment(value: string | undefined) {
  if (value === "center") return AlignmentType.CENTER;
  if (value === "right") return AlignmentType.RIGHT;
  if (value === "left") return AlignmentType.LEFT;
  return undefined;
}

function structuredParagraphFormatting(
  paragraph: StructuredParagraph,
  baseIndent: { left?: number; right?: number } = {}
) {
  const alignment = docxAlignment(paragraph.textAlign);
  const lineHeight = Number(paragraph.lineHeight);
  const indentMatch = paragraph.textIndent.match(/^(\d+(?:\.\d+)?)em$/);
  const firstLineEm = indentMatch ? Number(indentMatch[1]) : 0;
  const indent = {
    ...baseIndent,
    ...(firstLineEm > 0 ? { firstLine: Math.round(firstLineEm * 360) } : {})
  };

  return {
    ...(alignment ? { alignment } : {}),
    ...(Number.isFinite(lineHeight) && lineHeight > 0 ? { spacing: { line: Math.round(lineHeight * 240) } } : {}),
    ...(Object.keys(indent).length ? { indent } : {})
  };
}

function listNumberingReference(block: Extract<ContentBlock, { type: "ordered-list" | "unordered-list" }>): string {
  return `kdp-${block.type}-${block.id}`;
}

function blockStyleKey(blockId: string): string {
  let hash = 2166136261;
  for (let index = 0; index < blockId.length; index += 1) {
    hash ^= blockId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const readable = blockId.replace(/[^a-z0-9_-]/gi, "_").slice(0, 40) || "block";
  return `${readable}_${(hash >>> 0).toString(36)}`;
}

function noteReferenceStyleId(note: Pick<NumberedNote, "id" | "kind">): string {
  return `${KDP_NOTE_REFERENCE_STYLE_PREFIX}_${note.kind}_${blockStyleKey(note.id)}`;
}

function noteBodyStyleId(note: Pick<NumberedNote, "id" | "kind">, lineIndex: number): string {
  return `${KDP_NOTE_BODY_STYLE_PREFIX}_${note.kind}_${blockStyleKey(note.id)}_${lineIndex}`;
}

function listStyleKey(block: Extract<ContentBlock, { type: "ordered-list" | "unordered-list" }>): string {
  return blockStyleKey(block.id);
}

function verseParagraphStyleId(block: Extract<ContentBlock, { type: "verse" }>): string {
  return `${KDP_VERSE_STYLE_PREFIX}_${blockStyleKey(block.id)}`;
}

function writtenNoteParagraphStyleId(
  block: Extract<ContentBlock, { type: "written-note" }>,
  kind: "Title" | "Body"
): string {
  return `${KDP_WRITTEN_NOTE_STYLE_PREFIX}${kind}_${blockStyleKey(block.id)}`;
}

function textMessageParagraphStyleId(
  block: Extract<ContentBlock, { type: "text-message" }>,
  entryIndex: number,
  direction: "incoming" | "outgoing",
  kind: "Sender" | "Body"
): string {
  return `${KDP_TEXT_MESSAGE_STYLE_PREFIX}${kind}_${blockStyleKey(block.id)}_${entryIndex}_${direction}`;
}

function imageParagraphStyleId(
  block: Extract<ContentBlock, { type: "image" }>,
  kind: "Asset" | "Caption",
  asset?: ImageAsset
): string {
  const width = asset?.width && Number.isFinite(asset.width) && asset.width > 0 ? Math.round(asset.width) : 0;
  const height = asset?.height && Number.isFinite(asset.height) && asset.height > 0 ? Math.round(asset.height) : 0;
  return `${KDP_IMAGE_STYLE_PREFIX}${kind}_${blockStyleKey(block.id)}_${normalizeImageDisplayWidth(block.displayWidth) ?? "auto"}_${width}x${height}`;
}

function listParagraphStyleId(block: Extract<ContentBlock, { type: "ordered-list" | "unordered-list" }>): string {
  return `KdpList_${listStyleKey(block)}`;
}

function listContinuationStyleId(block: Extract<ContentBlock, { type: "ordered-list" | "unordered-list" }>): string {
  return `KdpListContinuation_${listStyleKey(block)}`;
}

function listParagraphs(
  block: Extract<ContentBlock, { type: "ordered-list" | "unordered-list" }>,
  notes: NumberedNote[]
): Paragraph[] {
  const reference = listNumberingReference(block);
  const htmlItems = stringArray(block.htmlItems);
  return (Array.isArray(block.items) ? block.items : []).filter((item) => typeof item === "string").flatMap((item, index) => {
    const hydratedHtml = htmlWithDocxNoteRefs(htmlItems[index], notes);
    const structuredParagraphs = hydratedHtml ? topLevelParagraphs(hydratedHtml) : null;
    if (!structuredParagraphs) {
      return [
        new Paragraph({
          children: paragraphChildren(item, hydratedHtml),
          numbering: { reference, level: 0 },
          style: listParagraphStyleId(block)
        })
      ];
    }
    return structuredParagraphs.map(
      (paragraph, paragraphIndex) =>
        new Paragraph({
          children: htmlToDocxRuns(paragraph.html),
          ...structuredParagraphFormatting(paragraph, paragraphIndex === 0 ? {} : { left: 720 }),
          style: paragraphIndex === 0 ? listParagraphStyleId(block) : listContinuationStyleId(block),
          ...(paragraphIndex === 0 ? { numbering: { reference, level: 0 } } : {})
        })
    );
  });
}

function paragraphChildren(text: string, html?: unknown): ParagraphChild[] {
  const safeHtml = optionalString(html);
  return safeHtml ? htmlToDocxRuns(safeHtml) : [new TextRun(text)];
}

function tableCellParagraphs(text: string, isHeader: boolean, notes: NumberedNote[]): Paragraph[] {
  const baseMarks: InlineMarks = isHeader ? { runStyle: KDP_TABLE_HEADER_RUN_STYLE } : {};
  if (/<\/?[a-z][\s\S]*>/i.test(text)) {
    const hydratedHtml = htmlWithDocxNoteRefs(text, notes) ?? text;
    const structuredParagraphs = topLevelParagraphs(hydratedHtml);
    if (structuredParagraphs) {
      return structuredParagraphs.map(
        (paragraph) =>
          new Paragraph({
            children: htmlToDocxRuns(paragraph.html, baseMarks),
            ...structuredParagraphFormatting(paragraph)
          })
      );
    }
    return [new Paragraph({ children: htmlToDocxRuns(hydratedHtml, baseMarks) })];
  }
  return [new Paragraph({ children: [new TextRun({ text, ...(isHeader ? { style: KDP_TABLE_HEADER_RUN_STYLE } : {}) })] })];
}

function textLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

function htmlLines(html: string): string[] {
  return html.split(/<br\s*\/?>/i);
}

function collectNumberedNotes(blocks: ContentBlock[]): NumberedNote[] {
  const notes: NumberedNote[] = [];
  const addNote = (id: string, text: string, kind: ManuscriptNote["kind"] = "footnote") => {
    if (notes.some((note) => note.id === id)) return;
    notes.push({ id, kind, text, number: notes.length + 1 });
  };

  contentBlocks(blocks).forEach((block) => {
    if ((block.type === "paragraph" || block.type === "heading") && Array.isArray(block.notes) && block.notes.length) {
      block.notes.forEach((note) => {
        if (!note || typeof note !== "object") return;
        const noteId = stringValue(note.id);
        const noteText = stringValue(note.text);
        if (noteId && noteText) addNote(noteId, noteText, note.kind === "endnote" ? "endnote" : "footnote");
      });
    }
    richHtmlSnippets(block).forEach((html) => collectInlineNoteAttributes(html, addNote));
  });
  return notes;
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

function collectInlineNoteAttributes(
  html: string,
  addNote: (id: string, text: string, kind?: ManuscriptNote["kind"]) => void
) {
  const refs = html.matchAll(
    /<sup data-type="footnote-ref" data-note-id="([^"]+)"(?: data-note-kind="(footnote|endnote)")?(?: data-note-text="([^"]*)")?><\/sup>/g
  );
  for (const ref of refs) {
    if (ref[1] && ref[3]) addNote(ref[1], decodeHtmlAttribute(ref[3]), ref[2] === "endnote" ? "endnote" : "footnote");
  }
}

function htmlWithDocxNoteRefs(html: unknown, notes: NumberedNote[]): string | undefined {
  const safeHtml = optionalString(html);
  if (!safeHtml || !notes.length) return safeHtml;
  return safeHtml.replace(
    /<sup data-type="footnote-ref" data-note-id="([^"]+)"(?: data-note-kind="(?:footnote|endnote)")?(?: data-note-text="[^"]*")?><\/sup>/g,
    (_match, noteId: string) => {
      const note = notes.find((candidate) => candidate.id === noteId);
      return note ? `<span data-kdp-note-style="${noteReferenceStyleId(note)}">[${note.number}]</span>` : "";
    }
  );
}

function chapterNoteParagraphs(notes: NumberedNote[]): Paragraph[] {
  if (!notes.length) return [];
  return [
    new Paragraph({ text: "Notes", style: KDP_NOTES_HEADING_STYLE }),
    ...notes.flatMap((note) =>
      textLines(stringValue(note.text)).map((line, index) =>
        new Paragraph({
          text: `${index === 0 ? `${note.number}. ` : "   "}${line}`,
          style: noteBodyStyleId(note, index)
        })
      )
    )
  ];
}

function paragraphFormatting(block: Extract<ContentBlock, { type: "paragraph" | "heading" }>) {
  const alignment = docxAlignment(block.textAlign);
  const line = block.lineHeight ? Number(block.lineHeight) : NaN;

  return {
    ...(alignment ? { alignment } : {}),
    ...(Number.isFinite(line) && line > 0 ? { spacing: { line: Math.round(line * 240) } } : {})
  };
}

function docxHeadingLevel(level: Extract<ContentBlock, { type: "heading" }>["level"]) {
  const normalized = normalizeHeadingLevel(level);
  if (normalized === 1) return HeadingLevel.HEADING_1;
  if (normalized === 2) return HeadingLevel.HEADING_2;
  if (normalized === 3) return HeadingLevel.HEADING_3;
  return HeadingLevel.HEADING_4;
}

export function blockToParagraphs(
  block: ContentBlock,
  assets: ImageAsset[],
  notes: NumberedNote[] = [],
  layout?: ResolvedLayout,
  applyDropCap = false
): (Paragraph | Table)[] {
  switch (block.type) {
    case "heading":
      return [
        new Paragraph({
          children: paragraphChildren(stringValue(block.text), htmlWithDocxNoteRefs(block.html, notes)),
          ...(normalizeHeadingLevel(block.level) === 1 ? { style: KDP_CONTENT_HEADING_1_STYLE } : { heading: docxHeadingLevel(block.level) }),
          ...paragraphFormatting(block)
        })
      ];
    case "paragraph": {
      const firstLineIndent = normalizeFirstLineIndent(block.firstLineIndent);
      const hydratedHtml = htmlWithDocxNoteRefs(block.html, notes);
      const dropCapFrame =
        applyDropCap && layout?.dropCaps
          ? {
              type: " absolute" as "absolute",
              position: { x: 0, y: 0 },
              width: Math.round(layout.fontSizePt * 20 * 2.6),
              height: Math.round(layout.fontSizePt * 20 * 2.6),
              dropCap: DropCapType.DROP,
              lines: 3,
              wrap: FrameWrap.AROUND,
              anchor: {
                horizontal: FrameAnchorType.TEXT,
                vertical: FrameAnchorType.TEXT
              }
            }
          : undefined;
      return [
        new Paragraph({
          children: paragraphChildren(stringValue(block.text), hydratedHtml),
          style: KDP_PARAGRAPH_STYLE,
          ...paragraphFormatting(block),
          ...(firstLineIndent ? { indent: { firstLine: Math.round(firstLineIndent * 360) } } : {}),
          ...(dropCapFrame ? { frame: { ...dropCapFrame, type: "absolute" as const } } : {})
        })
      ];
    }
    case "blockquote":
      if (typeof block.html === "string" && block.html) {
        const hydratedHtml = htmlWithDocxNoteRefs(block.html, notes) ?? block.html;
        const structuredParagraphs = topLevelParagraphs(hydratedHtml);
        if (structuredParagraphs) {
          return structuredParagraphs.map(
            (paragraph) =>
              new Paragraph({
                children: htmlToDocxRuns(paragraph.html),
                ...structuredParagraphFormatting(paragraph, { left: 720, right: 720 }),
                style: KDP_BLOCKQUOTE_STYLE
              })
          );
        }
        return htmlLines(hydratedHtml).map(
          (line) =>
            new Paragraph({
              children: htmlToDocxRuns(line),
              indent: { left: 720, right: 720 },
              style: KDP_BLOCKQUOTE_STYLE
            })
        );
      }
      return textLines(stringValue(block.text)).map(
        (line) => new Paragraph({ text: line, indent: { left: 720, right: 720 }, style: KDP_BLOCKQUOTE_STYLE })
      );
    case "ordered-list":
    case "unordered-list":
      return listParagraphs(block, notes);
    case "table": {
      const rows = tableRows(block);
      if (!rows.length) return [new Paragraph({ text: "" })];
      return [
        new Table({
          rows: rows.map(
            (row, rowIndex) =>
              new TableRow({
                tableHeader: Boolean(block.headerRow && rowIndex === 0),
                children: row.map((cell) =>
                  new TableCell({
                    children: tableCellParagraphs(cell, Boolean(block.headerRow && rowIndex === 0), notes)
                  })
                ),
              }),
          ),
        }),
      ];
    }
    case "image": {
      const alt = stringValue(block.alt);
      const asset = imageAssets(assets).find((item) => item.id === block.assetId);
      const bytes = asset ? dataUrlToBytes(stringValue(asset.dataUrl)) : null;
      if (!asset || !bytes) return [new Paragraph({ text: `[Image: ${alt}]` })];
      const dimensions = imageDimensions(block, asset);
      const paragraphs = [
        new Paragraph({
          children: [
            new ImageRun({
              type: imageType(stringValue(asset.mimeType)),
              data: bytes,
              transformation: dimensions,
              altText: { name: alt || stringValue(asset.name), description: alt }
            })
          ],
          style: imageParagraphStyleId(block, "Asset", asset)
        })
      ];
      const caption = stringValue(block.caption);
      if (caption) {
        paragraphs.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: caption, italics: true })],
            style: imageParagraphStyleId(block, "Caption", asset)
          })
        );
      }
      return paragraphs;
    }
    case "page-break":
      return [new Paragraph({ children: [new PageBreak()] })];
    case "divider":
      return [new Paragraph({ text: "---", style: KDP_DIVIDER_STYLE })];
    case "scene-break": {
      const markerText = layout ? sceneBreakGlyph(layout, stringValue(block.marker)) : stringValue(block.marker) || "* * *";
      return [new Paragraph({ text: markerText, alignment: AlignmentType.CENTER, style: KDP_SCENE_BREAK_STYLE })];
    }
    case "ornamental-break":
      return [new Paragraph({ text: stringValue(block.ornament), alignment: AlignmentType.CENTER, style: KDP_ORNAMENTAL_BREAK_STYLE })];
    case "verse":
      if (typeof block.html === "string" && block.html) {
        const hydratedHtml = htmlWithDocxNoteRefs(block.html, notes) ?? block.html;
        const paragraphs = topLevelParagraphs(hydratedHtml);
        if (paragraphs) {
          return paragraphs.map(
            (paragraph) =>
              new Paragraph({
                children: htmlToDocxRuns(paragraph.html),
                ...structuredParagraphFormatting(paragraph, { left: 720 }),
                style: verseParagraphStyleId(block)
              })
          );
        }
        return [
          new Paragraph({ children: htmlToDocxRuns(hydratedHtml), indent: { left: 720 }, style: verseParagraphStyleId(block) })
        ];
      }
      return textLines(stringValue(block.text)).map(
        (line: string) => new Paragraph({ text: line, indent: { left: 720 }, style: verseParagraphStyleId(block) })
      );
    case "written-note": {
      const paras: Paragraph[] = [];
      const title = stringValue(block.title);
      if (title) {
        const titleAlignment = docxAlignment(block.titleTextAlign);
        const titleLineHeight = Number(block.titleLineHeight);
        paras.push(
          new Paragraph({
            children:
              typeof block.titleHtml === "string" && block.titleHtml
                ? htmlToDocxRuns(block.titleHtml, { bold: true })
                : [new TextRun({ text: title, bold: true })],
            ...(titleAlignment ? { alignment: titleAlignment } : {}),
            ...(Number.isFinite(titleLineHeight) && titleLineHeight > 0
              ? { spacing: { line: Math.round(titleLineHeight * 240) } }
              : {}),
            indent: { left: 720, right: 720 },
            style: writtenNoteParagraphStyleId(block, "Title")
          })
        );
      }
      if (typeof block.html === "string" && block.html) {
        const hydratedHtml = htmlWithDocxNoteRefs(block.html, notes) ?? block.html;
        const paragraphs = topLevelParagraphs(hydratedHtml);
        if (paragraphs) {
          paras.push(
            ...paragraphs.map(
              (paragraph) =>
                new Paragraph({
                  children: htmlToDocxRuns(paragraph.html),
                  ...structuredParagraphFormatting(paragraph, { left: 720, right: 720 }),
                  style: writtenNoteParagraphStyleId(block, "Body")
                })
            )
          );
          return paras;
        }
        paras.push(
          new Paragraph({
            children: htmlToDocxRuns(hydratedHtml),
            indent: { left: 720, right: 720 },
            style: writtenNoteParagraphStyleId(block, "Body")
          })
        );
        return paras;
      }
      paras.push(
        ...textLines(stringValue(block.text)).map(
          (line: string) =>
            new Paragraph({ text: line, indent: { left: 720, right: 720 }, style: writtenNoteParagraphStyleId(block, "Body") })
        )
      );
      return paras;
    }
    case "text-message":
      return (Array.isArray(block.entries) ? block.entries : []).flatMap((entry, entryIndex) => {
        if (!entry || typeof entry !== "object") return [];
        const direction = normalizeTextMessageDirection(entry.direction);
        const indent = { left: direction === "outgoing" ? 1440 : 360, right: direction === "outgoing" ? 360 : 1440 };
        const sender = typeof entry.sender === "string" && entry.sender ? entry.sender : "Unknown";
        const text = typeof entry.text === "string" ? entry.text : "";
        return [
          new Paragraph({
            children: [new TextRun({ text: `[${sender}]`, bold: true })],
            indent,
            style: textMessageParagraphStyleId(block, entryIndex, direction, "Sender")
          }),
          ...textLines(text).map(
            (line) =>
              new Paragraph({
                text: line,
                indent,
                style: textMessageParagraphStyleId(block, entryIndex, direction, "Body")
              })
          )
        ];
      });
  }
}

const TWIPS_PER_INCH = 1440;

function layoutForDocx(book: Book) {
  return resolveLayout(book.settings?.pdf, summarizeBookWords(book).totalWords);
}

const KDP_CHAPTER_LABEL_STYLE = "KdpChapterLabel";

/** Word file uses the chosen KDP trim size and mirrored margins so it can be uploaded as a manuscript. */
function docxPageProperties(layout: ResolvedLayout) {
  const isPrint = layout.trim.kind === "print";
  const gutterTwips = isPrint
    ? Math.max(0, Math.round((layout.gutterIn - layout.outsideMarginIn) * TWIPS_PER_INCH))
    : 0;
  return {
    page: {
      // Word expects portrait dimensions plus an orientation flag for wide pages such as 16:9.
      size: layout.trim.widthIn > layout.trim.heightIn
        ? {
            width: Math.round(layout.trim.heightIn * TWIPS_PER_INCH),
            height: Math.round(layout.trim.widthIn * TWIPS_PER_INCH),
            orientation: PageOrientation.LANDSCAPE
          }
        : { width: Math.round(layout.trim.widthIn * TWIPS_PER_INCH), height: Math.round(layout.trim.heightIn * TWIPS_PER_INCH) },
      margin: {
        top: Math.round(layout.topMarginIn * TWIPS_PER_INCH),
        bottom: Math.round(layout.bottomMarginIn * TWIPS_PER_INCH),
        left: Math.round(layout.gutterIn * TWIPS_PER_INCH),
        right: Math.round(layout.outsideMarginIn * TWIPS_PER_INCH),
        header: Math.round(Math.max(0.3, layout.topMarginIn - 0.35) * TWIPS_PER_INCH),
        footer: Math.round(Math.max(0.3, layout.bottomMarginIn - 0.35) * TWIPS_PER_INCH),
        ...(gutterTwips > 0 ? { gutter: gutterTwips } : {})
      }
    }
  };
}

export async function exportDocxBlob(book: Book): Promise<Blob> {
  const layout = layoutForDocx(book);
  const bookAssets = imageAssets(book.assets);
  const frontMatterItems = exportedFrontMatterItems(book);
  const bookChapters = chapters(book);
  const children: (Paragraph | Table)[] = [
    new Paragraph({ text: stringValue(book.title), style: KDP_BOOK_TITLE_STYLE }),
    new Paragraph({ text: stringValue(book.author), style: KDP_BOOK_AUTHOR_STYLE })
  ];

  for (const item of frontMatterItems) {
    const content = contentBlocks(item.content);
    const notes = collectNumberedNotes(content);
    children.push(new Paragraph({ text: stringValue(item.title), heading: HeadingLevel.HEADING_1 }));
    children.push(...content.flatMap((block) => blockToParagraphs(block, bookAssets, notes, layout, false)));
    children.push(...chapterNoteParagraphs(notes));
  }

  let hasChapterLabels = false;
  const headingAlign = layout.theme.id === "modern" || layout.theme.id === "thriller" ? AlignmentType.LEFT : AlignmentType.CENTER;

  for (let chapterIndex = 0; chapterIndex < bookChapters.length; chapterIndex += 1) {
    const chapter = bookChapters[chapterIndex];
    const content = contentBlocks(chapter.content);
    const notes = collectNumberedNotes(content);
    const heading = chapterHeading(stringValue(chapter.title), chapterIndex, layout.chapterTitleStyle);
    const hasBoth = Boolean(heading.label && heading.title);
    const headingText = hasBoth ? heading.title : heading.title || heading.label || stringValue(chapter.title);

    if (hasBoth) {
      children.push(
        new Paragraph({
          text: heading.label,
          alignment: headingAlign,
          pageBreakBefore: true,
          style: KDP_BOOK_AUTHOR_STYLE
        })
      );
    }
    children.push(
      new Paragraph({
        text: headingText,
        heading: HeadingLevel.HEADING_1,
        alignment: headingAlign,
        pageBreakBefore: !hasBoth
      })
    );

    let firstParagraphSeen = false;
    children.push(
      ...content.flatMap((block) => {
        const isFirstBodyParagraph =
          !firstParagraphSeen && block.type === "paragraph" && Boolean(stringValue(block.text).trim());
        if (block.type === "paragraph" && stringValue(block.text).trim()) {
          firstParagraphSeen = true;
        }
        return blockToParagraphs(block, bookAssets, notes, layout, isFirstBodyParagraph);
      })
    );
    children.push(...chapterNoteParagraphs(notes));
  }

  const exportBlocks = [...frontMatterItems.flatMap((item) => contentBlocks(item.content)), ...bookChapters.flatMap((chapter) => contentBlocks(chapter.content))];
  const listBlocks = exportBlocks.filter(
    (block): block is Extract<ContentBlock, { type: "ordered-list" | "unordered-list" }> =>
      block.type === "ordered-list" || block.type === "unordered-list"
  );
  const verseBlocks = exportBlocks.filter(
    (block): block is Extract<ContentBlock, { type: "verse" }> => block.type === "verse"
  );
  const writtenNoteBlocks = exportBlocks.filter(
    (block): block is Extract<ContentBlock, { type: "written-note" }> => block.type === "written-note"
  );
  const textMessageBlocks = exportBlocks.filter(
    (block): block is Extract<ContentBlock, { type: "text-message" }> => block.type === "text-message"
  );
  const imageBlocks = exportBlocks.filter(
    (block): block is Extract<ContentBlock, { type: "image" }> => block.type === "image"
  );
  const hasTableHeader = exportBlocks.some((block) => block.type === "table" && block.headerRow);
  const exportNotes = collectNumberedNotes(exportBlocks);
  const numberingConfig = listBlocks.map((block) => ({
    reference: listNumberingReference(block),
    levels: [
      {
        level: 0,
        format: block.type === "ordered-list" ? LevelFormat.DECIMAL : LevelFormat.BULLET,
        text: block.type === "ordered-list" ? "%1." : "•",
        alignment: AlignmentType.LEFT,
        ...(block.type === "ordered-list" && normalizeOrderedListStart(block.start) ? { start: normalizeOrderedListStart(block.start) } : {}),
        style: { paragraph: { indent: { left: 720, hanging: 360 } } }
      }
    ]
  }));
  const listParagraphStyles = listBlocks.flatMap((block) => [
    {
      id: listParagraphStyleId(block),
      name: listParagraphStyleId(block),
      basedOn: "Normal",
      next: "Normal"
    },
    {
      id: listContinuationStyleId(block),
      name: listContinuationStyleId(block),
      basedOn: "Normal",
      next: "Normal"
    }
  ]);
  const verseParagraphStyles = verseBlocks.map((block) => ({
    id: verseParagraphStyleId(block),
    name: verseParagraphStyleId(block),
    basedOn: "Normal",
    next: "Normal"
  }));
  const writtenNoteParagraphStyles = writtenNoteBlocks.flatMap((block) =>
    (["Title", "Body"] as const).map((kind) => ({
      id: writtenNoteParagraphStyleId(block, kind),
      name: writtenNoteParagraphStyleId(block, kind),
      basedOn: "Normal",
      next: "Normal"
    }))
  );
  const textMessageParagraphStyles = textMessageBlocks.flatMap((block) =>
    (Array.isArray(block.entries) ? block.entries : []).flatMap((entry, entryIndex) => {
      if (!entry || typeof entry !== "object") return [];
      const direction = normalizeTextMessageDirection(entry.direction);
      return (["Sender", "Body"] as const).map((kind) => ({
        id: textMessageParagraphStyleId(block, entryIndex, direction, kind),
        name: textMessageParagraphStyleId(block, entryIndex, direction, kind),
        basedOn: "Normal",
        next: "Normal"
      }));
    })
  );
  const imageParagraphStyles = imageBlocks.flatMap((block) => {
    const asset = bookAssets.find((candidate) => candidate.id === block.assetId);
    return (["Asset", "Caption"] as const).map((kind) => ({
      id: imageParagraphStyleId(block, kind, asset),
      name: imageParagraphStyleId(block, kind, asset),
      basedOn: "Normal",
      next: "Normal"
    }));
  });
  const bodySizeHalfPoints = Math.round(layout.fontSizePt * 2);
  const bodyLineTwips = Math.round(layout.lineSpacing * 240);
  const bodyFontName = cssFontFamily(layout.theme.bodyFont) ?? "Georgia";
  const headingFontName = cssFontFamily(layout.theme.headingFont) ?? bodyFontName;

  const paragraphStyles = [
    { id: KDP_BOOK_TITLE_STYLE, name: KDP_BOOK_TITLE_STYLE, basedOn: "Title", next: KDP_BOOK_AUTHOR_STYLE },
    { id: KDP_BOOK_AUTHOR_STYLE, name: KDP_BOOK_AUTHOR_STYLE, basedOn: "Normal", next: "Normal" },
    ...(hasChapterLabels
      ? [
          {
            id: KDP_CHAPTER_LABEL_STYLE,
            name: KDP_CHAPTER_LABEL_STYLE,
            basedOn: "Normal",
            next: "Heading1",
            run: {
              font: headingFontName,
              size: Math.max(16, bodySizeHalfPoints - 4),
              ...(layout.theme.chapterLabelCase === "small-caps" ? { smallCaps: true } : {}),
              ...(layout.theme.chapterLabelCase === "uppercase" ? { allCaps: true, bold: true } : {}),
              ...(layout.theme.chapterLabelCase === "italic" ? { italics: true } : {})
            }
          }
        ]
      : []),
    {
      id: KDP_PARAGRAPH_STYLE,
      name: KDP_PARAGRAPH_STYLE,
      basedOn: "Normal",
      next: KDP_PARAGRAPH_STYLE,
      run: { font: bodyFontName, size: bodySizeHalfPoints },
      paragraph: {
        spacing: { line: bodyLineTwips },
        alignment: layout.justify ? AlignmentType.BOTH : AlignmentType.LEFT
      }
    },
    ...(exportBlocks.some((block) => block.type === "divider")
      ? [{ id: KDP_DIVIDER_STYLE, name: KDP_DIVIDER_STYLE, basedOn: "Normal", next: KDP_PARAGRAPH_STYLE }]
      : []),
    ...listParagraphStyles,
    ...verseParagraphStyles,
    ...writtenNoteParagraphStyles,
    ...textMessageParagraphStyles,
    ...imageParagraphStyles,
    ...(exportBlocks.some((block) => block.type === "heading" && normalizeHeadingLevel(block.level) === 1)
      ? [{ id: KDP_CONTENT_HEADING_1_STYLE, name: KDP_CONTENT_HEADING_1_STYLE, basedOn: "Heading1", next: "Normal" }]
      : []),
    ...(exportBlocks.some((block) => block.type === "blockquote")
      ? [{ id: KDP_BLOCKQUOTE_STYLE, name: KDP_BLOCKQUOTE_STYLE, basedOn: "Normal", next: "Normal" }]
      : []),
    ...(exportBlocks.some((block) => block.type === "scene-break")
      ? [{ id: KDP_SCENE_BREAK_STYLE, name: KDP_SCENE_BREAK_STYLE, basedOn: "Normal", next: "Normal" }]
      : []),
    ...(exportBlocks.some((block) => block.type === "ornamental-break")
      ? [{ id: KDP_ORNAMENTAL_BREAK_STYLE, name: KDP_ORNAMENTAL_BREAK_STYLE, basedOn: "Normal", next: "Normal" }]
      : []),
    ...(exportNotes.length
      ? [{ id: KDP_NOTES_HEADING_STYLE, name: KDP_NOTES_HEADING_STYLE, basedOn: "Heading2", next: "Normal" }]
      : []),
    ...exportNotes.flatMap((note) =>
      textLines(stringValue(note.text)).map((_line, index) => ({
        id: noteBodyStyleId(note, index),
        name: noteBodyStyleId(note, index),
        basedOn: "Normal",
        next: "Normal"
      }))
    )
  ];
  const characterStyles = [
    ...(hasTableHeader
      ? [{ id: KDP_TABLE_HEADER_RUN_STYLE, name: KDP_TABLE_HEADER_RUN_STYLE, basedOn: "DefaultParagraphFont", run: { bold: true } }]
      : []),
    ...exportNotes.map((note) => ({
      id: noteReferenceStyleId(note),
      name: noteReferenceStyleId(note),
      basedOn: "DefaultParagraphFont",
      run: { superScript: true }
    }))
  ];
  const isPrintTrim = layout.trim.kind === "print";
  const titleHeaderText = stringValue(book.title) || stringValue(book.author);
  const authorHeaderText = stringValue(book.author) || stringValue(book.title);
  const doc = new Document({
    features: { updateFields: true },
    ...(isPrintTrim ? { evenAndOddHeaderAndFooters: true } : {}),
    ...(numberingConfig.length ? { numbering: { config: numberingConfig } } : {}),
    styles: {
      default: {
        document: {
          run: { font: bodyFontName, size: bodySizeHalfPoints },
          paragraph: {
            spacing: { line: bodyLineTwips },
            alignment: layout.justify ? AlignmentType.BOTH : AlignmentType.LEFT
          }
        }
      },
      paragraphStyles,
      characterStyles
    },
    sections: [
      {
        properties: docxPageProperties(layout),
        headers: layout.showHeaders
          ? {
              default: new Header({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ text: titleHeaderText, size: 16 })]
                  })
                ]
              }),
              even: new Header({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ text: authorHeaderText, size: 16 })]
                  })
                ]
              })
            }
          : undefined,
        footers: layout.showPageNumbers
          ? {
              default: new Footer({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ children: [PageNumber.CURRENT], size: 18 })]
                  })
                ]
              }),
              even: new Footer({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ children: [PageNumber.CURRENT], size: 18 })]
                  })
                ]
              })
            }
          : undefined,
        children
      }
    ]
  });
  return Packer.toBlob(doc);
}
