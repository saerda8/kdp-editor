import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { isChapterHeading, isPageNumberLine, joinHyphenatedLines, paragraphsToMarkdown, type TextParagraph } from "./manuscriptText";
import { isOrnamentPresetText } from "../src/editor/ornamentPresets";

interface PdfLine {
  text: string;
  y: number;
  x: number;
  height: number;
  pageIndex: number;
  dropCap?: boolean;
}

interface TextItemLike {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** One text item spaced out letter by letter ("c h a p t e r") comes back as a normal word. */
function collapseLetterSpacing(text: string): string {
  return /^(?:\S ){2,}\S$/.test(text) ? text.replace(/ /g, "") : text;
}

/**
 * Groups positioned text items into visual lines. A space is inserted only when the horizontal gap
 * looks like a word gap. A single oversized letter (a drop cap) is lifted out first and glued to the
 * start of the topmost line beside it, so "I" + "t was the kind" reads "It was the kind".
 */
function pageLines(items: TextItemLike[], pageIndex: number): PdfLine[] {
  const visible = items
    .filter((item) => item.str)
    .map((item) => ({ ...item, str: collapseLetterSpacing(item.str), height: Math.abs(item.height || item.transform[3] || 0) }));
  const textHeights = visible.filter((item) => item.str.trim().length > 1).map((item) => item.height);
  const bodyHeight = median(textHeights) || 10;
  const dropCaps = visible.filter((item) => /^[A-Za-z]$/.test(item.str) && item.height > bodyHeight * 2.2);
  const ordered = visible
    .filter((item) => !dropCaps.includes(item))
    .sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);

  const lines: (PdfLine & { endX: number })[] = [];
  for (const item of ordered) {
    const x = item.transform[4];
    const y = item.transform[5];
    const height = item.height || bodyHeight;
    const current = lines[lines.length - 1];
    if (current && Math.abs(current.y - y) <= Math.max(2, Math.min(current.height, height) * 0.4)) {
      const gap = x - current.endX;
      const wordGap = gap > Math.min(current.height, height) * 0.22;
      const needsSpace = wordGap && !current.text.endsWith(" ") && !item.str.startsWith(" ");
      current.text += (needsSpace ? " " : "") + item.str;
      current.height = Math.max(current.height, height);
      current.endX = Math.max(current.endX, x + (item.width || 0));
    } else if (item.str.trim()) {
      lines.push({ text: item.str, x, y, height, pageIndex, endX: x + (item.width || 0) });
    }
  }

  for (const cap of dropCaps) {
    const capX = cap.transform[4];
    const capY = cap.transform[5];
    const beside = lines
      .filter((line) => line.x > capX && line.y >= capY - bodyHeight && line.y <= capY + cap.height)
      .sort((a, b) => b.y - a.y)[0];
    if (beside) {
      beside.text = cap.str + beside.text.trimStart();
      beside.dropCap = true;
    }
  }

  return lines
    .map(({ endX: _endX, ...line }) => ({ ...line, text: line.text.replace(/\s+/g, " ").trim() }))
    .filter((line) => line.text);
}

/**
 * Running heads and folios sit at the very top or bottom of a page, set apart from the text block by
 * a wider gap. Only those edge lines are candidates; they are removed when they repeat across pages
 * (book title, author, chapter name) or are a bare page number.
 */
