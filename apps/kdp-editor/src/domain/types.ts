export type FrontMatterKind = "title-page" | "copyright" | "toc" | "description";
export type ReadingDirection = "ltr" | "rtl";
export type TrimSize =
  | "6x9"
  | "5.5x8.5"
  | "5x8"
  | "4.25x6.87"
  | "5.25x8"
  | "5.06x7.81"
  | "5.5x8.25"
  | "6.14x9.21"
  | "7x10"
  | "8.5x11"
  | "a5"
  | "a4"
  | "16x9"
  | "4x3"
  | "9x16";
export type BookTheme = "classic" | "modern" | "romance" | "thriller" | "fantasy" | "literary";
export type ChapterTitleStyle = "number-and-title" | "title-only" | "number-only";
export type SceneBreakStyle = "theme" | "asterisks" | "ornament" | "blank";
export type TextAlign = "left" | "center" | "right";
export type TextMessageDirection = "incoming" | "outgoing";
export type ChapterDraftStatus = "todo" | "drafting" | "revision" | "done";
export type ImageDisplayWidth = "small" | "medium" | "full";

export interface TextMessageEntry {
  id: string;
  sender: string;
  direction: TextMessageDirection;
  text: string;
}

export interface ManuscriptNote {
  id: string;
  kind: "footnote" | "endnote";
  text: string;
}

export type ContentBlock =
  | { id: string; type: "paragraph"; text: string; html?: string; notes?: ManuscriptNote[]; firstLineIndent?: number; textAlign?: TextAlign; lineHeight?: string }
  | { id: string; type: "heading"; level: 1 | 2 | 3 | 4; text: string; html?: string; notes?: ManuscriptNote[]; textAlign?: TextAlign; lineHeight?: string }
  | { id: string; type: "blockquote"; text: string; html?: string }
  | { id: string; type: "ordered-list"; items: string[]; htmlItems?: string[]; start?: number }
  | { id: string; type: "unordered-list"; items: string[]; htmlItems?: string[] }
  | { id: string; type: "image"; assetId: string; alt: string; caption?: string; displayWidth?: ImageDisplayWidth }
  | { id: string; type: "table"; rows: string[][]; headerRow?: boolean }
  | { id: string; type: "page-break" }
  | { id: string; type: "divider" }
  | { id: string; type: "scene-break"; marker?: string }
  | { id: string; type: "ornamental-break"; ornament: string }
  | { id: string; type: "verse"; text: string; html?: string }
  | {
      id: string;
      type: "written-note";
      title?: string;
      titleHtml?: string;
      titleTextAlign?: TextAlign;
      titleLineHeight?: string;
      text: string;
      html?: string;
    }
  | { id: string; type: "text-message"; entries: TextMessageEntry[] };

export interface FrontMatterItem {
  id: string;
  kind: FrontMatterKind;
  title: string;
  content: ContentBlock[];
  includeInExport: boolean;
}

export interface ChapterPlanning {
  synopsis?: string;
  status?: ChapterDraftStatus;
  pov?: string;
  location?: string;
  storyDate?: string;
  notes?: string;
}

export interface Chapter {
  id: string;
  title: string;
  content: ContentBlock[];
  importBatchId?: string;
  planning?: ChapterPlanning;
}

export interface ImageAsset {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  width?: number;
  height?: number;
}

export interface Bookmark {
  id: string;
  chapterId: string;
  blockId: string;
  name: string;
  note?: string;
  color?: "yellow" | "blue" | "green" | "red";
  resolved: boolean;
}

export interface ManualVersion {
  id: string;
  name: string;
  note?: string;
  createdAt: string;
  snapshot: Book;
}

export type ImportDiagnosticSeverity = "warning" | "info";

export type ImportDiagnosticType =
  | "converter-message"
  | "empty-chapter"
  | "short-chapter"
  | "page-artifact"
  | "missing-image-asset"
  | "image-missing-alt"
  | "complex-table";

export interface ImportDiagnosticIssue {
  id: string;
  severity: ImportDiagnosticSeverity;
  type: ImportDiagnosticType;
  title: string;
  message: string;
  chapterId?: string;
  blockId?: string;
}

export interface ImportDiagnostics {
  summary: {
    chapterCount: number;
    imageCount: number;
    tableCount: number;
    wordCount: number;
  };
  issues: ImportDiagnosticIssue[];
}

export interface ImportBatch {
  id: string;
  sourceName: string;
  sourceType: "docx" | "markdown" | "txt" | "pdf" | "doc" | "epub";
  createdAt: string;
  chapterIds: string[];
  assetIds: string[];
  diagnostics?: ImportDiagnostics;
}

export interface PdfSettings {
  trimSize: TrimSize;
  marginInches: number;
  readingDirection: ReadingDirection;
  showPageNumbers: boolean;
  showHeaders: boolean;
  /** Typesetting choices below are optional so books saved before they existed keep working. */
  theme?: BookTheme;
  fontSizePt?: number;
  lineSpacing?: number;
  dropCaps?: boolean;
  chapterTitleStyle?: ChapterTitleStyle;
  chaptersStartOnRight?: boolean;
  sceneBreakStyle?: SceneBreakStyle;
  justify?: boolean;
  hyphenate?: boolean;
}

export interface ExportSettings {
  pdf: PdfSettings;
}

export interface Book {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  description: string;
  language?: string;
  publisher?: string;
  imprint?: string;
  exportBaseName?: string;
  frontMatter: FrontMatterItem[];
  chapters: Chapter[];
  assets: ImageAsset[];
  bookmarks: Bookmark[];
  versions: ManualVersion[];
  importBatches: ImportBatch[];
  settings: ExportSettings;
  updatedAt: string;
}
