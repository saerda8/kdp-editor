import type { BookTheme, ChapterTitleStyle, PdfSettings, SceneBreakStyle, TrimSize } from "../domain/types";

/**
 * Shared typesetting choices for print PDF, EPUB and Word exports.
 * Sizes follow Amazon KDP paperback trim sizes; margins follow KDP's gutter table.
 */

/** "print" sizes are Amazon KDP paperback trims; "screen" sizes are for reading on screens or slides; "document" is office paper. */
export type TrimSizeKind = "print" | "screen" | "document";

export interface TrimSizeOption {
  id: TrimSize;
  label: string;
  widthIn: number;
  heightIn: number;
  note: string;
  kind: TrimSizeKind;
}

export const trimSizeGroups: { kind: TrimSizeKind; label: string }[] = [
  { kind: "print", label: "Paperback & hardcover (Amazon KDP)" },
  { kind: "screen", label: "Screens & slides" },
  { kind: "document", label: "Office paper" }
];

export const trimSizeOptions: TrimSizeOption[] = [
  { id: "5x8", label: "5 × 8 in", widthIn: 5, heightIn: 8, note: "Popular fiction, novellas", kind: "print" },
  { id: "5.25x8", label: "5.25 × 8 in", widthIn: 5.25, heightIn: 8, note: "Fiction", kind: "print" },
  { id: "5.5x8.5", label: "5.5 × 8.5 in", widthIn: 5.5, heightIn: 8.5, note: "Fiction, memoir", kind: "print" },
  { id: "6x9", label: "6 × 9 in", widthIn: 6, heightIn: 9, note: "Most common KDP size", kind: "print" },
  { id: "5.06x7.81", label: "5.06 × 7.81 in", widthIn: 5.06, heightIn: 7.81, note: "UK B-format paperback", kind: "print" },
  { id: "5.5x8.25", label: "5.5 × 8.25 in", widthIn: 5.5, heightIn: 8.25, note: "Fiction", kind: "print" },
  { id: "6.14x9.21", label: "6.14 × 9.21 in", widthIn: 6.14, heightIn: 9.21, note: "Royal, non-fiction", kind: "print" },
  { id: "4.25x6.87", label: "4.25 × 6.87 in", widthIn: 4.25, heightIn: 6.87, note: "Mass-market pocket", kind: "print" },
  { id: "7x10", label: "7 × 10 in", widthIn: 7, heightIn: 10, note: "Workbooks, textbooks", kind: "print" },
  { id: "8.5x11", label: "8.5 × 11 in (Letter)", widthIn: 8.5, heightIn: 11, note: "Manuals, large print", kind: "print" },
  { id: "a5", label: "A5 · 5.83 × 8.27 in", widthIn: 5.83, heightIn: 8.27, note: "Europe / Asia standard", kind: "print" },
  { id: "16x9", label: "16:9 widescreen", widthIn: 10, heightIn: 5.625, note: "Monitors, TVs, slides", kind: "screen" },
  { id: "4x3", label: "4:3 standard", widthIn: 10, heightIn: 7.5, note: "Tablets, classic slides", kind: "screen" },
  { id: "9x16", label: "9:16 phone", widthIn: 5.625, heightIn: 10, note: "Reading on a phone", kind: "screen" },
  { id: "a4", label: "A4 · 8.27 × 11.69 in", widthIn: 8.27, heightIn: 11.69, note: "Office paper, sharing drafts", kind: "document" }
];

export interface ThemeOption {
  id: BookTheme;
  label: string;
  description: string;
  bodyFont: string;
  headingFont: string;
  chapterLabelCase: "small-caps" | "uppercase" | "italic";
  ornament: string;
  accent: string;
}

