import { countChapterWords, summarizeBookWords } from "../domain/wordCount";
import { useBook } from "../state/BookProvider";
import type { ContentBlock } from "../domain/types";

function countFrontMatterWords(content: ContentBlock[]): number {
  return countChapterWords({ id: "front-matter", title: "", content });
}

export function StatusBar() {
  const { book, persistenceError, selectedContent } = useBook();
  const summary = summarizeBookWords(book);
  const frontMatter = Array.isArray(book.frontMatter) ? book.frontMatter : [];
  const isFrontMatter = selectedContent?.type === "frontMatter";
  const selected = isFrontMatter
    ? undefined
    : summary.chapters.find((chapter) => chapter.chapterId === selectedContent?.id);

  const frontMatterWords =
    isFrontMatter && selectedContent
      ? countFrontMatterWords(
          frontMatter.find(
            (item) => item && typeof item === "object" && item.id === selectedContent.id
          )?.content ?? []
        )
      : 0;

  return (
    <div className="status-bar-content">
      <span className={persistenceError ? "status-save-error" : undefined} role={persistenceError ? "alert" : undefined}>
        {persistenceError ?? "Saved locally"}
      </span>
      <span>{isFrontMatter ? "Front matter words" : "Chapter words"}: {isFrontMatter ? frontMatterWords : (selected?.words ?? 0)}</span>
      <span>Book words: {summary.totalWords}</span>
    </div>
  );
}
