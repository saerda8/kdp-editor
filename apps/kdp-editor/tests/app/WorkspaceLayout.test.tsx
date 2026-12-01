import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { StatusBar } from "../../src/app/StatusBar";
import { WorkspaceLayout } from "../../src/app/WorkspaceLayout";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { BookProvider, useBook } from "../../src/state/BookProvider";
import { openEditorFromShelf } from "../helpers/openEditor";

function DirtyStatusBarSelector({ book, frontMatterId }: { book: ReturnType<typeof createBlankBook>; frontMatterId: string }) {
  const { setSelectedContent } = useBook();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          book.frontMatter = null as never;
          setSelectedContent({ type: "frontMatter", id: frontMatterId });
        }}
      >
        Select dirty front matter
      </button>
      <StatusBar />
    </>
  );
}

function DirtyFrontMatterEntrySelector({ book, frontMatterId }: { book: ReturnType<typeof createBlankBook>; frontMatterId: string }) {
  const { setSelectedContent } = useBook();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          book.frontMatter = [null, book.frontMatter[0]] as never;
          setSelectedContent({ type: "frontMatter", id: frontMatterId });
        }}
      >
        Select dirty front matter entry
      </button>
      <StatusBar />
    </>
  );
}

function DirtyChapterSelectionProbe({ book }: { book: ReturnType<typeof createBlankBook> }) {
  const { selectedContent, setSelectedContent } = useBook();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          book.chapters = ["dirty"] as never;
          setSelectedContent({ type: "chapter", id: "missing" });
        }}
      >
        Select missing dirty chapter
      </button>
      <output data-testid="selected-content">{selectedContent ? `${selectedContent.type}:${String(selectedContent.id)}` : "none"}</output>
    </>
  );
}

describe("WorkspaceLayout", () => {
  it("renders the main editor workspace regions", () => {
    render(<App />);
    openEditorFromShelf();

    expect(screen.getByLabelText("Document toolbar")).toBeInTheDocument();
    expect(screen.getByLabelText("Manuscript outline")).toBeInTheDocument();
    expect(screen.getByLabelText("Manuscript editor")).toBeInTheDocument();
    expect(screen.getByLabelText("Product tools")).toBeInTheDocument();
    expect(screen.getByText(/Book words:/)).toBeInTheDocument();
  });

  it("does not crash on dirty workspace collections", () => {
    const book = createBlankBook();
    book.frontMatter = null as never;
    book.chapters = null as never;
    book.assets = null as never;

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <WorkspaceLayout />
      </BookProvider>
    );

    expect(screen.getByLabelText("Manuscript outline")).toBeInTheDocument();
    expect(screen.getByLabelText("Manuscript editor")).toBeInTheDocument();
    expect(screen.getByLabelText("Product tools")).toBeInTheDocument();
  });

  it("does not crash the status bar on dirty selected front matter collections", () => {
    const book = createBlankBook();
    const frontMatterId = book.frontMatter[0]?.id ?? "front-matter";

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <DirtyStatusBarSelector book={book} frontMatterId={frontMatterId} />
      </BookProvider>
    );

    fireEvent.click(screen.getByText("Select dirty front matter"));

    expect(screen.getByText("Saved locally")).toBeInTheDocument();
  });

  it("does not crash the status bar on dirty selected front matter entries", () => {
    const book = createBlankBook();
    const frontMatterId = book.frontMatter[0]?.id ?? "front-matter";

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <DirtyFrontMatterEntrySelector book={book} frontMatterId={frontMatterId} />
      </BookProvider>
    );

    fireEvent.click(screen.getByText("Select dirty front matter entry"));

    expect(screen.getByText("Saved locally")).toBeInTheDocument();
  });

  it("does not select dirty scalar chapters", async () => {
    const book = createBlankBook();

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <DirtyChapterSelectionProbe book={book} />
      </BookProvider>
    );

    fireEvent.click(screen.getByText("Select missing dirty chapter"));

    await waitFor(() => expect(screen.getByTestId("selected-content")).toHaveTextContent("none"));
  });

  it("reports local save failures and clears the warning after a successful retry", async () => {
    const store = new Map<string, string>();
    let shouldFail = false;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (shouldFail) throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      }
    });

    try {
      render(<App />);
      openEditorFromShelf();
      fireEvent.click(screen.getByTitle("Settings"));

      shouldFail = true;
      fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Unsaved title" } });
      expect(await screen.findByRole("alert")).toHaveTextContent("Local save failed");
      expect(screen.queryByText("Saved locally")).not.toBeInTheDocument();

      shouldFail = false;
      fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Recovered title" } });
      await waitFor(() => expect(screen.getByText("Saved locally")).toBeInTheDocument());
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
