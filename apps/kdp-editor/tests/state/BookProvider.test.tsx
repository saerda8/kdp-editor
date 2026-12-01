import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { BookProvider, useBook } from "../../src/state/BookProvider";

function BookHistoryHarness() {
  const { book, dispatch, undoBook, redoBook } = useBook();
  const chapterId = book.chapters[0]?.id ?? "";

  return (
    <>
      <button type="button" onClick={() => dispatch({ type: "rename-book", title: "Updated title", subtitle: "", author: "" })}>
        Rename book
      </button>
      <button
        type="button"
        onClick={() =>
          dispatch({
            type: "select-content",
            chapterId,
            content: [{ id: "body-1", type: "paragraph", text: "Edited body", html: "Edited body" }]
          })
        }
      >
        Edit body
      </button>
      <button
        type="button"
        onClick={() =>
          dispatch({
            type: "select-content",
            chapterId,
            content: [{ id: "body-1", type: "paragraph", text: "Later body", html: "Later body" }]
          })
        }
      >
        Edit body later
      </button>
      <button
        type="button"
        onClick={() =>
          dispatch({
            type: "select-content",
            chapterId,
            content: [{ id: "replacement-body", type: "paragraph", text: "Replacement body", html: "Replacement body" }]
          })
        }
      >
        Replace body block
      </button>
      <button type="button" onClick={() => dispatch({ type: "save-version", name: "Checkpoint" })}>
        Save version
      </button>
      <button type="button" onClick={() => dispatch({ type: "add-chapter", afterChapterId: chapterId })}>
        Add chapter
      </button>
      <button
        type="button"
        onClick={() => {
          const chapter = book.chapters.at(-1);
          if (chapter) dispatch({ type: "delete-chapter", chapterId: chapter.id });
        }}
      >
        Delete last chapter
      </button>
      <button
        type="button"
        onClick={() => {
          const chapter = book.chapters.at(-1);
          const block = chapter?.content[0];
          if (!chapter || !block) return;
          dispatch({
            type: "add-bookmark",
            bookmark: {
              id: "bookmark-last",
              chapterId: chapter.id,
              blockId: block.id,
              name: "Last chapter bookmark",
              resolved: false
            }
          });
        }}
      >
        Bookmark last chapter
      </button>
      <button type="button" onClick={undoBook}>
        Undo book
      </button>
      <button type="button" onClick={redoBook}>
        Redo book
      </button>
      <output data-testid="book-state">{JSON.stringify(book)}</output>
    </>
  );
}

function renderedBook() {
  return JSON.parse(screen.getByTestId("book-state").textContent ?? "{}") as ReturnType<typeof createBlankBook>;
}

function renderedBodyText() {
  const block = renderedBook().chapters[0]?.content[0];
  return block && "text" in block ? block.text : "";
}

describe("BookProvider history", () => {
  it("rebases later manuscript edits across Book undo and redo snapshots", () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Original body", html: "Original body" }];
    render(
      <BookProvider initialBook={book}>
        <BookHistoryHarness />
      </BookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename book" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit body" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo book" }));
    expect(renderedBook().title).toBe("Untitled Book");
    expect(renderedBodyText()).toBe("Edited body");

    fireEvent.click(screen.getByRole("button", { name: "Edit body later" }));
    fireEvent.click(screen.getByRole("button", { name: "Redo book" }));
    expect(renderedBook().title).toBe("Updated title");
    expect(renderedBodyText()).toBe("Later body");
  });

  it("preserves generated version identity while rebasing redo history", () => {
    render(
      <BookProvider initialBook={createBlankBook()}>
        <BookHistoryHarness />
      </BookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename book" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo book" }));
    fireEvent.click(screen.getByRole("button", { name: "Save version" }));
    const versionId = renderedBook().versions[0]?.id;
    expect(versionId).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Redo book" }));
    expect(renderedBook().title).toBe("Updated title");
    expect(renderedBook().versions).toHaveLength(1);
    expect(renderedBook().versions[0]?.id).toBe(versionId);
  });

  it("does not rebase a bookmark into the snapshot before its chapter was added", () => {
    render(
      <BookProvider initialBook={createBlankBook()}>
        <BookHistoryHarness />
      </BookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Add chapter" }));
    fireEvent.click(screen.getByRole("button", { name: "Bookmark last chapter" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo book" }));

    expect(renderedBook().chapters).toHaveLength(1);
    expect(renderedBook().bookmarks).toHaveLength(0);
  });

  it("does not rebase a bookmark into a redo snapshot that deletes its chapter", () => {
    const book = createBlankBook();
    book.chapters.push({
      id: "chapter-2",
      title: "Chapter 2",
      content: [{ id: "body-2", type: "paragraph", text: "Second body", html: "Second body" }]
    });
    render(
      <BookProvider initialBook={book}>
        <BookHistoryHarness />
      </BookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete last chapter" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo book" }));
    fireEvent.click(screen.getByRole("button", { name: "Bookmark last chapter" }));
    fireEvent.click(screen.getByRole("button", { name: "Redo book" }));

    expect(renderedBook().chapters).toHaveLength(1);
    expect(renderedBook().bookmarks).toHaveLength(0);
  });

  it("drops bookmarks whose blocks disappear during rebased content replacement", () => {
    const book = createBlankBook();
    const chapter = book.chapters[0];
    book.bookmarks = [
      {
        id: "bookmark-body",
        chapterId: chapter.id,
        blockId: chapter.content[0].id,
        name: "Body bookmark",
        resolved: false
      }
    ];
    render(
      <BookProvider initialBook={book}>
        <BookHistoryHarness />
      </BookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename book" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace body block" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo book" }));

    expect(renderedBodyText()).toBe("Replacement body");
    expect(renderedBook().bookmarks).toHaveLength(0);
  });

  it("drops bookmarks when their chapter is deleted directly", () => {
    const book = createBlankBook();
    book.chapters.push({
      id: "chapter-2",
      title: "Chapter 2",
      content: [{ id: "body-2", type: "paragraph", text: "Second body", html: "Second body" }]
    });
    book.bookmarks = [
      {
        id: "bookmark-body-2",
        chapterId: "chapter-2",
        blockId: "body-2",
        name: "Second body bookmark",
        resolved: false
      }
    ];
    book.importBatches = [
      {
        id: "batch-2",
        sourceName: "chapter-2.md",
        sourceType: "markdown",
        createdAt: "2026-08-31T00:00:00.000Z",
        chapterIds: ["chapter-2"],
        assetIds: [],
        diagnostics: {
          summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 2 },
          issues: [
            {
              id: "issue-2",
              severity: "warning",
              type: "page-artifact",
              title: "Possible artifact",
              message: "Review imported text.",
              chapterId: "chapter-2",
              blockId: "body-2"
            }
          ]
        }
      }
    ];
    render(
      <BookProvider initialBook={book}>
        <BookHistoryHarness />
      </BookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete last chapter" }));

    expect(renderedBook().chapters).toHaveLength(1);
    expect(renderedBook().bookmarks).toHaveLength(0);
    expect(renderedBook().importBatches[0]?.chapterIds).toEqual([]);
    expect(renderedBook().importBatches[0]?.diagnostics?.issues).toEqual([]);
  });
});