export const themeOptions: ThemeOption[] = [
  {
    id: "classic",
    label: "Classic",
    description: "Traditional serif, centered small-caps chapter numbers, fleuron breaks.",
    bodyFont: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
    headingFont: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
    chapterLabelCase: "small-caps",
    ornament: "❦",
    accent: "#333333"
  },
  {
    id: "modern",
    label: "Modern",
    description: "Clean sans-serif headings, left aligned chapter openers, minimal rules.",
    bodyFont: 'Georgia, "Times New Roman", serif',
    headingFont: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
    chapterLabelCase: "uppercase",
    ornament: "—",
    accent: "#222222"
  },
  {
    id: "romance",
    label: "Romance",
    description: "Elegant italic chapter titles with flourish ornaments.",
    bodyFont: 'Garamond, "EB Garamond", Georgia, serif',
    headingFont: 'Garamond, "EB Garamond", Georgia, serif',
    chapterLabelCase: "italic",
    ornament: "❧",
    accent: "#5a2a3c"
  },
  {
    id: "thriller",
    label: "Thriller",
    description: "Bold condensed uppercase headings, strong chapter numbers.",
    bodyFont: 'Georgia, "Times New Roman", serif',
    headingFont: '"Arial Narrow", "Segoe UI", Arial, sans-serif',
    chapterLabelCase: "uppercase",
    ornament: "■",
    accent: "#111111"
  },
  {
    id: "fantasy",
    label: "Fantasy",
    description: "Old-style serif, decorative drop caps, ornate scene breaks.",
    bodyFont: '"Book Antiqua", Palatino, Georgia, serif',
    headingFont: '"Book Antiqua", Palatino, Georgia, serif',
    chapterLabelCase: "small-caps",
    ornament: "⁂",
    accent: "#3a2a12"
  },
  {
    id: "literary",
    label: "Literary",
    description: "Quiet, airy layout with generous chapter sinkage and a dinkus.",
    bodyFont: 'Georgia, "Times New Roman", serif',
    headingFont: 'Georgia, "Times New Roman", serif',
    chapterLabelCase: "italic",
    ornament: "· · ·",
    accent: "#444444"
  }
];

export interface ResolvedLayout {
  trim: TrimSizeOption;
  theme: ThemeOption;
  fontSizePt: number;
  lineSpacing: number;
  outsideMarginIn: number;
  gutterIn: number;
  topMarginIn: number;
  bottomMarginIn: number;
  showHeaders: boolean;
  showPageNumbers: boolean;
  dropCaps: boolean;
  chapterTitleStyle: ChapterTitleStyle;
  chaptersStartOnRight: boolean;
  sceneBreakStyle: SceneBreakStyle;
  justify: boolean;
  hyphenate: boolean;
  rtl: boolean;
}

/** KDP inside-margin (gutter) minimum grows with page count. */
export function kdpGutterInches(pageCount: number): number {
  if (pageCount <= 150) return 0.375;
  if (pageCount <= 300) return 0.5;
  if (pageCount <= 500) return 0.625;
  if (pageCount <= 700) return 0.75;
  return 0.875;
}

