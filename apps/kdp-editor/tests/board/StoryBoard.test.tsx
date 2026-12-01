import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StoryBoard } from "../../src/board/StoryBoard";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { EditorBridgeProvider } from "../../src/editor/EditorBridge";
import { EditorToolbar } from "../../src/editor/EditorToolbar";
import { BookProvider } from "../../src/state/BookProvider";

function renderBoard() {
  const book = createBlankBook();
  book.chapters = [
    {
      id: "chapter-one",
      title: "Chapter One",
      content: [{ id: "p1", type: "paragraph", text: "Alpha beta gamma." }],
      planning: {
        synopsis: "Opening case.",
        status: "drafting",
        pov: "Mara",
        location: "Station",
        storyDate: "Night 1",
        notes: "Need sharper hook."
      }
    },
    {
      id: "chapter-two",
      title: "Chapter Two",
      content: [{ id: "p2", type: "paragraph", text: "Delta epsilon." }]
    }
  ];

  render(
    <BookProvider initialBook={book} onBookChange={() => {}}>
      <StoryBoard />
    </BookProvider>
  );
}

describe("StoryBoard", () => {
  it("renders chapter cards and edits planning metadata", () => {
    renderBoard();

    expect(screen.getByRole("heading", { name: "Story Board" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Chapter One" })).toBeInTheDocument();
    expect(screen.getByText("3 words")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Opening case.")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Mara")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Station")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Night 1")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Synopsis for Chapter Two"), {
      target: { value: "A second clue appears." }
    });

    expect(screen.getByDisplayValue("A second clue appears.")).toBeInTheDocument();
  });

  it("filters chapters by search text and draft status while keeping visible cards editable", () => {
    renderBoard();

    fireEvent.change(screen.getByLabelText("Search board"), { target: { value: "Mara" } });
    expect(screen.getByRole("button", { name: "Open Chapter One" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Chapter Two" })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search board"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Status filter"), { target: { value: "todo" } });
    expect(screen.queryByRole("button", { name: "Open Chapter One" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Chapter Two" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Synopsis for Chapter Two"), {
      target: { value: "Filtered edit still saves." }
    });
    expect(screen.getByDisplayValue("Filtered edit still saves.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Status" }));
    expect(screen.getByRole("region", { name: "To do chapters" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Chapter Two" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search board"), { target: { value: "no such chapter" } });
    expect(screen.getByText("No matching chapters.")).toBeInTheDocument();
  });

  it.each([
    ["Windows", "Win32", { key: "z", code: "KeyZ", ctrlKey: true }, { key: "y", code: "KeyY", ctrlKey: true }],
    ["macOS", "MacIntel", { key: "z", code: "KeyZ", metaKey: true }, { key: "z", code: "KeyZ", metaKey: true, shiftKey: true }]
  ] as const)("routes planning field history through Book history on %s", async (_label, platform, undoShortcut, redoShortcut) => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);

    try {
      renderBoard();
      const synopsis = screen.getByLabelText("Synopsis for Chapter One");
      act(() => synopsis.focus());
      fireEvent.change(synopsis, { target: { value: "Updated synopsis" } });
      await waitFor(() => expect(synopsis).toHaveValue("Updated synopsis"));

      const composingUndo = new KeyboardEvent("keydown", {
        ...undoShortcut,
        bubbles: true,
        cancelable: true
      });
      Object.defineProperty(composingUndo, "isComposing", { value: true });
      act(() => synopsis.dispatchEvent(composingUndo));
      expect(composingUndo.defaultPrevented).toBe(false);
      expect(synopsis).toHaveValue("Updated synopsis");

      fireEvent.keyDown(synopsis, { ...undoShortcut });
      await waitFor(() => {
        expect(synopsis).toHaveValue("Opening case.");
        expect(synopsis).toHaveFocus();
      });
      fireEvent.keyDown(synopsis, { ...redoShortcut });
      await waitFor(() => expect(synopsis).toHaveValue("Updated synopsis"));

      const status = screen.getByLabelText("Status for Chapter One");
      fireEvent.change(status, { target: { value: "revision" } });
      act(() => status.focus());
      fireEvent.keyDown(status, { ...undoShortcut });
      await waitFor(() => expect(status).toHaveValue("drafting"));
      fireEvent.keyDown(status, { ...redoShortcut });
      await waitFor(() => expect(status).toHaveValue("revision"));
    } finally {
      platformSpy.mockRestore();
    }
  });

  it("keeps local status filter history from reaching global Book undo", async () => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");

    try {
      const book = createBlankBook();
      book.chapters[0].title = "Chapter One";
      book.chapters[0].planning = { synopsis: "Opening case.", status: "drafting" };
      render(
        <BookProvider initialBook={book} onBookChange={() => {}}>
          <EditorBridgeProvider>
            <EditorToolbar />
            <StoryBoard />
          </EditorBridgeProvider>
        </BookProvider>
      );

      const synopsis = screen.getByLabelText("Synopsis for Chapter One");
      fireEvent.change(synopsis, { target: { value: "Updated synopsis" } });
      await waitFor(() => expect(synopsis).toHaveValue("Updated synopsis"));

      const statusFilter = screen.getByLabelText("Status filter");
      fireEvent.change(statusFilter, { target: { value: "drafting" } });
      act(() => statusFilter.focus());
      const undo = new KeyboardEvent("keydown", {
        key: "z",
        code: "KeyZ",
        ctrlKey: true,
        bubbles: true,
        cancelable: true
      });
      act(() => statusFilter.dispatchEvent(undo));

      expect(undo.defaultPrevented).toBe(true);
      expect(statusFilter).toHaveValue("drafting");
      expect(synopsis).toHaveValue("Updated synopsis");
    } finally {
      platformSpy.mockRestore();
    }
  });

  it("does not render dirty scalar chapters", () => {
    const book = createBlankBook();
    book.chapters = ["dirty"] as never;

    render(
      <BookProvider initialBook={book} onBookChange={() => {}}>
        <StoryBoard />
      </BookProvider>
    );

    expect(screen.getByRole("heading", { name: "Story Board" })).toBeInTheDocument();
    expect(screen.getByText("0 chapters · 0 words")).toBeInTheDocument();
  });
});
