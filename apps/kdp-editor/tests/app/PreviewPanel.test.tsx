import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "../../src/App";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { PreviewPanel } from "../../src/rightRail/PreviewPanel";
import { BookProvider } from "../../src/state/BookProvider";
import { openEditorFromShelf } from "../helpers/openEditor";

describe("PreviewPanel", () => {
  it("renders EPUB and PDF previews in iframes with srcDoc", () => {
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Preview"));

    const epubFrame = screen.getByTitle("EPUB preview");
    const pdfFrame = screen.getByTitle("PDF preview");

    expect(epubFrame).toBeInstanceOf(HTMLIFrameElement);
    expect(pdfFrame).toBeInstanceOf(HTMLIFrameElement);
    expect(epubFrame).toHaveAttribute("srcDoc", expect.stringContaining("epub-preview"));
    expect(pdfFrame).toHaveAttribute("srcDoc", expect.stringContaining("pdf-book"));
    expect(screen.queryByDisplayValue(expect.stringContaining("pdf-book"))).not.toBeInTheDocument();
  });

  it("switches preview device width without changing the document", () => {
    render(<App />);
    openEditorFromShelf();
    fireEvent.click(screen.getByTitle("Preview"));
    fireEvent.click(screen.getByRole("button", { name: "Phone" }));
    expect(screen.getByRole("button", { name: "Phone" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTitle("EPUB preview").parentElement).toHaveStyle({ maxWidth: "390px" });
  });

  it("limits both previews to the selected chapter without changing the book", () => {
    const book = createBlankBook();
    book.frontMatter[0].content = [{ id: "front-body", type: "paragraph", text: "Front matter" }];
    book.chapters = [
      { id: "chapter-1", title: "Chapter One", content: [{ id: "chapter-one-body", type: "paragraph", text: "Current chapter" }] },
      { id: "chapter-2", title: "Chapter Two", content: [{ id: "chapter-two-body", type: "paragraph", text: "Other chapter" }] }
    ];
    const originalChapters = book.chapters;

    render(
      <BookProvider initialBook={book}>
        <PreviewPanel />
      </BookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Current chapter" }));

    expect(screen.getByRole("button", { name: "Current chapter" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTitle("EPUB preview")).toHaveAttribute("srcDoc", expect.stringContaining("Current chapter"));
    expect(screen.getByTitle("EPUB preview")).toHaveAttribute("srcDoc", expect.not.stringContaining("Other chapter"));
    expect(screen.getByTitle("EPUB preview")).toHaveAttribute("srcDoc", expect.stringContaining("Front matter"));
    expect(screen.getByTitle("PDF preview")).toHaveAttribute("srcDoc", expect.stringContaining("Current chapter"));
    expect(book.chapters).toBe(originalChapters);
  });
});
