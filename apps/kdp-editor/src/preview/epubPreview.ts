import type { Book, Chapter } from "../domain/types";
import { chapterBlocksToHtml, escapeHtml, frontMatterSectionsToHtml } from "../render/contentHtml";

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

export function renderEpubPreviewHtml(book: Book): string {
  const chapters = (Array.isArray(book.chapters) ? book.chapters.filter((chapter): chapter is Chapter => hasStringId(chapter)) : [])
    .map(
      (chapter) => `
    <section class="epub-chapter" id="${escapeHtml(stringValue(chapter.id))}">
      <h1>${escapeHtml(stringValue(chapter.title))}</h1>
      ${chapterBlocksToHtml(book, chapter.content)}
    </section>
  `
    )
    .join("");

  return `
    <article class="epub-preview">
      <header>
        <h1>${escapeHtml(stringValue(book.title))}</h1>
        <p>${escapeHtml(stringValue(book.author))}</p>
      </header>
      ${frontMatterSectionsToHtml(book, "epub-frontmatter")}
      ${chapters}
    </article>
  `;
}
