/**
 * Turns raw manuscript text (from PDF or legacy .doc) into Markdown the client already knows how to import:
 * "# " chapter headings and blank-line separated paragraphs.
 */

const chapterWordNumbers =
  "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty";

const chapterHeadingPattern = new RegExp(
  `^(?:(?:chapter|part|book)\\s+(?:\\d+|[ivxlcdm]+|${chapterWordNumbers})\\b.*|prologue\\b.*|epilogue\\b.*|interlude\\b.*|第[一二三四五六七八九十百千0-9]+[章回节卷].*)$`,
  "i"
);

export function isChapterHeading(line: string): boolean {
  const text = line.trim();
  return text.length > 0 && text.length <= 80 && chapterHeadingPattern.test(text);
}

/** A bare page number like "12", "- 12 -", or "Page 12". */
export function isPageNumberLine(line: string): boolean {
  return /^[-–—\s]*(?:page\s+)?\d{1,4}[-–—\s]*$/i.test(line.trim());
}

/** Scene-break markers such as "* * *", "***", "---", "# # #", or "~ ~ ~". */
export function isSceneBreakLine(line: string): boolean {
  return /^(?:(\*\s*){3,}|(-\s*){3,}|(#\s*){3,}|(~\s*){3,})$/.test(line.trim());
}

/** Joins words broken across lines with a hyphen ("remem-\nber" -> "remember"). */
export function joinHyphenatedLines(lines: string[]): string[] {
  const result: string[] = [];
  for (const line of lines) {
    const previous = result[result.length - 1];
    if (previous !== undefined && /[a-z]-$/i.test(previous) && /^[a-z]/.test(line)) {
      result[result.length - 1] = previous.slice(0, -1) + line;
    } else {
      result.push(line);
    }
  }
  return result;
}

export interface TextParagraph {
  text: string;
  heading?: boolean;
}

/** Converts paragraphs to Markdown, promoting a chapter heading wherever one is detected. */
export function paragraphsToMarkdown(paragraphs: TextParagraph[]): string {
  const blocks: string[] = [];
  for (const paragraph of paragraphs) {
    const text = paragraph.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (isSceneBreakLine(text)) blocks.push(text);
    else if (paragraph.heading || isChapterHeading(text)) blocks.push(`# ${text}`);
    else blocks.push(text.replace(/^([#>*+-]|\d+[.)])(\s)/, "\\$1$2"));
  }
  return blocks.join("\n\n") + "\n";
}

/** Plain text (one paragraph per line or blank-line separated) to Markdown. */
export function plainTextToMarkdown(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n").replace(/\u000c/g, "\n\n");
  const usesBlankLines = /\n\s*\n/.test(normalized);
  const rawParagraphs = usesBlankLines ? normalized.split(/\n\s*\n/) : normalized.split("\n");
  return paragraphsToMarkdown(
    rawParagraphs
      .map((paragraph) => joinHyphenatedLines(paragraph.split("\n").map((line) => line.trim()).filter(Boolean)).join(" "))
      .filter((paragraph) => paragraph && !isPageNumberLine(paragraph))
      .map((paragraph) => ({ text: paragraph }))
  );
}