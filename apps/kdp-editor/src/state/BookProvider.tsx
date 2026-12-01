import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode
} from "react";
import { createBlankBook } from "../domain/createBlankBook";
import type { Book, Chapter, FrontMatterItem } from "../domain/types";
import { bookReducer, type BookAction } from "./bookReducer";
import { loadBook, saveBook } from "./persistence";

export type SelectedContent = { type: "chapter" | "frontMatter"; id: string };

interface BookContextValue {
  book: Book;
  dispatch: Dispatch<BookAction>;
  persistenceError: string | null;
  canUndoBook: boolean;
  canRedoBook: boolean;
  undoBook: () => boolean;
  redoBook: () => boolean;
  selectedContent: SelectedContent | null;
  setSelectedContent: (content: SelectedContent | null) => void;
  selectedChapterId: string;
  setSelectedChapterId: (chapterId: string) => void;
  mode: "chapter" | "read-through" | "board";
  setMode: (mode: "chapter" | "read-through" | "board") => void;
}

const BookContext = createContext<BookContextValue | null>(null);

const undoableActionTypes = new Set<BookAction["type"]>([
  "rename-book",
  "delete-front-matter",
  "add-chapter",
  "delete-chapter",
  "duplicate-chapter",
  "merge-chapter-down",
  "split-chapter",
  "split-chapter-at-block",
  "reorder-chapter",
  "update-chapter-planning",
  "upsert-image-asset",
  "append-import",
  "delete-import-batch",
  "restore-version",
  "restore-version-chapter",
  "replace-book",
  "update-settings"
]);

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function bookChapters(book: Book): Chapter[] {
  return Array.isArray(book.chapters) ? book.chapters.filter((chapter): chapter is Chapter => hasStringId(chapter)) : [];
}

function bookFrontMatter(book: Book): FrontMatterItem[] {
  return Array.isArray(book.frontMatter) ? book.frontMatter.filter((item): item is FrontMatterItem => hasStringId(item)) : [];
}

function rebaseHistorySnapshot(snapshot: Book, next: Book, action: BookAction): Book {
  if (action.type === "save-version") {
    return { ...snapshot, versions: next.versions, updatedAt: next.updatedAt };
  }
  if (action.type === "add-bookmark") {
    const chapter = bookChapters(snapshot).find((item) => item.id === action.bookmark.chapterId);
    const targetExists = chapter?.content.some((block) => block.id === action.bookmark.blockId) ?? false;
    if (!targetExists) return snapshot;
  }
  return bookReducer(snapshot, action);
}

export function BookProvider({
  children,
  initialBook,
  onBookChange
}: {
  children: ReactNode;
  initialBook?: Book;
  onBookChange?: (book: Book) => void;
}) {
  const fallbackBook = useMemo(() => loadBook() ?? createBlankBook(), []);
  const startingBook = initialBook ?? fallbackBook;
  const [book, setBook] = useState(startingBook);
  const [undoStack, setUndoStack] = useState<Book[]>([]);
  const [redoStack, setRedoStack] = useState<Book[]>([]);
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const bookRef = useRef(book);
  const hasPersistedInitialBookRef = useRef(false);
  const [selectedContent, setSelectedContent] = useState<SelectedContent | null>({
    type: "chapter",
    id: bookChapters(book)[0]?.id ?? ""
  });
  const [mode, setMode] = useState<"chapter" | "read-through" | "board">("chapter");

  const selectedChapterId =
    selectedContent?.type === "chapter" ? selectedContent.id : "";

  const setSelectedChapterId = (chapterId: string) => {
    setSelectedContent({ type: "chapter", id: chapterId });
  };

  const dispatch = useCallback<Dispatch<BookAction>>((action) => {
    const previous = bookRef.current;
    const next = bookReducer(previous, action);
    if (next === previous) return;

    if (undoableActionTypes.has(action.type)) {
      setUndoStack((stack) => [previous, ...stack].slice(0, 50));
      setRedoStack([]);
    } else {
      setUndoStack((stack) => stack.map((snapshot) => rebaseHistorySnapshot(snapshot, next, action)));
      setRedoStack((stack) => stack.map((snapshot) => rebaseHistorySnapshot(snapshot, next, action)));
    }

    bookRef.current = next;
    setBook(next);
  }, []);

  const undoBook = useCallback(() => {
    const previous = undoStack[0];
    if (!previous) return false;

    const current = bookRef.current;
    bookRef.current = previous;
    setBook(previous);
    setRedoStack((stack) => [current, ...stack].slice(0, 50));
    setUndoStack(undoStack.slice(1));
    return true;
  }, [undoStack]);

  const redoBook = useCallback(() => {
    const next = redoStack[0];
    if (!next) return false;

    const current = bookRef.current;
    bookRef.current = next;
    setBook(next);
    setUndoStack((stack) => [current, ...stack].slice(0, 50));
    setRedoStack(redoStack.slice(1));
    return true;
  }, [redoStack]);

  useEffect(() => {
    bookRef.current = book;
    const chapters = bookChapters(book);
    const frontMatter = bookFrontMatter(book);
    if (selectedContent?.type === "chapter" && !chapters.some((chapter) => chapter.id === selectedContent.id)) {
      setSelectedContent(chapters[0] ? { type: "chapter", id: chapters[0].id } : null);
    }
    if (selectedContent?.type === "frontMatter" && !frontMatter.some((item) => item.id === selectedContent.id)) {
      setSelectedContent(chapters[0] ? { type: "chapter", id: chapters[0].id } : null);
    }
  }, [book.chapters, book.frontMatter, selectedContent]);

  useEffect(() => {
    if (onBookChange && !hasPersistedInitialBookRef.current) {
      hasPersistedInitialBookRef.current = true;
      return;
    }

    try {
      if (onBookChange) onBookChange(book);
      else saveBook(book);
      setPersistenceError(null);
    } catch {
      setPersistenceError("Local save failed. Undo the last large change or free browser storage.");
    }
  }, [book, onBookChange]);

  return (
    <BookContext.Provider
      value={{
        book,
        dispatch,
        persistenceError,
        canUndoBook: undoStack.length > 0,
        canRedoBook: redoStack.length > 0,
        undoBook,
        redoBook,
        selectedContent,
        setSelectedContent,
        selectedChapterId,
        setSelectedChapterId,
        mode,
        setMode
      }}
    >
      {children}
    </BookContext.Provider>
  );
}

export function useBook() {
  const value = useContext(BookContext);
  if (!value) throw new Error("useBook must be used inside BookProvider");
  return value;
}
