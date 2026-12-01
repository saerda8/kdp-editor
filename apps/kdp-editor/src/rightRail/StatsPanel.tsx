import { summarizeBookWords } from "../domain/wordCount";
import { useBook } from "../state/BookProvider";

export function StatsPanel() {
  const { book } = useBook();
  const summary = summarizeBookWords(book);

  return (
    <div className="rail-panel">
      <h2>Statistics</h2>
      <p>Total book words: {summary.totalWords}</p>
      <ul>
        {summary.chapters.map((chapter) => (
          <li key={chapter.chapterId}>
            {chapter.title}: {chapter.words}
          </li>
        ))}
      </ul>
    </div>
  );
}
