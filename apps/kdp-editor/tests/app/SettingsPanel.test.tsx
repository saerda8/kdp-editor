import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { EditorBridgeProvider, useEditorBridge } from "../../src/editor/EditorBridge";
import { EditorToolbar } from "../../src/editor/EditorToolbar";
import { ManuscriptEditor } from "../../src/editor/ManuscriptEditor";
import { SettingsPanel } from "../../src/rightRail/SettingsPanel";
import { BookProvider } from "../../src/state/BookProvider";
import { openEditorFromShelf } from "../helpers/openEditor";

function EditorProbe({ onEditor }: { onEditor: (editor: Editor | null) => void }) {
  const { editor } = useEditorBridge();
  useEffect(() => onEditor(editor), [editor, onEditor]);
  return null;
}

describe("SettingsPanel", () => {
  it("explains that page layout settings are chosen during export", () => {
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Settings"));

    expect(screen.getByText("Page size, design, headers and page numbers are chosen when you export the book.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Trim size")).not.toBeInTheDocument();
  });

  it("updates book metadata used by KDP checks", () => {
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Settings"));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Finished Title" } });
    fireEvent.change(screen.getByLabelText("Author"), { target: { value: "A. Writer" } });
    fireEvent.change(screen.getByLabelText("Book description"), { target: { value: "A concise project description." } });

    fireEvent.click(screen.getByTitle("KDP"));

    expect(screen.queryByText("Missing title")).not.toBeInTheDocument();
    expect(screen.queryByText("Missing author")).not.toBeInTheDocument();
    expect(screen.queryByText("Missing book description")).not.toBeInTheDocument();
  });

  it("stores local publishing metadata", () => {
    const book = createBlankBook();
    let latest = book;
    render(<BookProvider initialBook={book} onBookChange={(next) => { latest = next; }}><SettingsPanel /></BookProvider>);

    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "zh-CN" } });
    fireEvent.change(screen.getByLabelText("Publisher"), { target: { value: "Example Press" } });
    fireEvent.change(screen.getByLabelText("Imprint"), { target: { value: "River House" } });
    fireEvent.change(screen.getByLabelText("Default export name"), { target: { value: "river-house" } });

    expect(latest.language).toBe("zh-CN");
    expect(latest.publisher).toBe("Example Press");
    expect(latest.imprint).toBe("River House");
    expect(latest.exportBaseName).toBe("river-house");
  });

  it.each([
    ["Windows", "Win32", { key: "z", code: "KeyZ", ctrlKey: true }, { key: "y", code: "KeyY", ctrlKey: true }],
    ["macOS", "MacIntel", { key: "z", code: "KeyZ", metaKey: true }, { key: "z", code: "KeyZ", metaKey: true, shiftKey: true }]
  ] as const)("routes Settings field history through Book history on %s", async (_label, platform, undoShortcut, redoShortcut) => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);

    try {
      render(<App />);
      openEditorFromShelf();
      fireEvent.click(screen.getByTitle("Settings"));

      const titleInput = screen.getByLabelText("Main title");
      act(() => titleInput.focus());
      fireEvent.change(titleInput, { target: { value: "Updated title" } });
      await waitFor(() => expect(titleInput).toHaveValue("Updated title"));

      const composingUndo = new KeyboardEvent("keydown", {
        ...undoShortcut,
        bubbles: true,
        cancelable: true
      });
      Object.defineProperty(composingUndo, "isComposing", { value: true });
      act(() => titleInput.dispatchEvent(composingUndo));
      expect(composingUndo.defaultPrevented).toBe(false);
      expect(titleInput).toHaveValue("Updated title");

      fireEvent.keyDown(titleInput, { ...undoShortcut });
      await waitFor(() => {
        expect(titleInput).toHaveValue("Untitled Book");
        expect(titleInput).toHaveFocus();
      });
      fireEvent.keyDown(titleInput, { ...redoShortcut });
      await waitFor(() => expect(titleInput).toHaveValue("Updated title"));

      const directionSelect = screen.getByLabelText("Reading direction");
      act(() => directionSelect.focus());
      fireEvent.change(directionSelect, { target: { value: "rtl" } });
      await waitFor(() => expect(directionSelect).toHaveValue("rtl"));
      fireEvent.keyDown(directionSelect, { ...undoShortcut });
      await waitFor(() => expect(directionSelect).toHaveValue("ltr"));
      fireEvent.keyDown(directionSelect, { ...redoShortcut });
      await waitFor(() => expect(directionSelect).toHaveValue("rtl"));
    } finally {
      platformSpy.mockRestore();
    }
  });

  it("keeps pending manuscript history while Settings controls undo Book changes", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Body", html: "Body" }];
    let activeEditor: Editor | null = null;

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <EditorProbe
            onEditor={(editor) => {
              activeEditor = editor;
            }}
          />
          <EditorToolbar />
          <ManuscriptEditor />
          <SettingsPanel />
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editor = await screen.findByLabelText("Chapter editor");
    expect(activeEditor).not.toBeNull();
    const titleInput = screen.getByLabelText("Main title");
    fireEvent.change(titleInput, { target: { value: "Updated title" } });
    expect(titleInput).toHaveValue("Updated title");
    act(() => {
      activeEditor!.commands.setTextSelection(activeEditor!.state.doc.content.size - 1);
      activeEditor!.commands.insertContent(" tail");
    });
    await waitFor(() => expect(editor).toHaveTextContent("Body tail"));

    act(() => titleInput.focus());
    fireEvent.keyDown(titleInput, { key: "z", code: "KeyZ", ctrlKey: true });
    await waitFor(() => {
      expect(titleInput).toHaveValue("Untitled Book");
      expect(editor).toHaveTextContent("Body tail");
    });

    const directionSelect = screen.getByLabelText("Reading direction");
    fireEvent.change(directionSelect, { target: { value: "rtl" } });
    act(() => directionSelect.focus());
    fireEvent.keyDown(directionSelect, { key: "z", code: "KeyZ", ctrlKey: true });
    await waitFor(() => {
      expect(directionSelect).toHaveValue("ltr");
      expect(editor).toHaveTextContent("Body tail");
    });
    fireEvent.keyDown(directionSelect, { key: "z", code: "KeyZ", ctrlKey: true });
    await waitFor(() => {
      expect(directionSelect).toHaveValue("ltr");
      expect(editor).toHaveTextContent("Body tail");
    });
  });

  it("does not crash on dirty settings and metadata fields", () => {
    const book = createBlankBook();
    book.title = null as never;
    book.settings = null as never;

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <SettingsPanel />
      </BookProvider>
    );

    expect(screen.getByLabelText("Main title")).toHaveValue("");
    expect(screen.getByLabelText("Reading direction")).toHaveValue("ltr");
    expect(screen.getByText("Page size, design, headers and page numbers are chosen when you export the book.")).toBeInTheDocument();
  });
});
