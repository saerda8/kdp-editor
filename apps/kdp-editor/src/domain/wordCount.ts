import type { Book, Chapter, ContentBlock, ManuscriptNote } from "./types";

export interface ChapterWordSummary {
  chapterId: string;
  title: string;
  words: number;
}

export interface BookWordSummary {
  totalWords: number;
  chapters: ChapterWordSummary[];
}

const cjkPattern = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/g;
const latinWordPattern = /[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*/g;

export function countWords(text: string): number {
  const cjkCount = text.match(cjkPattern)?.length ?? 0;
  const withoutCjk = text.replace(cjkPattern, " ");
  const latinCount = withoutCjk.match(latinWordPattern)?.length ?? 0;
  return cjkCount + latinCount;
}

function notesText(notes?: ManuscriptNote[]): string {
  return (Array.isArray(notes) ? notes : [])
    .map((note) => (typeof note?.text === "string" ? note.text : ""))
    .filter(Boolean)
    .join("\n");
}

function textValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function blockText(block: ContentBlock): string {
  switch (block.type) {
    case "paragraph":
    case "heading":
      return [textValue(block.text), notesText(block.notes)].filter(Boolean).join("\n");
    case "blockquote":
      return textValue(block.text);
    case "ordered-list":
    case "unordered-list":
      return (Array.isArray(block.items) ? block.items : [])
        .map((item) => (typeof item === "string" ? item : ""))
        .join(" ");
    case "table":
      return (Array.isArray(block.rows) ? block.rows : [])
        .flatMap((row) => (Array.isArray(row) ? row : []))
        .map((cell) => (typeof cell === "string" ? cell : ""))
        .join(" ");
    case "image":
      return [textValue(block.alt), textValue(block.caption)].filter(Boolean).join(" ");
    case "page-break":
    case "divider":
    case "scene-break":
    case "ornamental-break":
      return "";
    case "verse":
      return textValue(block.text);
    case "written-note":
      return [textValue(block.title), textValue(block.text)].filter(Boolean).join(" ");
    case "text-message":
      return (Array.isArray(block.entries) ? block.entries : [])
        .map((entry) => (typeof entry?.text === "string" ? entry.text : ""))
        .join("\n");
    default:
      return "";
  }
}

export function countChapterWords(chapter: Chapter): number {
  const blocks = Array.isArray(chapter.content) ? chapter.content : [];
  return blocks.reduce((sum, block) => (block && typeof block === "object" ? sum + countWords(blockText(block)) : sum), 0);
}

export function summarizeBookWords(book: Book): BookWordSummary {
  const bookChapters = Array.isArray(book.chapters) ? book.chapters : [];
  const chapters = bookChapters.filter((chapter): chapter is Chapter => Boolean(
    chapter && typeof chapter === "object" && typeof (chapter as Partial<Chapter>).id === "string"
  )).map((chapter) => ({
    chapterId: chapter.id,
    title: typeof chapter.title === "string" ? chapter.title : "Untitled",
    words: countChapterWords(chapter)
  }));

  return {
    totalWords: chapters.reduce((sum, chapter) => sum + chapter.words, 0),
    chapters
  };
}
