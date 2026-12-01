import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Book } from "../../src/domain/types";

// Mock the persistence layer to inject a custom test book
const { mockLoadBook, mockSaveBook } = vi.hoisted(() => ({
  mockLoadBook: vi.fn<() => Book | null>(() => null),
  mockSaveBook: vi.fn(),
}));

vi.mock("../../src/state/persistence", () => ({
  loadBook: () => mockLoadBook(),
  saveBook: (book: Book) => mockSaveBook(book),
}));

// Must import App after the mock is set up
import App from "../../src/App";
import { openEditorFromShelf } from "../helpers/openEditor";

function createTestBook(overrides: Partial<Book> = {}): Book {
  return {
    id: "test-book",
    title: "Test Book",
    subtitle: "",
    author: "Test Author",
    description: "",
    frontMatter: [],
    chapters: [
      {
        id: "chapter-1",
        title: "Chapter One",
        content: [
          { id: "block-aaa", type: "paragraph", text: "First paragraph" },
          { id: "block-bbb", type: "paragraph", text: "Second paragraph - bookmarked" },
          { id: "block-ccc", type: "paragraph", text: "Third paragraph" },
        ],
      },
      {
        id: "chapter-2",
        title: "Chapter Two",
        content: [
          { id: "block-ddd", type: "paragraph", text: "Another chapter paragraph" },
        ],
      },
    ],
    assets: [],
    bookmarks: [
      {
        id: "bm-1",
        chapterId: "chapter-1",
        blockId: "block-bbb",
        name: "Important note",
        resolved: false,
      },
      {
        id: "bm-2",
        chapterId: "chapter-2",
        blockId: "block-ddd",
        name: "Review later",
        resolved: false,
      },
    ],
    versions: [],
    importBatches: [],
    settings: {
      pdf: {
        trimSize: "6x9",
        marginInches: 1,
        readingDirection: "ltr",
        showPageNumbers: true,
        showHeaders: false,
      },
    },
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("BookmarksPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    // Default: no saved book, so createBlankBook() will be used
    mockLoadBook.mockReturnValue(null);
  });

  afterEach(() => {
    cleanup();
  });

  it("selects the chapter and marks the bookmarked block when a bookmark is clicked", async () => {
    mockLoadBook.mockReturnValue(createTestBook());
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");

    // Open bookmarks panel
    fireEvent.click(screen.getByTitle("Bookmarks"));

    // Click the "Important note" bookmark
    const importantBookmark = screen.getByText("Important note");
    fireEvent.click(importantBookmark);

    // The chapter title should be "Chapter One"
    expect(screen.getByLabelText("Chapter title")).toHaveValue("Chapter One");

    // The bookmarked block should be marked with data-active-bookmark
    await waitFor(() => {
      const editor = screen.getByLabelText("Chapter editor");
      const targetBlock = editor.querySelector('[data-block-id="block-bbb"]');
      expect(targetBlock).not.toBeNull();
      expect(targetBlock!).toHaveAttribute("data-active-bookmark", "true");
    });

    // The editor should also contain the bookmarked block's text
    expect(screen.getByText("Second paragraph - bookmarked")).toBeInTheDocument();
  });

  it("switches to a different chapter when bookmark references another chapter", async () => {
    mockLoadBook.mockReturnValue(
      createTestBook({
        chapters: [
          {
            id: "chapter-a",
            title: "First Chapter",
            content: [
              { id: "block-1", type: "paragraph", text: "First chapter content" },
            ],
          },
          {
            id: "chapter-b",
            title: "Second Chapter",
            content: [
              { id: "block-2", type: "heading", level: 2, text: "Target heading", html: "Target heading" },
            ],
          },
        ],
        bookmarks: [
          {
            id: "bm-cross",
            chapterId: "chapter-b",
            blockId: "block-2",
            name: "Cross-chapter bookmark",
            resolved: false,
          },
        ],
      })
    );
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");

    // Initially shows chapter A
    expect(screen.getByLabelText("Chapter title")).toHaveValue("First Chapter");

    // Open bookmarks panel and click the cross-chapter bookmark
    fireEvent.click(screen.getByTitle("Bookmarks"));
    fireEvent.click(screen.getByText("Cross-chapter bookmark"));

    // Should switch to chapter B
    await waitFor(() => {
      expect(screen.getByLabelText("Chapter title")).toHaveValue("Second Chapter");
    });

    // The target block should be marked
    await waitFor(() => {
      const editor = screen.getByLabelText("Chapter editor");
      const targetBlock = editor.querySelector('[data-block-id="block-2"]');
      expect(targetBlock).not.toBeNull();
      expect(targetBlock!).toHaveAttribute("data-active-bookmark", "true");
    });
  });

  it("does not crash on dirty bookmark collections", async () => {
    mockLoadBook.mockReturnValue(createTestBook({ bookmarks: null as never }));
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");

    fireEvent.click(screen.getByTitle("Bookmarks"));

    expect(screen.getByText("No bookmarks yet.")).toBeInTheDocument();
  });

  it("does not crash on dirty bookmark collection entries", async () => {
    mockLoadBook.mockReturnValue(createTestBook({ bookmarks: [null] as never }));
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");

    fireEvent.click(screen.getByTitle("Bookmarks"));

    expect(screen.getByText("No bookmarks yet.")).toBeInTheDocument();
  });
});