/** Rough page estimate used to pick a safe gutter before the PDF is rendered. */
export function estimatePageCount(wordCount: number, trim: TrimSizeOption, fontSizePt: number): number {
  const wordsPerSquareInch = 15 * Math.pow(11 / fontSizePt, 2);
  const textArea = Math.max(1, (trim.widthIn - 1.25) * (trim.heightIn - 1.5));
  return Math.ceil(wordCount / (wordsPerSquareInch * textArea)) + 8;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function resolveLayout(pdf: Partial<PdfSettings> | undefined, wordCount = 0): ResolvedLayout {
  const settings = pdf && typeof pdf === "object" ? pdf : {};
  const trim = trimSizeOptions.find((option) => option.id === settings.trimSize) ?? trimSizeOptions.find((option) => option.id === "6x9")!;
  const theme = themeOptions.find((option) => option.id === settings.theme) ?? themeOptions[0];
  const fontSizePt = clampNumber(settings.fontSizePt, 9, 14, 11);
  const isPrint = trim.kind === "print";
  // Wide screen pages get roomier side margins so lines stay a comfortable reading length.
  const screenSideMargin = trim.widthIn > trim.heightIn ? trim.widthIn * 0.14 : 0;
  const outsideMarginIn = Math.max(clampNumber(settings.marginInches, 0.375, 1.5, 0.75), screenSideMargin);
  const pageEstimate = estimatePageCount(wordCount, trim, fontSizePt);
  return {
    trim,
    theme,
    fontSizePt,
    lineSpacing: clampNumber(settings.lineSpacing, 1.1, 2, 1.4),
    outsideMarginIn,
    // Only bound books need a wider inside margin for the spine.
    gutterIn: isPrint ? Math.max(outsideMarginIn, kdpGutterInches(pageEstimate) + 0.125) : outsideMarginIn,
    topMarginIn: Math.max(0.6, outsideMarginIn),
    bottomMarginIn: Math.max(0.6, outsideMarginIn),
    showHeaders: settings.showHeaders === true,
    showPageNumbers: settings.showPageNumbers !== false,
    dropCaps: settings.dropCaps !== false,
    chapterTitleStyle:
      settings.chapterTitleStyle === "title-only" || settings.chapterTitleStyle === "number-only" ? settings.chapterTitleStyle : "number-and-title",
    chaptersStartOnRight: isPrint && settings.chaptersStartOnRight === true,
    sceneBreakStyle:
      settings.sceneBreakStyle === "asterisks" || settings.sceneBreakStyle === "ornament" || settings.sceneBreakStyle === "blank"
        ? settings.sceneBreakStyle
        : "theme",
    justify: settings.justify !== false,
    hyphenate: settings.hyphenate !== false,
    rtl: settings.readingDirection === "rtl"
  };
}

const numberWords = [
  "Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty"
];

export function chapterNumberLabel(index: number): string {
  const number = index + 1;
  return `Chapter ${number <= 20 ? numberWords[number] : number}`;
}

const romanNumeralPattern = /^(?:M{0,3})(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;
const englishOnesAndTeens = numberWords.slice(1, 20).map((word) => word.toLowerCase());
const englishTens = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const englishUnits = numberWords.slice(1, 10).map((word) => word.toLowerCase());
const englishNumberWordPattern = `(?:${englishTens.join("|")})(?:[-\\s]+(?:${englishUnits.join("|")}))?|${englishOnesAndTeens.join("|")}`;

/** Strips a leading "Chapter 3:" / "Chapter Three -" so the label is not printed twice. */
export function chapterTitleWithoutNumber(title: string): string {
  const match = title.match(
    new RegExp(
      `^\\s*chapter\\s+([0-9]+|[IVXLCDM]+|${englishNumberWordPattern})(?:\\s*([:.\\-–—])\\s*(.*)|\\s*)$`,
      "i"
    )
  );
  if (!match) return title.trim();
  const token = match[1];
  if (!/^[0-9]+$/.test(token) && !new RegExp(`^(?:${englishNumberWordPattern})$`, "i").test(token)) {
    if (token !== token.toUpperCase() || !romanNumeralPattern.test(token)) {
      return title.trim();
    }
  }
  return (match[3] ?? "").trim();
}

export interface ChapterHeading {
  label: string;
  title: string;
}

export function chapterHeading(title: string, index: number, style: ChapterTitleStyle): ChapterHeading {
  const cleanTitle = chapterTitleWithoutNumber(title);
  const titleIsJustNumber = cleanTitle === "";
  if (style === "number-only") return { label: chapterNumberLabel(index), title: "" };
  if (style === "title-only") return { label: "", title: titleIsJustNumber ? title.trim() : cleanTitle };
  return { label: chapterNumberLabel(index), title: titleIsJustNumber ? "" : cleanTitle };
}

export function sceneBreakGlyph(layout: ResolvedLayout, marker?: string): string {
  if (layout.sceneBreakStyle === "asterisks") return "* * *";
  if (layout.sceneBreakStyle === "ornament") return layout.theme.ornament;
  if (layout.sceneBreakStyle === "blank") return "";
  return marker && marker.trim() ? marker : layout.theme.ornament;
}