function stripPageFurniture(pages: PdfLine[][]): PdfLine[][] {
  const normalize = (text: string) => text.trim().replace(/\d+/g, "#").toLowerCase();
  const edgeCandidates = pages.map((lines) => {
    const candidates = new Set<PdfLine>();
    if (lines.length < 2) {
      lines.filter((line) => isPageNumberLine(line.text)).forEach((line) => candidates.add(line));
      return candidates;
    }
    const sorted = [...lines].sort((a, b) => b.y - a.y);
    const bodyHeight = median(sorted.map((line) => line.height)) || 10;
    const top = sorted[0];
    const bottom = sorted[sorted.length - 1];
    if (top.y - sorted[1].y > bodyHeight * 1.8 && top.height <= bodyHeight * 1.2) candidates.add(top);
    if (sorted[sorted.length - 2].y - bottom.y > bodyHeight * 1.8) candidates.add(bottom);
    return candidates;
  });
  const counts = new Map<string, number>();
  for (const candidates of edgeCandidates) {
    for (const key of new Set([...candidates].map((line) => normalize(line.text)))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const threshold = pages.length < 4 ? 2 : Math.max(2, Math.floor(pages.length * 0.25));
  return pages.map((lines, pageIndex) =>
    lines.filter((line) => {
      if (!edgeCandidates[pageIndex].has(line)) return true;
      if (isPageNumberLine(line.text)) return false;
      if (line.text.length >= 70) return true;
      // Set smaller than the body and pushed to the edge: a running head even if it changes per chapter.
      const smallerThanBody = line.height < (median(lines.map((other) => other.height)) || 10) * 0.85;
      return !(smallerThanBody || (counts.get(normalize(line.text)) ?? 0) >= threshold);
    })
  );
}

function titleCase(text: string): string {
  return text === text.toLowerCase() ? text.replace(/\b([a-z])/g, (letter) => letter.toUpperCase()) : text;
}

/** Undo small-caps first lines from typeset books: "IT WAS THE KIND OF RAIN that made" -> "It was the kind of rain that made". */
function normalizeSmallCapsOpening(text: string): string {
  const match = text.match(/^((?:[A-Z'’]+\s+){2,}[A-Z'’]+)(\s+[a-z]|$)/);
  if (!match) return text;
  const caps = match[1].toLowerCase();
  return caps.charAt(0).toUpperCase() + caps.slice(1) + text.slice(match[1].length);
}

function isTocEntry(text: string): boolean {
  return text.length <= 110 && /\S\s+\d{1,4}$/.test(text);
}

function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function looksLikeDedicationOrEpigraph(paragraphs: TextParagraph[]): boolean {
  return paragraphs.some(({ text }) => {
    const trimmed = text.trim();
    if (/^(?:dedicated\s+to|in\s+(?:loving\s+)?memory\s+of)\b/i.test(trimmed)) return true;
    if (/^(?:for|to)\s+(?:my|our)\b/i.test(trimmed)) return true;
    if (/^["“‘].+["”’]/.test(trimmed)) return true;
    if (/^(?:[—–-]|--)\s*\S/.test(trimmed)) return true;
    if (/\b[a-z]{2,}[.!?]["”’)]*$/.test(trimmed)) return true;
    return false;
  });
}

/**
 * Only skip pre-chapter front matter when it looks like a title/copyright block rather than
 * a dedication, epigraph, or unmarked opening text.
 */
export function shouldSkipFrontMatter(frontMatter: TextParagraph[]): boolean {
  if (!frontMatter.length) return false;
  const combined = frontMatter.map((paragraph) => paragraph.text).join("\n");
  if (/\b(?:copyright|all rights reserved|isbn)\b|©/i.test(combined)) {
    return true;
  }
  if (looksLikeDedicationOrEpigraph(frontMatter)) {
    return false;
  }
  const totalWords = frontMatter.reduce((sum, paragraph) => sum + wordCount(paragraph.text), 0);
  const everyParagraphVeryShort = frontMatter.every(
    (paragraph) => paragraph.text.trim().length <= 80 && wordCount(paragraph.text) <= 12
  );
  return everyParagraphVeryShort && totalWords < 60;
}

export async function importPdfBuffer(buffer: Buffer): Promise<{ markdown: string; messages: string[] }> {
  const loadingTask = getDocument({ data: new Uint8Array(buffer), useSystemFonts: true });
  const pages: PdfLine[][] = [];
  let pageCount = 0;
  try {
    const pdf = await loadingTask.promise;
    pageCount = pdf.numPages;
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(pageLines(content.items as TextItemLike[], pageNumber - 1));
    }
  } finally {
    await loadingTask.destroy();
  }

  const totalText = pages.reduce((sum, lines) => sum + lines.reduce((count, line) => count + line.text.length, 0), 0);
  if (totalText < 20) {
    throw new Error("This PDF has no selectable text (it may be scanned images). Export it from your word processor as a text PDF or DOCX and try again.");
  }

  const allLines = stripPageFurniture(pages).flat();

  const bodyHeight = median(allLines.map((line) => line.height)) || 10;
  const bodyX = median(allLines.map((line) => line.x));
  const pageTops = new Map<number, number>();
  for (const line of allLines) pageTops.set(line.pageIndex, Math.max(pageTops.get(line.pageIndex) ?? -Infinity, line.y));
  const typicalTop = median([...pageTops.values()]);
  const isLarge = (line: PdfLine) => line.height > bodyHeight * 1.35;

  const paragraphs: TextParagraph[] = [];
  let currentLines: string[] = [];
  let previous: PdfLine | null = null;

  const flush = () => {
    if (!currentLines.length) return;
    paragraphs.push({ text: joinHyphenatedLines(currentLines).join(" ") });
    currentLines = [];
  };

  for (const line of allLines) {
    if (isLarge(line) && line.text.length <= 80) {
      flush();
      const last = paragraphs[paragraphs.length - 1];
      const sameOpener = previous && previous.pageIndex === line.pageIndex;
      if (last && sameOpener && (last.heading || isChapterHeading(last.text)) && !/:/.test(last.text)) {
        last.text = `${titleCase(last.text)}: ${line.text}`;
        last.heading = true;
      } else {
        paragraphs.push({ text: line.text, heading: true });
      }
      previous = line;
      continue;
    }
    if (previous) {
      const newPage = previous.pageIndex !== line.pageIndex;
      const firstOnPage = newPage;
      const sunk = firstOnPage && line.y < typicalTop - bodyHeight * 3;
      const gap = newPage ? bodyHeight * 1.2 : previous.y - line.y;
      const indented = line.x > bodyX + bodyHeight * 0.8;
      const previousEndedSentence = /[.!?"'”’)]$/.test(previous.text);
      if (line.dropCap || sunk || gap > bodyHeight * 1.9 || (indented && previousEndedSentence) || isLarge(previous) || isTocEntry(previous.text)) flush();
    }
    const opensChapter = line.dropCap || !previous || isLarge(previous) || paragraphs[paragraphs.length - 1]?.heading === true && !currentLines.length;
    currentLines.push(opensChapter ? normalizeSmallCapsOpening(line.text) : line.text);
    previous = line;
  }
  flush();

  // Drop the printed table of contents and lone ornaments that only decorate chapter openers.
  const cleaned: TextParagraph[] = [];
  let inToc = false;
  for (const paragraph of paragraphs) {
    const text = paragraph.text.trim();
    if (/^(table of )?contents$/i.test(text)) {
      inToc = true;
      continue;
    }
    if (inToc && isTocEntry(text)) continue;
    inToc = false;
    const previousParagraph = cleaned[cleaned.length - 1];
    if (isOrnamentPresetText(text) && (previousParagraph?.heading || (previousParagraph && isChapterHeading(previousParagraph.text)))) continue;
    if (!paragraph.heading && isChapterHeading(text) && text.length < 40) {
      cleaned.push({ text: titleCase(text), heading: true });
      continue;
    }
    cleaned.push(paragraph);
  }

  // Title page and copyright page are rebuilt by the app on export; drop them when a real chapter follows.
  const firstChapter = cleaned.findIndex((paragraph) => paragraph.heading && isChapterHeading(paragraph.text));
  const frontMatter = firstChapter > 0 ? cleaned.slice(0, firstChapter) : [];
  const body = shouldSkipFrontMatter(frontMatter) ? cleaned.slice(firstChapter) : cleaned;

  const messages = [`Read ${pageCount} PDF page${pageCount === 1 ? "" : "s"}. Page numbers, running headers and the printed contents page were removed.`];
  if (body !== cleaned) messages.push("The title and copyright pages were skipped; they are generated again when you export.");
  return { markdown: paragraphsToMarkdown(body), messages };
}