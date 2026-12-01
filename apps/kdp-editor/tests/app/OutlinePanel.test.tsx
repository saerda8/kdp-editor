import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { OutlinePanel } from "../../src/outline/OutlinePanel";
import { BookProvider } from "../../src/state/BookProvider";
import { openEditorFromShelf } from "../helpers/openEditor";

describe("OutlinePanel", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key)
    });
  });

  it("lets authors reorder and delete chapters from the outline", () => {
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
    fireEvent.click(screen.getByTitle("Add chapter after Chapter 2"));

    const outline = screen.getByLabelText("Manuscript outline");
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual([
      "Chapter 1",
      "Chapter 2",
      "Chapter 3"
    ]);

    fireEvent.click(screen.getByTitle("Move Chapter 3 up"));
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual([
      "Chapter 1",
      "Chapter 3",
      "Chapter 2"
    ]);

    fireEvent.click(screen.getByTitle("Delete Chapter 2"));
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual([
      "Chapter 1",
      "Chapter 3",
      "Chapter 2"
    ]);

    fireEvent.click(screen.getByTitle("Confirm delete Chapter 2"));
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual([
      "Chapter 1",
      "Chapter 3"
    ]);

    fireEvent.click(screen.getByTitle("Undo"));
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual([
      "Chapter 1",
      "Chapter 3",
      "Chapter 2"
    ]);
  });

  it("lets authors duplicate a chapter and merge it into the chapter above", () => {
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Duplicate Chapter 1"));

    const outline = screen.getByLabelText("Manuscript outline");
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual([
      "Chapter 1",
      "Chapter 1 Copy"
    ]);

    fireEvent.click(screen.getByTitle("Merge Chapter 1 down"));
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1"]);
  });

  it("lets authors merge a chapter into the chapter above", () => {
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));

    const outline = screen.getByLabelText("Manuscript outline");
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual([
      "Chapter 1",
      "Chapter 2"
    ]);

    fireEvent.click(screen.getByTitle("Merge Chapter 2 up"));
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1"]);
  });

  it("splits a chapter at a selected block boundary", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "block-one", type: "paragraph", text: "First" },
      { id: "block-two", type: "paragraph", text: "Second" }
    ];
    render(<BookProvider initialBook={book} onBookChange={() => undefined}><OutlinePanel /></BookProvider>);

    fireEvent.click(screen.getByTitle("Split Chapter 1"));
    fireEvent.change(screen.getByLabelText("Split start block"), { target: { value: "block-two" } });
    const splitDialog = screen.getByRole("dialog", { name: "Split chapter" });
    fireEvent.click(within(splitDialog).getByRole("button", { name: "Split" }));

    expect(screen.getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual([
      "Chapter 1",
      "Chapter 1 (Part 2)"
    ]);
  });

  it("closes split chapter with Escape and focuses split point input", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "block-one", type: "paragraph", text: "First" },
      { id: "block-two", type: "paragraph", text: "Second" }
    ];
    render(<BookProvider initialBook={book} onBookChange={() => undefined}><OutlinePanel /></BookProvider>);

    fireEvent.click(screen.getByTitle("Split Chapter 1"));
    const splitDialog = screen.getByRole("dialog", { name: "Split chapter" });
    const splitInput = within(splitDialog).getByLabelText("Split start block");

    expect(splitInput).toBeInTheDocument();
    expect(splitDialog).toHaveClass("book-settings-modal");
    expect(splitInput).toHaveFocus();

    fireEvent.keyDown(splitInput, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Split chapter" })).not.toBeInTheDocument();
  });

  it("saves book title settings only from the settings modal save button", () => {
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Book settings"));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Morandi Draft" } });
    fireEvent.change(screen.getByLabelText("Subtitle"), { target: { value: "A quiet manuscript" } });
    fireEvent.change(screen.getByLabelText("Author"), { target: { value: "A. Writer" } });

    expect(screen.getByText("Untitled Book")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Save"));

    expect(screen.getByText("Morandi Draft")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Book settings" })).not.toBeInTheDocument();
  });

  it("selects a front matter item and shows it as selected", () => {
    render(<App />);
    openEditorFromShelf();

    const frontMatterItems = screen.getAllByTestId("front-matter-outline-title");
    expect(frontMatterItems.length).toBeGreaterThanOrEqual(4);

    // Click the "Copyright" front matter item
    const copyrightButton = frontMatterItems.find((el) => el.textContent === "Copyright");
    expect(copyrightButton).toBeDefined();
    fireEvent.click(copyrightButton!);

    // It should have the "selected" class
    expect(copyrightButton!.className).toContain("selected");

    // The first front matter item (Title Page) should NOT be selected
    const titlePageButton = frontMatterItems.find((el) => el.textContent === "Title Page");
    expect(titlePageButton!.className).not.toContain("selected");
  });

  it("lets authors delete the default content synopsis front matter item", () => {
    render(<App />);
    openEditorFromShelf();

    const outline = screen.getByLabelText("Manuscript outline");
    expect(within(outline).getByText("Content Synopsis")).toBeInTheDocument();
    expect(screen.queryByTitle("Delete Copyright")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Delete Table of Contents")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Delete Content Synopsis"));

    expect(within(outline).queryByText("Content Synopsis")).not.toBeInTheDocument();
    expect(within(outline).getByText("Copyright")).toBeInTheDocument();
    expect(within(outline).getByText("Table of Contents")).toBeInTheDocument();
  });

  it("toggles whether front matter is included in export", () => {
    render(<App />);
    openEditorFromShelf();

    expect(screen.getByRole("button", { name: "Exclude Title Page from export" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Exclude Title Page from export" }));

    expect(screen.getByRole("button", { name: "Include Title Page from export" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Include Title Page from export" }));
    expect(screen.getByRole("button", { name: "Exclude Title Page from export" })).toBeInTheDocument();
  });

  it("does not crash on dirty outline collections", () => {
    const book = createBlankBook();
    book.title = null as never;
    book.frontMatter = null as never;
    book.chapters = null as never;

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <OutlinePanel />
      </BookProvider>
    );

    expect(screen.getByText("Front Matter")).toBeInTheDocument();
    expect(screen.getByText("Chapters")).toBeInTheDocument();
  });

  it("does not render dirty scalar outline entries", () => {
    const book = createBlankBook();
    book.frontMatter = ["dirty"] as never;
    book.chapters = ["dirty"] as never;

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <OutlinePanel />
      </BookProvider>
    );

    expect(screen.queryAllByTestId("front-matter-outline-title")).toHaveLength(0);
    expect(screen.queryAllByTestId("chapter-outline-title")).toHaveLength(0);
  });
});
