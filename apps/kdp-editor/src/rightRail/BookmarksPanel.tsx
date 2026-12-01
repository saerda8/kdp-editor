import { useBook } from "../state/BookProvider";
import { useEditorBridge } from "../editor/EditorBridge";
import type { Bookmark } from "../domain/types";

function isBookmark(value: unknown): value is Bookmark {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as Partial<Bookmark>).id === "string" &&
      typeof (value as Partial<Bookmark>).chapterId === "string" &&
      typeof (value as Partial<Bookmark>).blockId === "string" &&
      typeof (value as Partial<Bookmark>).name === "string"
  );
}

export function BookmarksPanel() {
  const { book, setSelectedChapterId } = useBook();
  const { setActiveBookmarkBlockId } = useEditorBridge();
  const bookmarks: Bookmark[] = Array.isArray(book.bookmarks) ? book.bookmarks.filter(isBookmark) : [];

  const handleBookmarkClick = (bookmark: Bookmark) => {
    setSelectedChapterId(bookmark.chapterId);
    setActiveBookmarkBlockId(bookmark.blockId);
  };

  return (
    <div className="rail-panel">
      <h2>Bookmarks</h2>
      {bookmarks.length === 0 ? <p>No bookmarks yet.</p> : null}
      {bookmarks.map((bookmark) => (
        <button key={bookmark.id} type="button" onClick={() => handleBookmarkClick(bookmark)}>
          {bookmark.name}
        </button>
      ))}
    </div>
  );
}
