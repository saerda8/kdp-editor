import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import { AllSelection, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { createBlankBook } from "../../src/domain/createBlankBook";
import type { Book, ContentBlock } from "../../src/domain/types";
import { EditorBridgeProvider, useEditorBridge } from "../../src/editor/EditorBridge";
import { EditorToolbar } from "../../src/editor/EditorToolbar";
import { ManuscriptEditor } from "../../src/editor/ManuscriptEditor";
import { OutlinePanel } from "../../src/outline/OutlinePanel";
import { BookProvider } from "../../src/state/BookProvider";
import { openEditorFromShelf } from "../helpers/openEditor";

function EditorProbe({ onEditor }: { onEditor: (editor: Editor | null) => void }) {
  const { editor } = useEditorBridge();
  useEffect(() => onEditor(editor), [editor, onEditor]);
  return null;
}

function editorHtml(editor: HTMLElement) {
  return editor.innerHTML;
}

function dispatchComposingKeyDown(target: Element, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { ...init, key, bubbles: true, cancelable: true });
  Object.defineProperty(event, "isComposing", { value: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

const blockInsertButtonNames = [
  "Insert image",
  "Insert table",
  "Page break",
  "Insert scene break",
  "Insert ornamental break",
  "Insert poem block",
  "Insert written note",
  "Insert text message block",
  "Divider"
];

function expectBlockInsertButtonsDisabled(disabled: boolean) {
  blockInsertButtonNames.forEach((name) => {
    const button = screen.getByRole("button", { name });
    if (disabled) expect(button).toBeDisabled();
    else expect(button).not.toBeDisabled();
  });
}

function selectEditorText(editor: HTMLElement, text: string) {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const value = node.textContent ?? "";
    const index = value.indexOf(text);
    if (index >= 0) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + text.length);
      act(() => {
        const selection = window.getSelection();
        editor.focus();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
      });
      return;
    }
    node = walker.nextNode();
  }
  throw new Error(`Could not find editor text: ${text}`);
}

function selectEditorTextRange(editor: HTMLElement, startText: string, endText: string) {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  let startNode: Node | null = null;
  let startOffset = 0;
  let endNode: Node | null = null;
  let endOffset = 0;

  while (node) {
    const value = node.textContent ?? "";
    if (!startNode) {
      const startIndex = value.indexOf(startText);
      if (startIndex >= 0) {
        startNode = node;
        startOffset = startIndex;
      }
    }

    const endIndex = value.indexOf(endText);
    if (endIndex >= 0) {
      endNode = node;
      endOffset = endIndex + endText.length;
    }

    if (startNode && endNode) {
      const range = document.createRange();
      range.setStart(startNode, startOffset);
      range.setEnd(endNode, endOffset);
      act(() => {
        const selection = window.getSelection();
        editor.focus();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
      });
      return;
    }
    node = walker.nextNode();
  }

  throw new Error(`Could not select editor text range: ${startText}...${endText}`);
}

function selectEditorTextRangeBackward(editor: HTMLElement, startText: string, endText: string) {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  let startNode: Node | null = null;
  let startOffset = 0;
  let endNode: Node | null = null;
  let endOffset = 0;

  while (node) {
    const value = node.textContent ?? "";
    if (!startNode) {
      const startIndex = value.indexOf(startText);
      if (startIndex >= 0) {
        startNode = node;
        startOffset = startIndex;
      }
    }
    const endIndex = value.indexOf(endText);
    if (endIndex >= 0) {
      endNode = node;
      endOffset = endIndex + endText.length;
    }
    if (startNode && endNode) {
      const selectionStartNode = startNode;
      const selectionEndNode = endNode;
      act(() => {
        const selection = window.getSelection();
        editor.focus();
        selection?.removeAllRanges();
        selection?.setBaseAndExtent(selectionEndNode, endOffset, selectionStartNode, startOffset);
        document.dispatchEvent(new Event("selectionchange"));
      });
      return;
    }
    node = walker.nextNode();
  }

  throw new Error(`Could not select editor text range backward: ${startText}...${endText}`);
}

function placeCursorAfterEditorText(editor: HTMLElement, text: string) {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const value = node.textContent ?? "";
    const index = value.indexOf(text);
    if (index >= 0) {
      const range = document.createRange();
      range.setStart(node, index + text.length);
      range.collapse(true);
      act(() => {
        const selection = window.getSelection();
        editor.focus();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
      });
      return;
    }
    node = walker.nextNode();
  }
  throw new Error(`Could not find editor text: ${text}`);
}

function stubEditorGeometry() {
  const originalRangeGetClientRects = Range.prototype.getClientRects;
  const originalRangeGetBoundingClientRect = Range.prototype.getBoundingClientRect;
  const originalGetClientRects = (Text.prototype as { getClientRects?: () => DOMRectList }).getClientRects;
  const originalScrollBy = window.scrollBy;
  const rect = {
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    top: 0,
    right: 1,
    bottom: 1,
    left: 0,
    toJSON: () => ({})
  } as DOMRect;
  Object.defineProperty(Text.prototype, "getClientRects", {
    configurable: true,
    value: () => [rect]
  });
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [rect]
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => rect
  });
  Object.defineProperty(window, "scrollBy", {
    configurable: true,
    value: () => undefined
  });
  return () => {
    Object.defineProperty(window, "scrollBy", {
      configurable: true,
      value: originalScrollBy
    });
    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value: originalRangeGetClientRects
    });
    Object.defineProperty(Range.prototype, "getBoundingClientRect", {
      configurable: true,
      value: originalRangeGetBoundingClientRect
    });
    if (originalGetClientRects) {
      Object.defineProperty(Text.prototype, "getClientRects", {
        configurable: true,
        value: originalGetClientRects
      });
    } else {
      delete (Text.prototype as { getClientRects?: () => DOMRectList }).getClientRects;
    }
  };
}

function storedProject(book: Book) {
  return {
    id: `project-${book.id}`,
    book,
    createdAt: book.updatedAt,
    updatedAt: book.updatedAt
  };
}

function seedBook(book: Book) {
  localStorage.setItem("kdp-editor.projects", JSON.stringify([storedProject(book)]));
  localStorage.setItem("kdp-editor.activeProjectId", `project-${book.id}`);
}

function activeStoredBook(): Book {
  const projects = JSON.parse(localStorage.getItem("kdp-editor.projects") ?? "[]");
  const activeProjectId = localStorage.getItem("kdp-editor.activeProjectId");
  const project = projects.find((item: { id: string }) => item.id === activeProjectId) ?? projects[0];
  return project.book as Book;
}

describe("ManuscriptEditor", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key)
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the selected chapter as an editable document", async () => {
    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");

    expect(editor).toHaveAttribute("contenteditable", "true");
    expect(screen.getByLabelText("Chapter title")).toBeInTheDocument();
  });

  it("exposes document-style toolbar controls for common formatting", async () => {
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");

    expect(screen.getByRole("option", { name: "Heading 1" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Heading 2" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Heading 3" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Heading 4" })).toBeInTheDocument();
    const findButton = screen.getByRole("button", { name: "Find and replace" });
    expect(findButton).toHaveAttribute("title", "Find and replace (Ctrl+F)");
    fireEvent.click(findButton);
    expect(screen.getByRole("button", { name: "Find previous" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Italic" })).toBeInTheDocument();
    expect(screen.getByLabelText("Font size")).toHaveTextContent("72");
    expect(screen.getByRole("option", { name: "Times New Roman" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Arial" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Georgia" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Courier New" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Verdana" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Smaller text" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Larger text" })).toBeInTheDocument();
    expect(screen.getByLabelText("Text color")).toBeInTheDocument();
    expect(screen.getByLabelText("Highlight color")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Format painter" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Align left" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Align center" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Align right" })).toBeInTheDocument();
    expect(screen.getByLabelText("Line spacing")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insert scene break" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insert ornamental break" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insert poem block" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insert written note" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insert text message block" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insert footnote" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Insert scene break" })).toHaveTextContent("Scene");
    expect(screen.getByRole("button", { name: "Insert ornamental break" })).toHaveTextContent("Ornament");
    expect(screen.getByRole("button", { name: "Insert poem block" })).toHaveTextContent("Poem");
    expect(screen.getByRole("button", { name: "Insert written note" })).toHaveTextContent("Note");
    expect(screen.getByRole("button", { name: "Insert text message block" })).toHaveTextContent("Text");
  });

  it("reports find and replace results in the toolbar", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));

    fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "missing phrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Find next" }));
    expect(await screen.findByRole("status")).toHaveTextContent("No matches found.");

    fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "Opening" } });
    fireEvent.change(screen.getByLabelText("Replace text"), { target: { value: "Starting" } });
    fireEvent.click(screen.getByRole("button", { name: "Replace all" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Replaced 1 match.");
  });

  it("finds next from the saved editor selection after toolbar focus changes", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma beta", html: "Alpha beta gamma beta" }];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      selectEditorText(editor, "beta");
      const firstMatchFrom = activeEditor!.state.selection.from;

      fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
      fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "beta" } });

      const findNext = screen.getByRole("button", { name: "Find next" });
      findNext.focus();
      act(() => {
        const docEnd = activeEditor!.state.doc.content.size;
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(TextSelection.near(activeEditor!.state.doc.resolve(docEnd), -1)));
      });
      fireEvent.click(findNext);

      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBeGreaterThan(firstMatchFrom);
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("finds previous from the saved editor selection after toolbar focus changes", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "beta alpha second beta", html: "beta alpha second beta" }];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      selectEditorText(editor, "second");
      const savedSelectionFrom = activeEditor!.state.selection.from;

      fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
      fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "beta" } });

      const findPrevious = screen.getByRole("button", { name: "Find previous" });
      findPrevious.focus();
      act(() => {
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(TextSelection.create(activeEditor!.state.doc, 1)));
      });
      fireEvent.click(findPrevious);

      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBeLessThan(savedSelectionFrom);
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("wraps find navigation across document boundaries", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "beta alpha beta", html: "beta alpha beta" }];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
      fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "beta" } });

      act(() => {
        const docEnd = activeEditor!.state.doc.content.size;
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(TextSelection.near(activeEditor!.state.doc.resolve(docEnd), -1)));
      });
      fireEvent.click(screen.getByRole("button", { name: "Find next" }));

      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBe(1);
      });

      act(() => {
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(TextSelection.create(activeEditor!.state.doc, 1)));
      });
      fireEvent.click(screen.getByRole("button", { name: "Find previous" }));

      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBeGreaterThan(1);
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("advances find navigation from the currently selected boundary match", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "beta alpha beta", html: "beta alpha beta" }];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
      fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "beta" } });

      fireEvent.click(screen.getByRole("button", { name: "Find next" }));
      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBe(1);
      });

      fireEvent.click(screen.getByRole("button", { name: "Find previous" }));
      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBeGreaterThan(1);
      });

      fireEvent.click(screen.getByRole("button", { name: "Find next" }));
      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBe(1);
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps composing keys in the find query before Enter advances and Shift+Enter moves backward", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "beta alpha beta omega beta", html: "beta alpha beta omega beta" }];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
      const findInput = screen.getByLabelText("Find text");
      await waitFor(() => expect(findInput).toHaveFocus());
      fireEvent.change(findInput, { target: { value: "beta" } });

      const initialSelection = { from: activeEditor!.state.selection.from, to: activeEditor!.state.selection.to };
      const composingEnter = dispatchComposingKeyDown(findInput, "Enter");
      expect(composingEnter.defaultPrevented).toBe(false);
      expect(activeEditor!.state.selection).toMatchObject(initialSelection);
      expect(findInput.closest(".find-replace-popover")).toHaveClass("visible");

      const composingEscape = dispatchComposingKeyDown(findInput, "Escape");
      expect(composingEscape.defaultPrevented).toBe(false);
      expect(findInput.closest(".find-replace-popover")).toHaveClass("visible");

      fireEvent.keyDown(findInput, { key: "Enter" });
      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBe(1);
        expect(findInput).toHaveFocus();
      });

      fireEvent.keyDown(findInput, { key: "Enter" });
      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBeGreaterThan(1);
        expect(findInput).toHaveFocus();
      });

      fireEvent.keyDown(findInput, { key: "Enter", shiftKey: true });
      await waitFor(() => {
        const { from, to } = activeEditor!.state.selection;
        expect(activeEditor!.state.doc.textBetween(from, to)).toBe("beta");
        expect(from).toBe(1);
        expect(findInput).toHaveFocus();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps find navigation buttons focused while moving between matches", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "beta alpha beta", html: "beta alpha beta" }];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
      fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "beta" } });

      const findNext = screen.getByRole("button", { name: "Find next" });
      findNext.focus();
      fireEvent.click(findNext);
      await waitFor(() => {
        expect(activeEditor!.state.selection.from).toBe(1);
        expect(findNext).toHaveFocus();
      });

      fireEvent.click(findNext);
      await waitFor(() => {
        expect(activeEditor!.state.selection.from).toBeGreaterThan(1);
        expect(findNext).toHaveFocus();
      });

      const findPrevious = screen.getByRole("button", { name: "Find previous" });
      findPrevious.focus();
      fireEvent.click(findPrevious);
      await waitFor(() => {
        expect(activeEditor!.state.selection.from).toBe(1);
        expect(findPrevious).toHaveFocus();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps find and replace scoped to the selected front matter", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "chapter-1", type: "paragraph", text: "Chapter Alpha", html: "Chapter Alpha" }];
    book.frontMatter[0].content = [{ id: "front-1", type: "paragraph", text: "Front Alpha", html: "Front Alpha" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const titlePage = screen.getAllByTestId("front-matter-outline-title").find((item) => item.textContent === "Title Page");
    expect(titlePage).toBeDefined();
    fireEvent.click(titlePage!);

    const frontMatterEditor = await screen.findByLabelText("Front matter editor");
    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "Alpha" } });
    fireEvent.change(screen.getByLabelText("Replace text"), { target: { value: "Omega" } });
    fireEvent.click(screen.getByRole("button", { name: "Replace all" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Replaced 1 match.");
    await waitFor(() => expect(editorHtml(frontMatterEditor)).toContain("Front Omega"));

    fireEvent.click(screen.getByTestId("chapter-outline-title").closest("button")!);
    const chapterEditor = await screen.findByLabelText("Chapter editor");
    expect(editorHtml(chapterEditor)).toContain("Chapter Alpha");
  });

  it("keeps the find popover open and focuses its query when Ctrl+F repeats", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    const findInput = await screen.findByLabelText("Find text");
    const replaceInput = screen.getByLabelText("Replace text");
    fireEvent.change(findInput, { target: { value: "Opening" } });

    findInput.focus();
    fireEvent.keyDown(findInput, { key: "f", ctrlKey: true });

    await waitFor(() => {
      expect(findInput.closest(".find-replace-popover")).toHaveClass("visible");
      expect(screen.getByLabelText("Find text")).toHaveValue("Opening");
      expect(screen.getByLabelText("Find text")).toHaveFocus();
    });

    fireEvent.change(replaceInput, { target: { value: "Starting" } });
    replaceInput.focus();
    fireEvent.keyDown(replaceInput, { key: "f", ctrlKey: true });

    await waitFor(() => {
      expect(findInput.closest(".find-replace-popover")).toHaveClass("visible");
      expect(screen.getByLabelText("Find text")).toHaveValue("Opening");
      expect(screen.getByLabelText("Replace text")).toHaveValue("Starting");
      expect(screen.getByLabelText("Find text")).toHaveFocus();
    });

    const findNext = screen.getByRole("button", { name: "Find next" });
    findNext.focus();
    fireEvent.keyDown(findNext, { key: "f", ctrlKey: true });

    await waitFor(() => {
      expect(findInput.closest(".find-replace-popover")).toHaveClass("visible");
      expect(screen.getByLabelText("Find text")).toHaveValue("Opening");
      expect(screen.getByLabelText("Replace text")).toHaveValue("Starting");
      expect(screen.getByLabelText("Find text")).toHaveFocus();
    });
  });

  it("clears stale find results when switching through the link editor", async () => {
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "missing phrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Find next" }));
    expect(await screen.findByText("No matches found.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    expect(screen.getByRole("dialog", { name: "Link editor" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    expect(screen.queryByRole("dialog", { name: "Link editor" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Find text")).toHaveValue("missing phrase");
    expect(screen.queryByText("No matches found.")).not.toBeInTheDocument();
  });

  it("clears stale find results when the toolbar button closes the popover", async () => {
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const findButton = screen.getByRole("button", { name: "Find and replace" });
    fireEvent.click(findButton);
    fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "missing phrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Find next" }));
    expect(await screen.findByText("No matches found.")).toBeInTheDocument();

    fireEvent.click(findButton);
    expect(screen.getByLabelText("Find text").closest(".find-replace-popover")).toHaveClass("hidden");
    fireEvent.click(findButton);

    expect(screen.getByLabelText("Find text")).toHaveValue("missing phrase");
    expect(screen.queryByText("No matches found.")).not.toBeInTheDocument();
  });

  it("clears stale find results when the editor document changes", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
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
        </EditorBridgeProvider>
      </BookProvider>
    );

    await screen.findByLabelText("Chapter editor");
    expect(activeEditor).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "missing phrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Find next" }));
    expect(await screen.findByText("No matches found.")).toBeInTheDocument();

    act(() => {
      activeEditor!.commands.insertContent("missing phrase");
    });

    expect(screen.getByLabelText("Find text")).toHaveValue("missing phrase");
    expect(screen.queryByText("No matches found.")).not.toBeInTheDocument();
  });

  it("clears stale find results after a silent external document replacement", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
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
        </EditorBridgeProvider>
      </BookProvider>
    );

    await screen.findByLabelText("Chapter editor");
    expect(activeEditor).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    fireEvent.change(screen.getByLabelText("Find text"), { target: { value: "missing phrase" } });
    fireEvent.click(screen.getByRole("button", { name: "Find next" }));
    expect(await screen.findByText("No matches found.")).toBeInTheDocument();

    act(() => {
      activeEditor!.chain().setContent("<p>missing phrase</p>", { emitUpdate: false }).run();
    });

    expect(screen.getByLabelText("Find text")).toHaveValue("missing phrase");
    expect(screen.queryByText("No matches found.")).not.toBeInTheDocument();
  });

  it("leaves Ctrl+F available to the browser without an active editor", () => {
    const book = createBlankBook();
    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <EditorToolbar />
        </EditorBridgeProvider>
      </BookProvider>
    );

    const event = new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(false);
    expect(screen.getByRole("button", { name: "Find and replace" })).toBeDisabled();
  });

  it("uses Command+F without intercepting Ctrl+F on macOS", async () => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();
      await screen.findByLabelText("Chapter editor");
      expect(screen.getByRole("button", { name: "Find and replace" })).toHaveAttribute("title", "Find and replace (Command+F)");
      const popover = screen.getByLabelText("Find text").closest(".find-replace-popover");

      const ctrlEvent = new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        window.dispatchEvent(ctrlEvent);
      });
      expect(ctrlEvent.defaultPrevented).toBe(false);
      expect(popover).toHaveClass("hidden");

      const commandEvent = new KeyboardEvent("keydown", { key: "f", metaKey: true, bubbles: true, cancelable: true });
      act(() => {
        window.dispatchEvent(commandEvent);
      });
      expect(commandEvent.defaultPrevented).toBe(true);
      await waitFor(() => expect(popover).toHaveClass("visible"));
    } finally {
      platformSpy.mockRestore();
    }
  });

  it("does not focus the hidden find query after a rapid popover close", async () => {
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const findToggle = screen.getByRole("button", { name: "Find and replace" });
    const findInput = screen.getByLabelText("Find text");
    const popover = findInput.closest(".find-replace-popover");
    findToggle.focus();

    fireEvent.click(findToggle);
    fireEvent.click(findToggle);
    await act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 75)));

    expect(popover).toHaveClass("hidden");
    expect(findToggle).toHaveFocus();
  });

  it("does not steal focus from another find popover control", async () => {
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    const closeSearch = screen.getByRole("button", { name: "Close search" });
    closeSearch.focus();

    await act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 75)));

    expect(closeSearch).toHaveFocus();
  });

  it("closes the find popover with Escape from its fields", async () => {
    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    const replaceInput = screen.getByLabelText("Replace text");
    const popover = replaceInput.closest(".find-replace-popover");
    expect(popover).toHaveClass("visible");

    fireEvent.keyDown(replaceInput, { key: "Escape" });

    await waitFor(() => {
      expect(popover).toHaveClass("hidden");
      expect(editor).toHaveFocus();
    });
  });

  it("returns focus to the editor from the find close button", async () => {
    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));

    await waitFor(() => expect(editor).toHaveFocus());
  });

  it("keeps toolbar formatting controls wired to the active editor state", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const paragraphStyle = screen.getByLabelText("Paragraph style");
    const lineSpacing = screen.getByLabelText("Line spacing");
    const italic = screen.getByRole("button", { name: "Italic" });

    fireEvent.change(paragraphStyle, { target: { value: "h2" } });
    expect(editorHtml(editor)).toContain("<h2");

    fireEvent.change(paragraphStyle, { target: { value: "h3" } });
    expect(editorHtml(editor)).toContain("<h3");

    fireEvent.change(paragraphStyle, { target: { value: "h4" } });
    expect(editorHtml(editor)).toContain("<h4");

    const selection = window.getSelection();
    const textNode = editor.querySelector("h4")?.firstChild;
    const range = document.createRange();
    expect(textNode).not.toBeNull();
    editor.focus();
    range.selectNodeContents(textNode!);
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));

    fireEvent.click(italic);
    await waitFor(() => expect(editorHtml(editor)).toContain("<em>Opening line</em>"));

    fireEvent.change(lineSpacing, { target: { value: "1.75" } });
    expect(editorHtml(editor)).toContain("line-height: 1.75");
  });

  it("tracks paragraph style from the first block of a mixed selection", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "heading", level: 2, text: "Heading opening", html: "Heading opening" },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const paragraphStyle = screen.getByLabelText("Paragraph style");
      selectEditorTextRange(editor, "Heading opening", "Plain ending");

      await waitFor(() => expect(paragraphStyle).toHaveValue("h2"));

      fireEvent.change(paragraphStyle, { target: { value: "h2" } });
      await waitFor(() => expect(editor.querySelectorAll("h2")).toHaveLength(2));

      fireEvent.change(paragraphStyle, { target: { value: "body" } });

      await waitFor(() => {
        expect(editor.querySelector("h2")).toBeNull();
        expect(editor).toHaveTextContent("Heading opening");
        expect(editor).toHaveTextContent("Plain ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs paragraph style after moving the cursor", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "heading", level: 2, text: "Heading opening", html: "Heading opening" },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const paragraphStyle = screen.getByLabelText("Paragraph style");

      act(() => placeCursorAfterEditorText(editor, "Heading opening"));
      await waitFor(() => expect(paragraphStyle).toHaveValue("h2"));

      act(() => placeCursorAfterEditorText(editor, "Plain ending"));
      await waitFor(() => expect(paragraphStyle).toHaveValue("body"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("does not split typing history when the selected paragraph style already matches", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening", html: "Opening" }];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      act(() => placeCursorAfterEditorText(editor, "Opening"));
      act(() => {
        activeEditor!.commands.insertContent("A");
      });

      fireEvent.change(screen.getByLabelText("Paragraph style"), { target: { value: "body" } });
      act(() => {
        activeEditor!.commands.insertContent("B");
      });
      expect(activeEditor!.getText()).toBe("OpeningAB");

      act(() => {
        activeEditor!.commands.undo();
      });
      expect(activeEditor!.getText()).toBe("Opening");
    } finally {
      restoreEditorGeometry();
    }
  });

  it("tracks block formatting from the anchor of a backward mixed selection", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "heading",
        level: 2,
        text: "Heading opening",
        html: "Heading opening",
        textAlign: "center",
        lineHeight: "1.75"
      },
      {
        id: "body-2",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending",
        textAlign: "right",
        lineHeight: "2"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorTextRangeBackward(editor, "Heading opening", "Plain ending");

      await waitFor(() => {
        expect(screen.getByLabelText("Paragraph style")).toHaveValue("body");
        expect(screen.getByRole("button", { name: "Align right" })).toHaveClass("active");
        expect(screen.getByLabelText("Line spacing")).toHaveValue("2");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs alignment toolbar state after moving the cursor", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Centered opening",
        html: "Centered opening",
        textAlign: "center"
      },
      {
        id: "body-2",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const alignCenter = screen.getByRole("button", { name: "Align center" });

      act(() => placeCursorAfterEditorText(editor, "Centered opening"));
      await waitFor(() => expect(alignCenter).toHaveClass("active"));

      act(() => placeCursorAfterEditorText(editor, "Plain ending"));
      await waitFor(() => expect(alignCenter).not.toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("does not create history when the active paragraph alignment is clicked again", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Centered paragraph",
        html: "Centered paragraph",
        textAlign: "center"
      }
    ];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      act(() => placeCursorAfterEditorText(editor, "Centered paragraph"));
      const alignCenter = screen.getByRole("button", { name: "Align center" });
      await waitFor(() => expect(alignCenter).toHaveClass("active"));
      expect(activeEditor!.can().undo()).toBe(false);

      fireEvent.click(alignCenter);

      await waitFor(() => expect(activeEditor!.can().undo()).toBe(false));
      expect(editor.querySelector("p")).toHaveStyle({ textAlign: "center" });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("treats the default paragraph alignment as an active history no-op", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Plain paragraph", html: "Plain paragraph" },
      { id: "body-2", type: "paragraph", text: "Explicit left paragraph", html: "Explicit left paragraph", textAlign: "left" }
    ];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      act(() => placeCursorAfterEditorText(editor, "Plain paragraph"));
      const alignLeft = screen.getByRole("button", { name: "Align left" });
      await waitFor(() => expect(alignLeft).toHaveClass("active"));
      expect(activeEditor!.can().undo()).toBe(false);

      fireEvent.click(alignLeft);

      await waitFor(() => expect(activeEditor!.can().undo()).toBe(false));
      expect(editor.querySelector("p")).toHaveStyle({ textAlign: "" });

      act(() => selectEditorTextRange(editor, "Plain paragraph", "Explicit left paragraph"));
      fireEvent.click(alignLeft);

      await waitFor(() => expect(activeEditor!.can().undo()).toBe(false));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("applies the active alignment to later differently aligned paragraphs", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Centered opening",
        html: "Centered opening",
        textAlign: "center"
      },
      {
        id: "body-2",
        type: "paragraph",
        text: "Right ending",
        html: "Right ending",
        textAlign: "right"
      }
    ];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      act(() => selectEditorTextRange(editor, "Centered opening", "Right ending"));
      const alignCenter = screen.getByRole("button", { name: "Align center" });
      await waitFor(() => expect(alignCenter).toHaveClass("active"));
      expect(activeEditor!.can().undo()).toBe(false);

      fireEvent.click(alignCenter);

      await waitFor(() => {
        expect([...editor.querySelectorAll("p")].map((paragraph) => paragraph.style.textAlign)).toEqual(["center", "center"]);
        expect(activeEditor!.can().undo()).toBe(true);
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs line spacing toolbar state after moving the cursor", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Spaced opening",
        html: "Spaced opening",
        lineHeight: "2"
      },
      {
        id: "body-2",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const lineSpacing = screen.getByLabelText("Line spacing");

      act(() => placeCursorAfterEditorText(editor, "Spaced opening"));
      await waitFor(() => expect(lineSpacing).toHaveValue("2"));

      act(() => placeCursorAfterEditorText(editor, "Plain ending"));
      await waitFor(() => expect(lineSpacing).toHaveValue("1.5"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("does not split typing history when the selected line spacing already matches", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening", html: "Opening", lineHeight: "1.5" }];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      act(() => placeCursorAfterEditorText(editor, "Opening"));
      act(() => {
        activeEditor!.commands.insertContent("A");
      });

      fireEvent.change(screen.getByLabelText("Line spacing"), { target: { value: "1.5" } });
      act(() => {
        activeEditor!.commands.insertContent("B");
      });
      expect(activeEditor!.getText()).toBe("OpeningAB");

      act(() => {
        activeEditor!.commands.undo();
      });
      expect(activeEditor!.getText()).toBe("Opening");
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs block formatting when moving from a plain paragraph to a styled heading", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain opening",
        html: "Plain opening"
      },
      {
        id: "body-2",
        type: "heading",
        level: 2,
        text: "Styled ending",
        html: "Styled ending",
        textAlign: "center",
        lineHeight: "2"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const paragraphStyle = screen.getByLabelText("Paragraph style");
      const alignCenter = screen.getByRole("button", { name: "Align center" });
      const lineSpacing = screen.getByLabelText("Line spacing");

      act(() => placeCursorAfterEditorText(editor, "Plain opening"));
      await waitFor(() => {
        expect(paragraphStyle).toHaveValue("body");
        expect(alignCenter).not.toHaveClass("active");
        expect(lineSpacing).toHaveValue("1.5");
      });

      act(() => placeCursorAfterEditorText(editor, "Styled ending"));
      await waitFor(() => {
        expect(paragraphStyle).toHaveValue("h2");
        expect(alignCenter).toHaveClass("active");
        expect(lineSpacing).toHaveValue("2");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("disables paragraph styles inside lists and restores them in ordinary paragraphs", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "ordered-list", items: ["List item"], htmlItems: ["List item"] },
      { id: "body-2", type: "paragraph", text: "Plain paragraph", html: "Plain paragraph" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const paragraphStyle = screen.getByLabelText("Paragraph style");
    const orderedList = screen.getByRole("button", { name: "Ordered list" });

    selectEditorText(editor, "List item");
    await waitFor(() => expect(orderedList).toHaveClass("active"));
    expect(paragraphStyle).toBeDisabled();
    expect(orderedList).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Unordered list" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Block quote" })).toBeDisabled();
    expectBlockInsertButtonsDisabled(true);
    expect(screen.getByRole("button", { name: "Insert footnote" })).toBeDisabled();

    selectEditorText(editor, "Plain paragraph");
    await waitFor(() => expect(orderedList).not.toHaveClass("active"));
    expect(paragraphStyle).not.toBeDisabled();
    expectBlockInsertButtonsDisabled(false);
    expect(screen.getByRole("button", { name: "Insert footnote" })).not.toBeDisabled();
  });

  it.each([
    ["ordered", "Ordered list", { id: "body-1", type: "ordered-list" as const, items: ["List item"], htmlItems: ["List item"] }],
    ["unordered", "Unordered list", { id: "body-1", type: "unordered-list" as const, items: ["List item"], htmlItems: ["List item"] }]
  ])("syncs %s list toolbar state after moving the cursor", async (_kind, buttonName, listBlock) => {
    const book = createBlankBook();
    book.chapters[0].content = [listBlock, { id: "body-2", type: "paragraph", text: "Plain paragraph", html: "Plain paragraph" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const listButton = screen.getByRole("button", { name: buttonName });

    act(() => placeCursorAfterEditorText(editor, "List item"));
    await waitFor(() => expect(listButton).toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "Plain paragraph"));
    await waitFor(() => expect(listButton).not.toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "List item"));
    await waitFor(() => expect(listButton).toHaveClass("active"));
  });

  it("tracks paragraph alignment and spacing from the first block of a mixed selection", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "heading",
        level: 2,
        text: "Heading opening",
        html: "Heading opening",
        textAlign: "center",
        lineHeight: "1.75"
      },
      {
        id: "body-2",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending",
        textAlign: "right",
        lineHeight: "2"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const alignCenter = screen.getByRole("button", { name: "Align center" });
      const lineSpacing = screen.getByLabelText("Line spacing");
      selectEditorTextRange(editor, "Heading opening", "Plain ending");

      await waitFor(() => {
        expect(alignCenter).toHaveClass("active");
        expect(lineSpacing).toHaveValue("1.75");
      });

      fireEvent.change(lineSpacing, { target: { value: "1.75" } });
      await waitFor(() => {
        expect(editor.querySelector("h2")).toHaveStyle({ lineHeight: "1.75" });
        expect(editor.querySelector("p")).toHaveStyle({ lineHeight: "1.75" });
      });

      fireEvent.click(screen.getByRole("button", { name: "Align right" }));
      fireEvent.change(lineSpacing, { target: { value: "1.5" } });

      await waitFor(() => {
        expect(editor.querySelector("h2")).toHaveStyle({ textAlign: "right", lineHeight: "1.5" });
        expect(editor.querySelector("p")).toHaveStyle({ textAlign: "right", lineHeight: "1.5" });
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps rapid paragraph style and layout changes as separate history steps", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const paragraphStyle = screen.getByLabelText("Paragraph style");
      selectEditorText(editor, "Opening line");

      fireEvent.change(paragraphStyle, { target: { value: "h2" } });
      await waitFor(() => expect(editor.querySelector("h2")).toHaveTextContent("Opening line"));
      fireEvent.change(paragraphStyle, { target: { value: "body" } });
      await waitFor(() => expect(editor.querySelector("h2")).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("h2")).toHaveTextContent("Opening line"));
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("h2")).toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("h2")).toHaveTextContent("Opening line"));
      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("h2")).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: "Align center" }));
      fireEvent.change(screen.getByLabelText("Line spacing"), { target: { value: "1.75" } });
      fireEvent.click(screen.getByRole("button", { name: "Indent" }));
      await waitFor(() => expect(editor.querySelector("p")).toHaveStyle({ textAlign: "center", lineHeight: "1.75", textIndent: "2em" }));

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("p")).toHaveStyle({ textAlign: "center", lineHeight: "1.75", textIndent: "" }));
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("p")).toHaveStyle({ textAlign: "center", lineHeight: "" }));
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("p")).toHaveStyle({ textAlign: "", lineHeight: "", textIndent: "" }));

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("p")).toHaveStyle({ textAlign: "center" }));
      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("p")).toHaveStyle({ lineHeight: "1.75" }));
      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("p")).toHaveStyle({ textIndent: "2em" }));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("removes block quotes when a mixed selection starts inside a quote", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "blockquote", text: "Quoted opening", html: "Quoted opening" },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const blockQuote = screen.getByRole("button", { name: "Block quote" });
      selectEditorTextRange(editor, "Quoted opening", "Plain ending");

      await waitFor(() => expect(blockQuote).toHaveClass("active"));

      fireEvent.click(blockQuote);

      await waitFor(() => {
        expect(editor.querySelector("blockquote")).toBeNull();
        expect(editor).toHaveTextContent("Quoted opening");
        expect(editor).toHaveTextContent("Plain ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("tracks and removes a leading block quote when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "blockquote", text: "Quoted opening", html: "Quoted opening" },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const blockQuote = screen.getByRole("button", { name: "Block quote" });
      placeCursorAfterEditorText(editor, "Plain ending");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => expect(blockQuote).toHaveClass("active"));
      fireEvent.click(blockQuote);

      await waitFor(() => {
        expect(editor.querySelector("blockquote")).toBeNull();
        expect(editor).toHaveTextContent("Quoted opening");
        expect(editor).toHaveTextContent("Plain ending");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("blockquote")).toHaveTextContent("Quoted opening"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("applies block quotes when a mixed selection starts outside a quote", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      { id: "body-2", type: "blockquote", text: "Quoted ending", html: "Quoted ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const blockQuote = screen.getByRole("button", { name: "Block quote" });
      selectEditorTextRange(editor, "Plain opening", "Quoted ending");

      await waitFor(() => expect(blockQuote).not.toHaveClass("active"));

      fireEvent.click(blockQuote);

      await waitFor(() => {
        const contentParagraphs = [...editor.querySelectorAll("p")].filter((paragraph) => paragraph.textContent?.trim());
        expect(contentParagraphs).toHaveLength(2);
        expect(contentParagraphs.every((paragraph) => paragraph.closest("blockquote"))).toBe(true);
      });

      await waitFor(() => expect(blockQuote).toHaveClass("active"));
      fireEvent.click(blockQuote);

      await waitFor(() => {
        expect(editor.querySelector("blockquote")).toBeNull();
        expect(editor).toHaveTextContent("Plain opening");
        expect(editor).toHaveTextContent("Quoted ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("applies a block quote when select-all spans the document boundaries", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const blockQuote = screen.getByRole("button", { name: "Block quote" });
      placeCursorAfterEditorText(editor, "Plain ending");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => expect(blockQuote).not.toHaveClass("active"));
      fireEvent.click(blockQuote);

      await waitFor(() => {
        const paragraphs = [...editor.querySelectorAll("p")].filter((paragraph) => paragraph.textContent?.trim());
        expect(paragraphs).toHaveLength(2);
        expect(paragraphs.every((paragraph) => paragraph.closest("blockquote"))).toBe(true);
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("blockquote")).toBeNull());
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps rapid block quote toggles as separate history steps", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Quoted paragraph", html: "Quoted paragraph" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const blockQuote = screen.getByRole("button", { name: "Block quote" });
      selectEditorText(editor, "Quoted paragraph");

      fireEvent.click(blockQuote);
      await waitFor(() => expect(blockQuote).toHaveClass("active"));
      fireEvent.click(blockQuote);
      await waitFor(() => expect(editor.querySelector("blockquote")).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("blockquote")).toHaveTextContent("Quoted paragraph"));

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("blockquote")).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("blockquote")).toHaveTextContent("Quoted paragraph"));

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("blockquote")).toBeNull());
    } finally {
      restoreEditorGeometry();
    }
  });

  it("removes a block quote from a cursor inside the quote", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "blockquote", text: "Quoted paragraph", html: "Quoted paragraph" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const blockQuote = screen.getByRole("button", { name: "Block quote" });
      placeCursorAfterEditorText(editor, "Quoted paragraph");

      await waitFor(() => expect(blockQuote).toHaveClass("active"));
      fireEvent.click(blockQuote);

      await waitFor(() => {
        expect(editor.querySelector("blockquote")).toBeNull();
        expect(editor).toHaveTextContent("Quoted paragraph");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs block quote toolbar state after moving the cursor", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "blockquote", text: "Quoted opening", html: "Quoted opening" },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const blockQuote = screen.getByRole("button", { name: "Block quote" });

      act(() => placeCursorAfterEditorText(editor, "Quoted opening"));
      await waitFor(() => {
        expect(blockQuote).toHaveClass("active");
        expect(blockQuote).not.toBeDisabled();
        expect(screen.getByRole("button", { name: "Ordered list" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Unordered list" })).toBeDisabled();
        expectBlockInsertButtonsDisabled(true);
        expect(screen.getByRole("button", { name: "Insert footnote" })).not.toBeDisabled();
      });

      act(() => placeCursorAfterEditorText(editor, "Plain ending"));
      await waitFor(() => {
        expect(blockQuote).not.toHaveClass("active");
        expectBlockInsertButtonsDisabled(false);
      });

      act(() => placeCursorAfterEditorText(editor, "Quoted opening"));
      await waitFor(() => {
        expect(blockQuote).toHaveClass("active");
        expectBlockInsertButtonsDisabled(true);
        expect(screen.getByRole("button", { name: "Insert footnote" })).not.toBeDisabled();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    ["ordered", "Ordered list", "ordered-list", "ol"],
    ["bullet", "Unordered list", "unordered-list", "ul"]
  ])("removes a %s list when a mixed selection starts inside the list", async (_kind, buttonName, blockType, tagName) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    const listBlock =
      blockType === "ordered-list"
        ? { id: "body-1", type: "ordered-list" as const, items: ["Listed opening"], htmlItems: ["Listed opening"] }
        : { id: "body-1", type: "unordered-list" as const, items: ["Listed opening"], htmlItems: ["Listed opening"] };
    book.chapters[0].content = [
      listBlock,
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const listButton = screen.getByRole("button", { name: buttonName });
      selectEditorTextRange(editor, "Listed opening", "Plain ending");

      await waitFor(() => expect(listButton).toHaveClass("active"));
      fireEvent.click(listButton);

      await waitFor(() => {
        expect(editor.querySelector(tagName)).toBeNull();
        expect(editor).toHaveTextContent("Listed opening");
        expect(editor).toHaveTextContent("Plain ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    ["ordered", "Ordered list", "ordered-list", "ol"],
    ["bullet", "Unordered list", "unordered-list", "ul"]
  ])("applies a %s list when a mixed selection starts outside the list", async (_kind, buttonName, blockType, tagName) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    const listBlock =
      blockType === "ordered-list"
        ? { id: "body-2", type: "ordered-list" as const, items: ["Listed ending"], htmlItems: ["Listed ending"] }
        : { id: "body-2", type: "unordered-list" as const, items: ["Listed ending"], htmlItems: ["Listed ending"] };
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      listBlock
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const listButton = screen.getByRole("button", { name: buttonName });
      selectEditorTextRange(editor, "Plain opening", "Listed ending");

      await waitFor(() => expect(listButton).not.toHaveClass("active"));
      fireEvent.click(listButton);

      await waitFor(() => {
        const lists = editor.querySelectorAll(tagName);
        const contentParagraphs = [...editor.querySelectorAll("p")].filter((paragraph) => paragraph.textContent?.trim());
        expect(lists).toHaveLength(1);
        expect(editor.querySelector(`${tagName} ${tagName}`)).toBeNull();
        expect(contentParagraphs.every((paragraph) => paragraph.closest(tagName))).toBe(true);
        expect(editor).toHaveTextContent("Plain opening");
        expect(editor).toHaveTextContent("Listed ending");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));

      await waitFor(() => {
        const list = editor.querySelector(tagName);
        const plainParagraph = [...editor.querySelectorAll("p")].find((paragraph) => paragraph.textContent === "Plain opening");
        expect(editor.querySelectorAll(tagName)).toHaveLength(1);
        expect(list).not.toHaveTextContent("Plain opening");
        expect(list).toHaveTextContent("Listed ending");
        expect(plainParagraph?.closest(tagName)).toBeNull();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps nested lists outside a mixed list application unchanged", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "ordered-list",
        items: ["Outer Nested"],
        htmlItems: ["Outer<ol><li><p>Nested</p></li></ol>"]
      },
      { id: "body-2", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      { id: "body-3", type: "ordered-list", items: ["Listed ending"], htmlItems: ["Listed ending"] }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const orderedList = screen.getByRole("button", { name: "Ordered list" });
      expect(editor.querySelector("ol ol")).toHaveTextContent("Nested");

      selectEditorTextRange(editor, "Plain opening", "Listed ending");
      await waitFor(() => expect(orderedList).not.toHaveClass("active"));
      fireEvent.click(orderedList);

      await waitFor(() => {
        const nestedLists = editor.querySelectorAll("ol ol");
        const topLevelLists = [...editor.children].filter((element) => element.tagName === "OL");
        expect(nestedLists).toHaveLength(1);
        expect(nestedLists[0]).toHaveTextContent("Nested");
        expect(topLevelLists).toHaveLength(1);
        expect(topLevelLists[0]).toHaveTextContent("Outer");
        expect(topLevelLists[0]).toHaveTextContent("Plain opening");
        expect(topLevelLists[0]).toHaveTextContent("Listed ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps unselected list items in place when removing a list across the following paragraph", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "ordered-list",
        items: ["Unselected first", "Selected second"],
        htmlItems: ["Unselected first", "Selected second"]
      },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const orderedList = screen.getByRole("button", { name: "Ordered list" });
      selectEditorTextRange(editor, "Selected second", "Plain ending");

      await waitFor(() => expect(orderedList).toHaveClass("active"));
      fireEvent.click(orderedList);

      await waitFor(() => {
        const list = editor.querySelector("ol");
        const selectedParagraph = [...editor.querySelectorAll("p")].find((paragraph) => paragraph.textContent === "Selected second");
        expect(list).toHaveTextContent("Unselected first");
        expect(list).not.toHaveTextContent("Selected second");
        expect(selectedParagraph?.closest("ol")).toBeNull();
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));

      await waitFor(() => {
        const list = editor.querySelector("ol");
        expect(list).toHaveTextContent("Unselected first");
        expect(list).toHaveTextContent("Selected second");
        expect(editor).toHaveTextContent("Plain ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("tracks list indent availability from the start of a mixed selection", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "ordered-list", items: ["Listed opening"], htmlItems: ["Listed opening"] },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const indent = screen.getByRole("button", { name: "Indent" });
    const outdent = screen.getByRole("button", { name: "Outdent" });
    selectEditorTextRange(editor, "Listed opening", "Plain ending");

    await waitFor(() => {
      expect(indent).toBeDisabled();
      expect(outdent).not.toBeDisabled();
    });
  });

  it("tracks paragraph indent availability from the anchor of a backward mixed selection", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "ordered-list", items: ["Listed opening"], htmlItems: ["Listed opening"] },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const orderedList = screen.getByRole("button", { name: "Ordered list" });
    const indent = screen.getByRole("button", { name: "Indent" });
    const outdent = screen.getByRole("button", { name: "Outdent" });
    selectEditorTextRangeBackward(editor, "Listed opening", "Plain ending");

    await waitFor(() => {
      expect(orderedList).not.toHaveClass("active");
      expect(indent).not.toBeDisabled();
      expect(outdent).toBeDisabled();
    });
  });

  it("tracks paragraph indent availability across all paragraphs when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      { id: "body-2", type: "paragraph", text: "Indented ending", html: "Indented ending", firstLineIndent: 2 }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const indent = screen.getByRole("button", { name: "Indent" });
      const outdent = screen.getByRole("button", { name: "Outdent" });
      placeCursorAfterEditorText(editor, "Indented ending");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => {
        expect(indent).not.toBeDisabled();
        expect(outdent).not.toBeDisabled();
      });
      fireEvent.click(outdent);

      await waitFor(() => expect([...editor.querySelectorAll("p")].map((paragraph) => paragraph.style.textIndent)).toEqual(["", ""]));
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect([...editor.querySelectorAll("p")].map((paragraph) => paragraph.style.textIndent)).toEqual(["", "2em"]));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps indent enabled until every selected paragraph reaches the cap", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Capped opening", html: "Capped opening", firstLineIndent: 8 },
      { id: "body-2", type: "paragraph", text: "Near cap ending", html: "Near cap ending", firstLineIndent: 6 }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const indent = screen.getByRole("button", { name: "Indent" });
      const outdent = screen.getByRole("button", { name: "Outdent" });
      selectEditorTextRange(editor, "Capped opening", "Near cap ending");

      await waitFor(() => {
        expect(indent).not.toBeDisabled();
        expect(outdent).not.toBeDisabled();
      });
      fireEvent.click(indent);

      await waitFor(() => {
        expect([...editor.querySelectorAll("p")].map((paragraph) => paragraph.style.textIndent)).toEqual(["8em", "8em"]);
        expect(indent).toBeDisabled();
        expect(outdent).not.toBeDisabled();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("tracks indent availability across paragraphs inside a block quote", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "quote-1",
        type: "blockquote",
        text: "Capped opening Plain ending",
        html: '<p style="text-indent: 8em">Capped opening</p><p>Plain ending</p>'
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const indent = screen.getByRole("button", { name: "Indent" });
      const outdent = screen.getByRole("button", { name: "Outdent" });
      selectEditorTextRange(editor, "Capped opening", "Plain ending");

      await waitFor(() => {
        expect(indent).not.toBeDisabled();
        expect(outdent).not.toBeDisabled();
      });
      fireEvent.click(indent);

      await waitFor(() => {
        expect([...editor.querySelectorAll<HTMLElement>("blockquote p")].map((paragraph) => paragraph.style.textIndent)).toEqual([
          "8em",
          "2em"
        ]);
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs paragraph indent availability when moving from indented text to plain text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Indented opening", html: "Indented opening", firstLineIndent: 2 },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const outdent = screen.getByRole("button", { name: "Outdent" });
    act(() => placeCursorAfterEditorText(editor, "Indented opening"));
    await waitFor(() => expect(outdent).not.toBeDisabled());

    act(() => placeCursorAfterEditorText(editor, "Plain ending"));
    await waitFor(() => expect(outdent).toBeDisabled());
  });

  it("syncs paragraph indent availability when moving from plain text to indented text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      { id: "body-2", type: "paragraph", text: "Indented ending", html: "Indented ending", firstLineIndent: 2 }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const outdent = screen.getByRole("button", { name: "Outdent" });
    act(() => placeCursorAfterEditorText(editor, "Plain opening"));
    await waitFor(() => expect(outdent).toBeDisabled());

    act(() => placeCursorAfterEditorText(editor, "Indented ending"));
    await waitFor(() => expect(outdent).not.toBeDisabled());
  });

  it("syncs paragraph indent availability when moving from plain text to a heading", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      { id: "body-2", type: "heading", level: 2, text: "Heading ending", html: "Heading ending" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const indent = screen.getByRole("button", { name: "Indent" });
    act(() => placeCursorAfterEditorText(editor, "Plain opening"));
    await waitFor(() => expect(indent).not.toBeDisabled());

    act(() => placeCursorAfterEditorText(editor, "Heading ending"));
    await waitFor(() => expect(indent).toBeDisabled());
  });

  it("does not offer paragraph indentation when a heading selection only extends into a list", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "heading", level: 2, text: "Section heading", html: "Section heading" },
      { id: "body-2", type: "ordered-list", items: ["First item"], htmlItems: ["First item"] }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "First item");
    await waitFor(() => expect(screen.getByRole("button", { name: "Outdent" })).not.toBeDisabled());

    selectEditorTextRange(editor, "Section heading", "First item");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Indent" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Outdent" })).toBeDisabled();
    });
  });

  it("tracks and outdents a leading list when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "ordered-list", items: ["Listed opening"], htmlItems: ["Listed opening"] },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const orderedList = screen.getByRole("button", { name: "Ordered list" });
      const indent = screen.getByRole("button", { name: "Indent" });
      const outdent = screen.getByRole("button", { name: "Outdent" });
      placeCursorAfterEditorText(editor, "Plain ending");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => {
        expect(orderedList).toHaveClass("active");
        expect(indent).toBeDisabled();
        expect(outdent).not.toBeDisabled();
      });

      fireEvent.click(outdent);
      await waitFor(() => {
        expect(editor.querySelector("ol")).toBeNull();
        expect(editor).toHaveTextContent("Listed opening");
        expect(editor).toHaveTextContent("Plain ending");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("ol")).toHaveTextContent("Listed opening"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("indents and outdents selected list items without pulling in the following paragraph", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "ordered-list",
        items: ["First item", "Second item"],
        htmlItems: ["First item", "Second item"]
      },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const indent = screen.getByRole("button", { name: "Indent" });
      const outdent = screen.getByRole("button", { name: "Outdent" });
      selectEditorTextRange(editor, "Second item", "Plain ending");

      await waitFor(() => expect(indent).not.toBeDisabled());
      fireEvent.click(indent);

      await waitFor(() => {
        const nestedList = editor.querySelector("ol ol");
        const plainParagraph = [...editor.querySelectorAll("p")].find((paragraph) => paragraph.textContent === "Plain ending");
        expect(nestedList).toHaveTextContent("Second item");
        expect(plainParagraph?.closest("ol")).toBeNull();
      });

      await waitFor(() => expect(outdent).not.toBeDisabled());
      fireEvent.click(outdent);

      await waitFor(() => {
        const list = editor.querySelector("ol");
        expect(editor.querySelector("ol ol")).toBeNull();
        expect(list).toHaveTextContent("First item");
        expect(list).toHaveTextContent("Second item");
        expect(editor).toHaveTextContent("Plain ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("indents a backward mixed selection anchored in a list item", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      {
        id: "body-2",
        type: "ordered-list",
        items: ["First item", "Second item"],
        htmlItems: ["First item", "Second item"]
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const indent = screen.getByRole("button", { name: "Indent" });
      selectEditorTextRangeBackward(editor, "Plain opening", "Second item");

      await waitFor(() => expect(indent).not.toBeDisabled());
      fireEvent.click(indent);

      await waitFor(() => {
        const nestedList = editor.querySelector("ol ol");
        const plainParagraph = [...editor.querySelectorAll("p")].find((paragraph) => paragraph.textContent === "Plain opening");
        expect(nestedList).toHaveTextContent("Second item");
        expect(plainParagraph?.closest("ol")).toBeNull();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("tracks italic from the first text when select-all starts at the document boundary", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Italic opening", html: "<em>Italic opening</em>" },
      { id: "body-2", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const italic = screen.getByRole("button", { name: "Italic" });
    placeCursorAfterEditorText(editor, "Plain ending");
    await waitFor(() => expect(italic).not.toHaveClass("active"));

    fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

    await waitFor(() => expect(italic).toHaveClass("active"));
    fireEvent.click(italic);

    await waitFor(() => {
      expect(editor.querySelector("em")).toBeNull();
      expect(editor).toHaveTextContent("Italic opening");
      expect(editor).toHaveTextContent("Plain ending");
    });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editor.querySelector("em")).toHaveTextContent("Italic opening"));
  });

  it("skips an empty opening block when tracking select-all inline formatting", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "", html: "" },
      { id: "body-2", type: "paragraph", text: "Italic opening", html: "<em>Italic opening</em>" },
      { id: "body-3", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const italic = screen.getByRole("button", { name: "Italic" });
    placeCursorAfterEditorText(editor, "Plain ending");
    await waitFor(() => expect(italic).not.toHaveClass("active"));

    fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

    await waitFor(() => expect(italic).toHaveClass("active"));
  });

  it("tracks italic from the anchor of a backward mixed selection", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain styled",
        html: "Plain <em>styled</em>"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorTextRangeBackward(editor, "Plain ", "styled");

    const italic = screen.getByRole("button", { name: "Italic" });
    await waitFor(() => expect(italic).toHaveClass("active"));
  });

  it("tracks italic when the cursor sits at the start of italic text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain styled",
        html: "Plain <em>styled</em>"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    placeCursorAfterEditorText(editor, "Plain ");

    const italic = screen.getByRole("button", { name: "Italic" });
    await waitFor(() => expect(italic).toHaveClass("active"));
  });

  it("tracks italic when the cursor sits at the end of italic text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Styled plain",
        html: "<em>Styled</em> plain"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    placeCursorAfterEditorText(editor, "Styled");

    const italic = screen.getByRole("button", { name: "Italic" });
    await waitFor(() => expect(italic).toHaveClass("active"));
  });

  it("turns an empty all-selection into an italic typing cursor", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "", html: "" }];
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
        </EditorBridgeProvider>
      </BookProvider>
    );

    await screen.findByLabelText("Chapter editor");
    expect(activeEditor).not.toBeNull();
    act(() => {
      activeEditor!.view.focus();
      activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(new AllSelection(activeEditor!.state.doc)));
    });

    fireEvent.click(screen.getByRole("button", { name: "Italic" }));

    await waitFor(() => expect(activeEditor!.state.schema.marks.italic.isInSet(activeEditor!.state.storedMarks ?? [])).toBeTruthy());
    await waitFor(() => expect(screen.getByRole("button", { name: "Italic" })).toHaveClass("active"));
    act(() => activeEditor!.commands.insertContent("Typed italic"));
    expect(activeEditor!.getHTML()).toContain("<em>Typed italic</em>");

    fireEvent.click(screen.getByRole("button", { name: "Italic" }));

    await waitFor(() => expect(activeEditor!.state.schema.marks.italic.isInSet(activeEditor!.state.storedMarks ?? [])).toBeFalsy());
    await waitFor(() => expect(screen.getByRole("button", { name: "Italic" })).not.toHaveClass("active"));
  });

  it("syncs italic state when moving from italic text to plain text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Styled plain",
        html: "<em>Styled</em> plain"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const italic = screen.getByRole("button", { name: "Italic" });
    act(() => placeCursorAfterEditorText(editor, "Styled"));
    await waitFor(() => expect(italic).toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "plain"));
    await waitFor(() => expect(italic).not.toHaveClass("active"));
  });

  it("syncs italic state when moving from plain text to italic text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain styled",
        html: "Plain <em>styled</em>"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const italic = screen.getByRole("button", { name: "Italic" });
    act(() => placeCursorAfterEditorText(editor, "Plain"));
    await waitFor(() => expect(italic).not.toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "styled"));
    await waitFor(() => expect(italic).toHaveClass("active"));
  });

  it("syncs bold state when moving from bold text to plain text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Styled plain",
        html: "<strong>Styled</strong> plain"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const bold = screen.getByRole("button", { name: "Bold" });
    act(() => placeCursorAfterEditorText(editor, "Styled"));
    await waitFor(() => expect(bold).toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "plain"));
    await waitFor(() => expect(bold).not.toHaveClass("active"));
  });

  it("syncs underline state when moving from underlined text to plain text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Styled plain",
        html: "<u>Styled</u> plain"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const underline = screen.getByRole("button", { name: "Underline" });
    act(() => placeCursorAfterEditorText(editor, "Styled"));
    await waitFor(() => expect(underline).toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "plain"));
    await waitFor(() => expect(underline).not.toHaveClass("active"));
  });

  it.each([
    ["bold", "Bold", "Plain <strong>styled</strong>"],
    ["underline", "Underline", "Plain <u>styled</u>"]
  ])("syncs %s state when moving from plain text to styled text", async (_format, buttonName, html) => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Plain styled", html }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const formatButton = screen.getByRole("button", { name: buttonName });
    act(() => placeCursorAfterEditorText(editor, "Plain"));
    await waitFor(() => expect(formatButton).not.toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "styled"));
    await waitFor(() => expect(formatButton).toHaveClass("active"));
  });

  it.each([
    ["bold", "Bold", "Plain <strong>marked</strong>", "strong"],
    ["italic", "Italic", "Plain <em>marked</em>", "em"],
    ["underline", "Underline", "Plain <u>marked</u>", "u"]
  ])("applies %s across a mixed selection when the toolbar state is inactive", async (_format, buttonName, html, tagName) => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Plain marked", html }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const formatButton = screen.getByRole("button", { name: buttonName });
    selectEditorTextRange(editor, "Plain ", "marked");
    await waitFor(() => expect(formatButton).not.toHaveClass("active"));

    fireEvent.click(formatButton);

    await waitFor(() => expect(editor.querySelector(tagName)).toHaveTextContent("Plain marked"));
  });

  it.each([
    ["bold", "Bold", "<strong>Marked</strong> plain", "strong"],
    ["italic", "Italic", "<em>Marked</em> plain", "em"],
    ["underline", "Underline", "<u>Marked</u> plain", "u"]
  ])("removes %s across a mixed selection when the toolbar state is active", async (_format, buttonName, html, tagName) => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Marked plain", html }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const formatButton = screen.getByRole("button", { name: buttonName });
    selectEditorTextRange(editor, "Marked", " plain");
    await waitFor(() => expect(formatButton).toHaveClass("active"));

    fireEvent.click(formatButton);

    await waitFor(() => expect(editor.querySelector(tagName)).toBeNull());
    expect(editor).toHaveTextContent("Marked plain");
  });

  it("keeps rapid consecutive inline format toolbar actions as separate history steps", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "Opening line");
      fireEvent.click(screen.getByRole("button", { name: "Bold" }));
      fireEvent.click(screen.getByRole("button", { name: "Italic" }));

      await waitFor(() => {
        expect(editor.querySelector("strong")).toHaveTextContent("Opening line");
        expect(editor.querySelector("em")).toHaveTextContent("Opening line");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));

      await waitFor(() => {
        expect(editor.querySelector("strong")).toHaveTextContent("Opening line");
        expect(editor.querySelector("em")).toBeNull();
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));

      await waitFor(() => {
        expect(editor.querySelector("strong")).toHaveTextContent("Opening line");
        expect(editor.querySelector("em")).toHaveTextContent("Opening line");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    ["bold", "button", "Bold", null],
    ["font size", "select", "Font size", "12pt"]
  ] as const)("keeps typing before and after a cursor %s change in separate history steps", async (_label, control, name, value) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "", html: "" }];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      act(() => {
        activeEditor!.commands.insertContent("plain");
      });
      await waitFor(() => expect(editor).toHaveTextContent("plain"));

      if (control === "button") {
        fireEvent.click(screen.getByRole("button", { name }));
      } else {
        fireEvent.change(screen.getByLabelText(name), { target: { value } });
      }
      act(() => {
        activeEditor!.commands.insertContent("styled");
      });
      await waitFor(() => {
        expect(editor).toHaveTextContent("plainstyled");
        if (control === "button") expect(editor.querySelector("strong")).toHaveTextContent("styled");
        else expect(editor.querySelector('[style*="font-size: 12pt"]')).toHaveTextContent("styled");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor).toHaveTextContent("plain"));

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor).toHaveTextContent("plainstyled"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("steps font size up and down from toolbar buttons", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "Opening line");

    fireEvent.click(screen.getByRole("button", { name: "Larger text" }));
    await waitFor(() => expect(editorHtml(editor)).toContain("font-size: 12pt"));
    expect(screen.getByLabelText("Font size")).toHaveValue("12pt");

    fireEvent.click(screen.getByRole("button", { name: "Smaller text" }));
    await waitFor(() => {
      expect(editorHtml(editor)).not.toContain("font-size");
      expect(screen.getByLabelText("Font size")).toHaveValue("11pt");
    });
  });

  it("steps relative pasted font sizes using their point equivalent", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Scaled text", html: '<span style="font-size: 1.5em">Scaled text</span>' }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "Scaled text");
    await waitFor(() => expect(screen.getByLabelText("Font size")).toHaveValue("1.5em"));

    fireEvent.click(screen.getByRole("button", { name: "Larger text" }));

    await waitFor(() => {
      expect(editorHtml(editor)).toContain("font-size: 18pt");
      expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
    });
  });

  it("normalizes named pasted highlight colors into the toolbar color input", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Named highlight",
        html: '<span style="background-color: gold">Named highlight</span>'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "Named highlight");

    await waitFor(() => expect(screen.getByLabelText("Highlight color")).toHaveValue("#ffd700"));
  });

  it("tracks rich text controls from the plain start of a mixed selection", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain styled",
        html: 'Plain <span style="font-family: Arial; font-size: 18pt; color: #123456; background-color: #00ff00">styled</span>'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "styled");

    await waitFor(() => {
      expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
      expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
      expect(screen.getByLabelText("Text color")).toHaveValue("#123456");
      expect(screen.getByLabelText("Highlight color")).toHaveValue("#00ff00");
    });

    selectEditorTextRange(editor, "Plain ", "styled");

    await waitFor(() => {
      expect(screen.getByLabelText("Font family")).toHaveValue("Noto Serif");
      expect(screen.getByLabelText("Font size")).toHaveValue("11pt");
      expect(screen.getByLabelText("Text color")).toHaveValue("#111111");
      expect(screen.getByLabelText("Highlight color")).toHaveValue("#fff2a8");
    });

    fireEvent.click(screen.getByRole("button", { name: "Larger text" }));

    await waitFor(() => {
      const spans = [...editor.querySelectorAll("span")];
      const plain = spans.find((span) => span.textContent === "Plain ");
      const styled = spans.find((span) => span.textContent === "styled");
      expect(plain?.style.fontSize).toBe("12pt");
      expect(plain?.style.fontFamily).toBe("");
      expect(plain?.style.color).toBe("");
      expect(plain?.style.backgroundColor).toBe("");
      expect(styled?.style.fontSize).toBe("12pt");
      expect(styled?.style.fontFamily).toBe("Arial");
      expect(styled?.style.color).not.toBe("");
      expect(styled?.style.backgroundColor).not.toBe("");
      expect(editorHtml(editor)).not.toContain("font-size: 18pt");
    });

    fireEvent.change(screen.getByLabelText("Font family"), { target: { value: "Georgia" } });

    await waitFor(() => {
      const spans = [...editor.querySelectorAll("span")];
      const plain = spans.find((span) => span.textContent === "Plain ");
      const styled = spans.find((span) => span.textContent === "styled");
      expect(plain?.style.fontFamily).toBe("Georgia");
      expect(plain?.style.fontSize).toBe("12pt");
      expect(plain?.style.color).toBe("");
      expect(plain?.style.backgroundColor).toBe("");
      expect(styled?.style.fontFamily).toBe("Georgia");
      expect(styled?.style.fontSize).toBe("12pt");
      expect(styled?.style.color).not.toBe("");
      expect(styled?.style.backgroundColor).not.toBe("");
    });
  });

  it("tracks rich text controls from the styled start of a mixed selection", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Styled plain",
        html: '<span style="font-family: Arial; font-size: 18pt; color: #123456; background-color: #00ff00">Styled</span> plain'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorTextRange(editor, "Styled", " plain");

    await waitFor(() => {
      expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
      expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
      expect(screen.getByLabelText("Text color")).toHaveValue("#123456");
      expect(screen.getByLabelText("Highlight color")).toHaveValue("#00ff00");
    });
  });

  it("tracks rich text controls when the cursor sits at the end of styled text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Styled plain",
        html: '<span style="font-family: Arial; font-size: 18pt; color: #123456; background-color: #00ff00">Styled</span> plain'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    placeCursorAfterEditorText(editor, "Styled");

    await waitFor(() => {
      expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
      expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
      expect(screen.getByLabelText("Text color")).toHaveValue("#123456");
      expect(screen.getByLabelText("Highlight color")).toHaveValue("#00ff00");
    });
  });

  it("syncs rich text controls after moving the cursor", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Styled plain",
        html: '<span style="font-family: Arial; font-size: 18pt; color: #123456; background-color: #00ff00">Styled</span> plain'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    act(() => placeCursorAfterEditorText(editor, "Styled"));

    await waitFor(() => {
      expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
      expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
      expect(screen.getByLabelText("Text color")).toHaveValue("#123456");
      expect(screen.getByLabelText("Highlight color")).toHaveValue("#00ff00");
    });

    act(() => placeCursorAfterEditorText(editor, "plain"));

    await waitFor(() => {
      expect(screen.getByLabelText("Font family")).toHaveValue("Noto Serif");
      expect(screen.getByLabelText("Font size")).toHaveValue("11pt");
      expect(screen.getByLabelText("Text color")).toHaveValue("#111111");
      expect(screen.getByLabelText("Highlight color")).toHaveValue("#fff2a8");
    });
  });

  it("syncs rich text controls when moving from plain text to styled text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain styled",
        html: 'Plain <span style="font-family: Arial; font-size: 18pt; color: #123456; background-color: #00ff00">styled</span>'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    act(() => placeCursorAfterEditorText(editor, "Plain"));

    await waitFor(() => {
      expect(screen.getByLabelText("Font family")).toHaveValue("Noto Serif");
      expect(screen.getByLabelText("Font size")).toHaveValue("11pt");
      expect(screen.getByLabelText("Text color")).toHaveValue("#111111");
      expect(screen.getByLabelText("Highlight color")).toHaveValue("#fff2a8");
    });

    act(() => placeCursorAfterEditorText(editor, "styled"));

    await waitFor(() => {
      expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
      expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
      expect(screen.getByLabelText("Text color")).toHaveValue("#123456");
      expect(screen.getByLabelText("Highlight color")).toHaveValue("#00ff00");
    });
  });

  it("tracks rich text controls from the anchor of a backward mixed selection", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain styled",
        html: 'Plain <span style="font-family: Arial; font-size: 18pt; color: #123456; background-color: #00ff00">styled</span>'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorTextRangeBackward(editor, "Plain ", "styled");

    await waitFor(() => {
      expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
      expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
      expect(screen.getByLabelText("Text color")).toHaveValue("#123456");
      expect(screen.getByLabelText("Highlight color")).toHaveValue("#00ff00");
    });
  });

  it("keeps rapid rich text control changes as separate history steps", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "Opening line");
      fireEvent.change(screen.getByLabelText("Font family"), { target: { value: "Arial" } });
      fireEvent.change(screen.getByLabelText("Font size"), { target: { value: "18pt" } });
      fireEvent.change(screen.getByLabelText("Text color"), { target: { value: "#123456" } });
      fireEvent.change(screen.getByLabelText("Highlight color"), { target: { value: "#00ff00" } });

      await waitFor(() => {
        expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
        expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
        expect(screen.getByLabelText("Text color")).toHaveValue("#123456");
        expect(screen.getByLabelText("Highlight color")).toHaveValue("#00ff00");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
        expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
        expect(screen.getByLabelText("Text color")).toHaveValue("#123456");
        expect(screen.getByLabelText("Highlight color")).toHaveValue("#fff2a8");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
        expect(screen.getByLabelText("Font size")).toHaveValue("18pt");
        expect(screen.getByLabelText("Text color")).toHaveValue("#111111");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
        expect(screen.getByLabelText("Font size")).toHaveValue("11pt");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(screen.getByLabelText("Font family")).toHaveValue("Noto Serif"));

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => {
        expect(screen.getByLabelText("Font family")).toHaveValue("Arial");
        expect(screen.getByLabelText("Font size")).toHaveValue("11pt");
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(screen.getByLabelText("Font size")).toHaveValue("18pt"));

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(screen.getByLabelText("Text color")).toHaveValue("#123456"));

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(screen.getByLabelText("Highlight color")).toHaveValue("#00ff00"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("clears rich inline and paragraph formatting from the selected text", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "Opening line");

      fireEvent.click(screen.getByRole("button", { name: "Bold" }));
      fireEvent.change(screen.getByLabelText("Font size"), { target: { value: "30pt" } });
      fireEvent.change(screen.getByLabelText("Text color"), { target: { value: "#c1121f" } });
      fireEvent.change(screen.getByLabelText("Highlight color"), { target: { value: "#fff2a8" } });
      fireEvent.click(screen.getByRole("button", { name: "Align center" }));
      fireEvent.change(screen.getByLabelText("Line spacing"), { target: { value: "1.75" } });
      fireEvent.click(screen.getByRole("button", { name: "Indent" }));

      await waitFor(() => {
        const formatted = editorHtml(editor);
        expect(formatted).toContain("<strong>");
        expect(formatted).toContain("font-size: 30pt");
        expect(formatted).toContain("text-align: center");
        expect(formatted).toContain("line-height: 1.75");
        expect(formatted).toContain("text-indent: 2em");
      });

      fireEvent.click(screen.getByRole("button", { name: "Clear formatting" }));

      await waitFor(() => {
        const cleared = editorHtml(editor);
        expect(cleared).not.toContain("<strong>");
        expect(cleared).not.toContain("font-size");
        expect(cleared).not.toContain("color:");
        expect(cleared).not.toContain("background-color");
        expect(cleared).not.toContain("text-align");
        expect(cleared).not.toContain("line-height");
        expect(cleared).not.toContain("text-indent");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("offers clear formatting only when structural containers contain removable formatting", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "heading", level: 2, text: "Section heading", html: "Section heading" },
      {
        id: "body-2",
        type: "ordered-list",
        items: ["Plain item", "Bold item"],
        htmlItems: ["Plain item", "<strong>Bold item</strong>"]
      },
      { id: "body-3", type: "blockquote", text: "Plain quote", html: "Plain quote" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const clearFormatting = screen.getByRole("button", { name: "Clear formatting" });

    selectEditorText(editor, "Section heading");
    await waitFor(() => expect(clearFormatting).not.toBeDisabled());

    selectEditorText(editor, "Plain item");
    await waitFor(() => expect(clearFormatting).toBeDisabled());

    selectEditorText(editor, "Bold item");
    await waitFor(() => expect(clearFormatting).not.toBeDisabled());

    selectEditorText(editor, "Section heading");
    await waitFor(() => expect(clearFormatting).not.toBeDisabled());

    selectEditorText(editor, "Plain quote");
    await waitFor(() => expect(clearFormatting).toBeDisabled());
  });

  it("offers clear formatting when the cursor sits at the start of styled text", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain styled",
        html: "Plain <em>styled</em>"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "Plain ");

      await waitFor(() => expect(screen.getByRole("button", { name: "Clear formatting" })).not.toBeDisabled());
      fireEvent.click(screen.getByRole("button", { name: "Clear formatting" }));

      await waitFor(() => {
        expect(editor.querySelector("em")).toBeNull();
        expect(editor).toHaveTextContent("Plain styled");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("offers clear formatting when the cursor sits at the end of styled text", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Styled plain",
        html: "<em>Styled</em> plain"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "Styled");

      await waitFor(() => expect(screen.getByRole("button", { name: "Clear formatting" })).not.toBeDisabled());
      fireEvent.click(screen.getByRole("button", { name: "Clear formatting" }));

      await waitFor(() => {
        expect(editor.querySelector("em")).toBeNull();
        expect(editor).toHaveTextContent("Styled plain");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs clear formatting availability after moving the cursor", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Styled plain",
        html: "<em>Styled</em> plain"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const clearFormatting = screen.getByRole("button", { name: "Clear formatting" });

      act(() => placeCursorAfterEditorText(editor, "Styled"));
      await waitFor(() => expect(clearFormatting).not.toBeDisabled());

      act(() => placeCursorAfterEditorText(editor, "plain"));
      await waitFor(() => expect(clearFormatting).toBeDisabled());
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs clear formatting availability when moving from plain text to styled text", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain styled",
        html: "Plain <em>styled</em>"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const clearFormatting = screen.getByRole("button", { name: "Clear formatting" });

      act(() => placeCursorAfterEditorText(editor, "Plain"));
      await waitFor(() => expect(clearFormatting).toBeDisabled());

      act(() => placeCursorAfterEditorText(editor, "styled"));
      await waitFor(() => expect(clearFormatting).not.toBeDisabled());
    } finally {
      restoreEditorGeometry();
    }
  });

  it("clears heading and paragraph formatting at an empty cursor", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "heading",
        level: 2,
        text: "Styled heading",
        html: "Styled heading",
        textAlign: "center",
        lineHeight: "1.75"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "Styled heading");
      const clearFormatting = screen.getByRole("button", { name: "Clear formatting" });
      await waitFor(() => expect(clearFormatting).not.toBeDisabled());

      fireEvent.click(clearFormatting);

      await waitFor(() => {
        expect(editor.querySelector("h2")).toBeNull();
        expect(editor.querySelector("p")).toHaveTextContent("Styled heading");
        expect(editorHtml(editor)).not.toContain("text-align");
        expect(editorHtml(editor)).not.toContain("line-height");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(editor.querySelector("h2")).toHaveTextContent("Styled heading");
        expect(editorHtml(editor)).toContain("text-align: center");
        expect(editorHtml(editor)).toContain("line-height: 1.75");
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("p")).toHaveTextContent("Styled heading"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each(["selected title", "title cursor"])(
    "preserves a written note title while clearing its inline formatting from a %s",
    async (clearMode) => {
      const restoreEditorGeometry = stubEditorGeometry();
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "note-1",
          type: "written-note",
          title: "Author Note",
          text: "Body text",
          html: "<p>Body text</p>"
        }
      ];
      seedBook(book);

      try {
        render(<App />);
        openEditorFromShelf();

        const editor = await screen.findByLabelText("Chapter editor");
        const clearFormatting = screen.getByRole("button", { name: "Clear formatting" });
        selectEditorText(editor, "Author Note");
        await waitFor(() => expect(clearFormatting).toBeDisabled());

        fireEvent.click(screen.getByRole("button", { name: "Bold" }));
        await waitFor(() => {
          expect(editor.querySelector("h3 strong")).toHaveTextContent("Author Note");
          expect(clearFormatting).not.toBeDisabled();
        });
        if (clearMode === "title cursor") act(() => placeCursorAfterEditorText(editor, "Author Note"));

        fireEvent.click(clearFormatting);
        await waitFor(() => {
          expect(editor.querySelector(".written-note-node h3")).toHaveTextContent("Author Note");
          expect(editor.querySelector(".written-note-node h3 strong")).toBeNull();
          expect(clearFormatting).toBeDisabled();
        });

        fireEvent.click(screen.getByRole("button", { name: "Undo" }));
        await waitFor(() => {
          expect(editor.querySelector(".written-note-node h3 strong")).toHaveTextContent("Author Note");
          expect(clearFormatting).not.toBeDisabled();
        });

        fireEvent.click(screen.getByRole("button", { name: "Redo" }));
        await waitFor(() => {
          expect(editor.querySelector(".written-note-node h3")).toHaveTextContent("Author Note");
          expect(editor.querySelector(".written-note-node h3 strong")).toBeNull();
          expect(clearFormatting).toBeDisabled();
        });
      } finally {
        restoreEditorGeometry();
      }
    }
  );

  it("keeps rapid clear formatting separate from the preceding format action", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const clearFormatting = screen.getByRole("button", { name: "Clear formatting" });
      selectEditorText(editor, "Opening line");

      fireEvent.click(screen.getByRole("button", { name: "Bold" }));
      await waitFor(() => expect(clearFormatting).not.toBeDisabled());
      fireEvent.click(clearFormatting);
      await waitFor(() => expect(editor.querySelector("strong")).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("strong")).toHaveTextContent("Opening line"));

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("strong")).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("strong")).toHaveTextContent("Opening line"));

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("strong")).toBeNull());
    } finally {
      restoreEditorGeometry();
    }
  });

  it("clears formatting across multiple selected blocks", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "heading",
        level: 2,
        text: "Styled heading",
        html: '<span style="font-size: 30pt; color: #c1121f"><strong>Styled heading</strong></span>'
      },
      {
        id: "body-2",
        type: "paragraph",
        text: "Indented paragraph",
        html: '<em><span style="background-color: #fff2a8">Indented paragraph</span></em>',
        firstLineIndent: 2,
        lineHeight: "1.75",
        textAlign: "right"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorTextRange(editor, "Styled", "paragraph");

      await waitFor(() => expect(screen.getByRole("button", { name: "Clear formatting" })).not.toBeDisabled());
      fireEvent.click(screen.getByRole("button", { name: "Clear formatting" }));

      await waitFor(() => {
        const cleared = editorHtml(editor);
        expect(cleared).toContain("Styled heading");
        expect(cleared).toContain("Indented paragraph");
        expect(cleared).not.toContain("<h2");
        expect(cleared).not.toContain("<strong>");
        expect(cleared).not.toContain("<em>");
        expect(cleared).not.toContain("font-size");
        expect(cleared).not.toContain("color:");
        expect(cleared).not.toContain("background-color");
        expect(cleared).not.toContain("text-align");
        expect(cleared).not.toContain("line-height");
        expect(cleared).not.toContain("text-indent");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("clears a heading after a selected list while preserving the list container", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "ordered-list", items: ["List opening"], htmlItems: ["List opening"] },
      { id: "body-2", type: "heading", level: 2, text: "Heading ending", html: "<strong>Heading ending</strong>" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorTextRange(editor, "List opening", "Heading ending");
      const clearFormatting = screen.getByRole("button", { name: "Clear formatting" });
      await waitFor(() => expect(clearFormatting).not.toBeDisabled());
      fireEvent.click(clearFormatting);

      await waitFor(() => {
        expect(editor.querySelector("ol")).toHaveTextContent("List opening");
        expect(editor.querySelector("h2")).toBeNull();
        expect(editor.querySelector("strong")).toBeNull();
        expect(editor).toHaveTextContent("Heading ending");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(editor.querySelector("ol")).toHaveTextContent("List opening");
        expect(editor.querySelector("h2")).toHaveTextContent("Heading ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("clears inline formatting without unwrapping a selected list or block quote", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "unordered-list", items: ["Styled list"], htmlItems: ["<strong>Styled list</strong>"] },
      { id: "body-2", type: "blockquote", text: "Styled quote", html: "<em>Styled quote</em>" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "Styled list");
      fireEvent.click(screen.getByRole("button", { name: "Clear formatting" }));
      await waitFor(() => {
        expect(editor.querySelector("ul")).toHaveTextContent("Styled list");
        expect(editor.querySelector("strong")).toBeNull();
      });

      selectEditorText(editor, "Styled quote");
      fireEvent.click(screen.getByRole("button", { name: "Clear formatting" }));
      await waitFor(() => {
        expect(editor.querySelector("blockquote")).toHaveTextContent("Styled quote");
        expect(editor.querySelector("em")).toBeNull();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    ["forward", selectEditorTextRange],
    ["backward", selectEditorTextRangeBackward]
  ])("clears outside headings while preserving container headings in a %s selection", async (_direction, selectRange) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      act(() => activeEditor!.commands.setContent("<h2>Outside</h2><blockquote><h2>Inside</h2></blockquote>"));
      selectRange(editor, "Outside", "Inside");
      fireEvent.click(screen.getByRole("button", { name: "Clear formatting" }));

      await waitFor(() => {
        expect(Array.from(editor.children).some((node) => node.tagName === "H2" && node.textContent === "Outside")).toBe(false);
        expect(editor.querySelector("blockquote h2")).toHaveTextContent("Inside");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("disables clear formatting when a selection crosses into a Written Note", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "source-1", type: "heading", level: 2, text: "Styled opening", html: "<strong>Styled opening</strong>" },
      { id: "note-1", type: "written-note", title: "Mara", text: "Note ending", html: "<p>Note ending</p>" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    act(() => selectEditorTextRange(editor, "Styled opening", "Note ending"));

    await waitFor(() => expect(screen.getByRole("button", { name: "Clear formatting" })).toBeDisabled());
  });

  it("format painter can apply plain formatting over styled text", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Plain Styled", html: "Plain Styled" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      await act(async () => {
        selectEditorText(editor, "Styled");
        fireEvent.click(screen.getByRole("button", { name: "Bold" }));
        fireEvent.change(screen.getByLabelText("Font size"), { target: { value: "30pt" } });
      });

      await waitFor(() => {
        const formatted = editorHtml(editor);
        expect(formatted).toContain("<strong>");
        expect(formatted).toContain("font-size: 30pt");
      });

      await act(async () => {
        selectEditorText(editor, "Plain");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toHaveClass("active"));
      expect(await screen.findByText("Format copied.")).toBeInTheDocument();

      await act(async () => {
        selectEditorText(editor, "Styled");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).not.toHaveClass("active"));
      expect(await screen.findByText("Format applied.")).toBeInTheDocument();

      await waitFor(() => {
        const painted = editorHtml(editor);
        expect(painted).not.toContain("<strong>");
        expect(painted).not.toContain("font-size");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        const restored = editorHtml(editor);
        expect(restored).toContain("<strong>");
        expect(restored).toContain("font-size: 30pt");
        expect(screen.queryByText("Format applied.")).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => {
        const repainted = editorHtml(editor);
        expect(repainted).not.toContain("<strong>");
        expect(repainted).not.toContain("font-size");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("does not create history when the format painter target already matches", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "source-1", type: "paragraph", text: "Plain source", html: "Plain source" },
      { id: "target-1", type: "paragraph", text: "Plain target", html: "Plain target" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(undo).toBeDisabled();

    act(() => selectEditorText(editor, "Plain source"));
    fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toHaveClass("active"));

    act(() => selectEditorText(editor, "Plain target"));
    fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).not.toHaveClass("active"));
    expect(undo).toBeDisabled();
  });

  it("keeps format painting separate from immediately preceding typing", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "source-1", type: "paragraph", text: "Bold source", html: "<strong>Bold source</strong>" },
      { id: "target-1", type: "paragraph", text: "Plain target", html: "Plain target" }
    ];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "Bold source");
      fireEvent.click(screen.getByRole("button", { name: "Format painter" }));

      placeCursorAfterEditorText(editor, "Plain target");
      act(() => activeEditor!.commands.insertContent(" typed"));
      selectEditorText(editor, "Plain target typed");
      fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      await waitFor(() =>
        expect(Array.from(editor.querySelectorAll("strong")).some((node) => node.textContent === "Plain target typed")).toBe(true)
      );

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(editor).toHaveTextContent("Plain target typed");
        expect(Array.from(editor.querySelectorAll("strong")).some((node) => node.textContent === "Plain target typed")).toBe(false);
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps cursor-only format painting when stored marks change", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "source-1", type: "paragraph", text: "Bold source", html: "<strong>Bold source</strong>" },
      { id: "target-1", type: "paragraph", text: "Plain target", html: "Plain target" }
    ];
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
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editor = await screen.findByLabelText("Chapter editor");
    expect(activeEditor).not.toBeNull();
    act(() => selectEditorText(editor, "Bold source"));
    fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "Plain target"));
    fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
    await waitFor(() => expect(activeEditor!.state.schema.marks.bold.isInSet(activeEditor!.state.storedMarks ?? [])).toBeTruthy());
    await waitFor(() => expect(screen.getByRole("button", { name: "Bold" })).toHaveClass("active"));
  });

  it("disables copied format application across a Verse boundary", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "source-1", type: "heading", level: 2, text: "Heading source", html: "<em>Heading source</em>" },
      { id: "plain-1", type: "paragraph", text: "Plain target", html: "Plain target" },
      { id: "verse-1", type: "verse", text: "Verse ending", html: "<p>Verse ending</p>" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    act(() => selectEditorText(editor, "Heading source"));
    fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toHaveClass("active"));

    act(() => selectEditorTextRange(editor, "Plain target", "Verse ending"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toBeDisabled());
  });

  it.each([
    ["forward", selectEditorTextRange],
    ["backward", selectEditorTextRangeBackward]
  ])("disables heading format application when a %s selection crosses into a list", async (_direction, selectRange) => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "source-1", type: "heading", level: 2, text: "Heading source", html: "<em>Heading source</em>" },
      { id: "plain-1", type: "paragraph", text: "Plain target", html: "Plain target" },
      { id: "list-1", type: "ordered-list", items: ["Listed ending"], htmlItems: ["Listed ending"] }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    act(() => selectEditorText(editor, "Heading source"));
    fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toHaveClass("active"));

    act(() => selectRange(editor, "Plain target", "Listed ending"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toBeDisabled());
  });

  it("keeps inline format application available inside one list", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "source-1", type: "paragraph", text: "Bold source", html: "<strong>Bold source</strong>" },
      { id: "list-1", type: "unordered-list", items: ["List target"], htmlItems: ["List target"] }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    act(() => selectEditorText(editor, "Bold source"));
    fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toHaveClass("active"));

    act(() => selectEditorText(editor, "List target"));
    const formatPainter = screen.getByRole("button", { name: "Format painter" });
    expect(formatPainter).not.toBeDisabled();
    fireEvent.click(formatPainter);
    await waitFor(() => expect(editor.querySelector("ul li p strong")).toHaveTextContent("List target"));
  });

  it("keeps a written note title heading when applying plain format", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "source-1", type: "paragraph", text: "Plain source", html: "Plain source" },
      { id: "note-1", type: "written-note", title: "Author Note", text: "Body text", html: "<p>Body text</p>" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "Author Note");
      fireEvent.click(screen.getByRole("button", { name: "Bold" }));
      await waitFor(() => expect(editor.querySelector(".written-note-node h3 strong")).toHaveTextContent("Author Note"));

      selectEditorText(editor, "Plain source");
      fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toHaveClass("active"));

      selectEditorText(editor, "Author Note");
      fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      await waitFor(() => {
        expect(editor.querySelector(".written-note-node h3")).toHaveTextContent("Author Note");
        expect(editor.querySelector(".written-note-node h3 strong")).toBeNull();
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector(".written-note-node h3 strong")).toHaveTextContent("Author Note"));

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => {
        expect(editor.querySelector(".written-note-node h3")).toHaveTextContent("Author Note");
        expect(editor.querySelector(".written-note-node h3 strong")).toBeNull();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps a verse line as a paragraph when applying heading format", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "source-1",
        type: "heading",
        level: 2,
        text: "Heading source",
        html: "<em>Heading source</em>",
        textAlign: "center",
        lineHeight: "1.75"
      },
      { id: "verse-1", type: "verse", text: "Verse target", html: "<p>Verse target</p>" }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "Heading source");
      fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Format painter" })).toHaveClass("active"));

      selectEditorText(editor, "Verse target");
      fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      await waitFor(() => {
        const verseLine = editor.querySelector(".verse-node p");
        expect(verseLine).toHaveTextContent("Verse target");
        expect(verseLine?.querySelector("em")).toHaveTextContent("Verse target");
        expect(verseLine).toHaveStyle({ textAlign: "center", lineHeight: "1.75" });
        expect(editor.querySelector(".verse-node h2")).toBeNull();
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        const verseLine = editor.querySelector(".verse-node p");
        expect(verseLine).toHaveTextContent("Verse target");
        expect(verseLine?.querySelector("em")).toBeNull();
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => {
        expect(editor.querySelector(".verse-node p em")).toHaveTextContent("Verse target");
        expect(editor.querySelector(".verse-node h2")).toBeNull();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("format painter applies heading block formatting", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Source Target", html: "Source Target" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      await act(async () => {
        selectEditorText(editor, "Source");
        fireEvent.change(screen.getByLabelText("Paragraph style"), { target: { value: "h3" } });
        fireEvent.click(screen.getByRole("button", { name: "Italic" }));
        fireEvent.change(screen.getByLabelText("Font family"), { target: { value: "Georgia" } });
        fireEvent.click(screen.getByRole("button", { name: "Align center" }));
        fireEvent.change(screen.getByLabelText("Line spacing"), { target: { value: "1.75" } });
        fireEvent.change(screen.getByLabelText("Text color"), { target: { value: "#c1121f" } });
        fireEvent.change(screen.getByLabelText("Highlight color"), { target: { value: "#22cc88" } });
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });

      await act(async () => {
        selectEditorText(editor, "Target");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });

      await waitFor(() => {
        const painted = editorHtml(editor);
        expect(painted).toContain("<h3");
        expect(painted).toContain("Target");
        expect(painted).toContain("<em>");
        expect(painted).toContain("font-family: Georgia");
        expect(painted).toContain("text-align: center");
        expect(painted).toContain("line-height: 1.75");
        expect(painted).toContain("color: rgb(193, 18, 31)");
        expect(painted).toContain("background-color: rgb(34, 204, 136)");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("format painter copies inline formatting from the start of a mixed source selection", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Bold source plain target",
        html: "<strong>Bold source</strong> plain target"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      await act(async () => {
        selectEditorTextRange(editor, "Bold source", "plain");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });

      await act(async () => {
        selectEditorText(editor, "target");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });

      await waitFor(() => {
        const painted = editorHtml(editor);
        expect(painted).toContain("<strong>target</strong>");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("format painter ignores later inline formatting in a mixed source selection", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain source Bold later target",
        html: 'Plain source <strong>Bold later</strong> <strong><span style="font-size: 30px">target</span></strong>'
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      await act(async () => {
        selectEditorTextRange(editor, "Plain source", "Bold");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });

      await act(async () => {
        selectEditorText(editor, "target");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });

      await waitFor(() => {
        const painted = editorHtml(editor);
        expect(painted).toContain("target");
        expect(painted).not.toContain("<strong>target</strong>");
        expect(painted).not.toContain("font-size: 30px");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("format painter copies inline formatting from the anchor of a backward source selection", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain source Bold anchor target",
        html: 'Plain source <strong><span style="color: #c1121f">Bold anchor</span></strong> target'
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      await act(async () => {
        selectEditorTextRangeBackward(editor, "Plain source", "Bold anchor");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });

      await act(async () => {
        selectEditorText(editor, "target");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });

      await waitFor(() => {
        const target = [...editor.querySelectorAll("span")].find((span) => span.textContent === "target");
        expect(target?.style.color).toBe("rgb(193, 18, 31)");
        expect(target?.closest("strong")).not.toBeNull();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("applies format painter at the saved editor selection after toolbar focus changes", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Bold source plain target tail",
        html: "<strong>Bold source</strong> plain target tail"
      }
    ];
    let activeEditor: Editor | null = null;
    seedBook(book);

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();

      await act(async () => {
        selectEditorText(editor, "Bold source");
        fireEvent.click(screen.getByRole("button", { name: "Format painter" }));
      });

      const formatPainter = screen.getByRole("button", { name: "Format painter" });
      await waitFor(() => expect(formatPainter).toHaveClass("active"));

      selectEditorText(editor, "target");
      formatPainter.focus();
      act(() => {
        const docEnd = activeEditor!.state.doc.content.size;
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(TextSelection.near(activeEditor!.state.doc.resolve(docEnd), -1)));
      });
      fireEvent.click(formatPainter);

      await waitFor(() => {
        expect(editorHtml(editor)).toContain("<strong>target</strong>");
        expect(editor).toHaveTextContent("Bold source plain target tail");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("opens link removal from the linked start of a mixed selection", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Linked opening plain ending",
        html: '<a href="https://old.example">Linked opening</a> plain ending'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const insertLink = screen.getByRole("button", { name: "Insert link" });
    selectEditorTextRange(editor, "Linked opening", " plain ending");

    await waitFor(() => expect(insertLink).toHaveClass("active"));
    fireEvent.click(insertLink);

    expect(await screen.findByLabelText("Link URL")).toHaveValue("https://old.example");
    const removeLink = screen.getByRole("button", { name: "Remove link" });
    expect(removeLink).not.toBeDisabled();
    fireEvent.click(removeLink);

    await waitFor(() => {
      expect(editor.querySelector("a")).toBeNull();
      expect(editor).toHaveTextContent("Linked opening plain ending");
    });
  });

  it("opens link removal when the cursor sits at the end of linked text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Linked plain",
        html: '<a href="https://old.example">Linked</a> plain'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const insertLink = screen.getByRole("button", { name: "Insert link" });
    placeCursorAfterEditorText(editor, "Linked");

    await waitFor(() => expect(insertLink).toHaveClass("active"));
    fireEvent.click(insertLink);

    expect(await screen.findByLabelText("Link URL")).toHaveValue("https://old.example");
    const removeLink = screen.getByRole("button", { name: "Remove link" });
    expect(removeLink).not.toBeDisabled();
    fireEvent.click(removeLink);

    await waitFor(() => {
      expect(editor.querySelector("a")).toBeNull();
      expect(editor).toHaveTextContent("Linked plain");
    });
  });

  it("syncs link toolbar state after moving the cursor", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Linked plain",
        html: '<a href="https://old.example">Linked</a> plain'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const insertLink = screen.getByRole("button", { name: "Insert link" });

    act(() => placeCursorAfterEditorText(editor, "Linked"));
    await waitFor(() => expect(insertLink).toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "plain"));
    await waitFor(() => expect(insertLink).not.toHaveClass("active"));
  });

  it("syncs link toolbar state when moving from plain text to linked text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain linked",
        html: 'Plain <a href="https://old.example">linked</a>'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const insertLink = screen.getByRole("button", { name: "Insert link" });

    act(() => placeCursorAfterEditorText(editor, "Plain"));
    await waitFor(() => expect(insertLink).not.toHaveClass("active"));

    act(() => placeCursorAfterEditorText(editor, "linked"));
    await waitFor(() => expect(insertLink).toHaveClass("active"));
  });

  it("updates only the first link when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Linked opening plain ending",
        html: '<a href="https://old.example">Linked opening</a> plain ending'
      },
      {
        id: "body-2",
        type: "paragraph",
        text: "Second paragraph",
        html: "Second paragraph"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const insertLink = screen.getByRole("button", { name: "Insert link" });
      placeCursorAfterEditorText(editor, "Second paragraph");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => expect(insertLink).toHaveClass("active"));
      fireEvent.click(insertLink);

      const linkUrl = await screen.findByLabelText("Link URL");
      expect(linkUrl).toHaveValue("https://old.example");
      fireEvent.change(linkUrl, { target: { value: "https://new.example" } });
      fireEvent.click(screen.getByRole("button", { name: "Apply link" }));

      await waitFor(() => {
        const links = editor.querySelectorAll("a");
        expect(links).toHaveLength(1);
        expect(links[0]).toHaveAttribute("href", "https://new.example");
        expect(links[0]).toHaveTextContent("Linked opening");
        expect(editor).toHaveTextContent("plain ending");
        expect(editor).toHaveTextContent("Second paragraph");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("applies a link edit to an explicitly expanded text selection", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Alpha beta gamma",
        html: 'Alpha <a href="https://old.example">beta</a> gamma'
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorTextRange(editor, "beta", "gamma");
      fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
      fireEvent.change(await screen.findByLabelText("Link URL"), { target: { value: "https://expanded.example" } });
      fireEvent.click(screen.getByRole("button", { name: "Apply link" }));

      await waitFor(() => {
        const link = editor.querySelector("a");
        expect(link).toHaveAttribute("href", "https://expanded.example");
        expect(link).toHaveTextContent("beta gamma");
        expect(editor.querySelectorAll("a")).toHaveLength(1);
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("opens link removal from the anchor of a backward mixed selection", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain opening linked ending",
        html: 'Plain opening <a href="https://old.example">linked ending</a>'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const insertLink = screen.getByRole("button", { name: "Insert link" });
    selectEditorTextRangeBackward(editor, "Plain opening", "linked ending");

    await waitFor(() => expect(insertLink).toHaveClass("active"));
    fireEvent.click(insertLink);

    expect(await screen.findByLabelText("Link URL")).toHaveValue("https://old.example");
    expect(screen.getByRole("button", { name: "Remove link" })).not.toBeDisabled();
  });

  it("does not offer link removal when a mixed selection starts outside the link", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain opening linked ending",
        html: 'Plain opening <a href="https://old.example">linked ending</a>'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const insertLink = screen.getByRole("button", { name: "Insert link" });
    selectEditorTextRange(editor, "Plain opening", "linked ending");

    await waitFor(() => expect(insertLink).not.toHaveClass("active"));
    fireEvent.click(insertLink);

    const linkUrl = await screen.findByLabelText("Link URL");
    expect(linkUrl).toHaveValue("");
    expect(screen.getByRole("button", { name: "Remove link" })).toBeDisabled();

    fireEvent.change(linkUrl, { target: { value: "https://new.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply link" }));

    await waitFor(() => {
      const links = editor.querySelectorAll("a");
      expect(links).toHaveLength(1);
      expect(links[0]).toHaveAttribute("href", "https://new.example");
      expect(links[0]).toHaveTextContent("Plain opening linked ending");
      expect(editorHtml(editor)).not.toContain("https://old.example");
    });
  });

  it("keeps link removal isolated from the preceding toolbar format history", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "body-1",
        type: "paragraph",
        text: "Plain Linked",
        html: 'Plain <a href="https://old.example">Linked</a>'
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "Plain");
      fireEvent.click(screen.getByRole("button", { name: "Bold" }));
      await waitFor(() => expect(editor.querySelector("strong")).toHaveTextContent("Plain"));

      selectEditorText(editor, "Linked");
      const insertLink = screen.getByRole("button", { name: "Insert link" });
      await waitFor(() => expect(insertLink).toHaveClass("active"));
      fireEvent.click(insertLink);
      fireEvent.click(await screen.findByRole("button", { name: "Remove link" }));
      await waitFor(() => expect(editor.querySelector("a")).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));

      await waitFor(() => {
        expect(editor.querySelector("a")).toHaveAttribute("href", "https://old.example");
        expect(editor.querySelector("strong")).toHaveTextContent("Plain");
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));

      await waitFor(() => {
        expect(editor.querySelector("a")).toBeNull();
        expect(editor.querySelector("strong")).toHaveTextContent("Plain");
        expect(editor).toHaveTextContent("Plain Linked");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps rapid link apply and removal as separate history steps", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Opening line", html: "Opening line" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const insertLink = screen.getByRole("button", { name: "Insert link" });
      selectEditorText(editor, "Opening line");
      fireEvent.click(insertLink);
      fireEvent.change(await screen.findByLabelText("Link URL"), { target: { value: "https://example.com/opening" } });
      fireEvent.click(screen.getByRole("button", { name: "Apply link" }));
      await waitFor(() => expect(editor.querySelector("a")).toHaveAttribute("href", "https://example.com/opening"));

      selectEditorText(editor, "Opening line");
      await waitFor(() => expect(insertLink).toHaveClass("active"));
      fireEvent.click(insertLink);
      fireEvent.click(await screen.findByRole("button", { name: "Remove link" }));
      await waitFor(() => expect(editor.querySelector("a")).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("a")).toHaveAttribute("href", "https://example.com/opening"));

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editor.querySelector("a")).toBeNull());

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("a")).toHaveAttribute("href", "https://example.com/opening"));

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => expect(editor.querySelector("a")).toBeNull());
    } finally {
      restoreEditorGeometry();
    }
  });

  it("opens an inline link editor without using a browser prompt", async () => {
    const promptSpy = vi.spyOn(window, "prompt").mockReturnValue("https://legacy.example");
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");

    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));

    const input = screen.getByLabelText("Link URL");
    expect(input).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Link editor" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply link" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove link" })).toBeDisabled();
    expect(promptSpy).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "https://safe.example" } });
    expect(screen.getByRole("button", { name: "Apply link" })).not.toBeDisabled();

    fireEvent.change(input, { target: { value: "java\nscript:alert(1)" } });
    expect(screen.getByRole("button", { name: "Apply link" })).toBeDisabled();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Link editor" })).not.toBeInTheDocument();
    promptSpy.mockRestore();
  });

  it("closes the link editor when its active toolbar button is clicked again", async () => {
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const insertLink = screen.getByRole("button", { name: "Insert link" });
    fireEvent.click(insertLink);
    fireEvent.change(await screen.findByLabelText("Link URL"), { target: { value: "https://draft.example" } });

    fireEvent.click(insertLink);

    expect(screen.queryByRole("dialog", { name: "Link editor" })).not.toBeInTheDocument();
  });

  it("keeps composing Enter and Escape inside the link editor", async () => {
    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    const input = screen.getByLabelText("Link URL");
    fireEvent.change(input, { target: { value: "https://safe.example/ime" } });

    const composingEnter = dispatchComposingKeyDown(input, "Enter");
    expect(composingEnter.defaultPrevented).toBe(false);
    expect(screen.getByRole("dialog", { name: "Link editor" })).toBeInTheDocument();
    expect(editor.querySelector("a")).toBeNull();

    const composingEscape = dispatchComposingKeyDown(input, "Escape");
    expect(composingEscape.defaultPrevented).toBe(false);
    expect(screen.getByRole("dialog", { name: "Link editor" })).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(editor.querySelector("a")).toHaveAttribute("href", "https://safe.example/ime"));
  });

  it("closes the link editor with Escape from its action buttons", async () => {
    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));

    const closeButton = screen.getByRole("button", { name: "Close link editor" });
    fireEvent.keyDown(closeButton, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Link editor" })).not.toBeInTheDocument();
      expect(editor).toHaveFocus();
    });
  });

  it("returns focus to the editor from the link close button", async () => {
    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    fireEvent.click(screen.getByRole("button", { name: "Close link editor" }));

    await waitFor(() => expect(editor).toHaveFocus());
  });

  it("inserts a safe URL as linked text at an empty cursor", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta", html: "Alpha beta" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    placeCursorAfterEditorText(editor, "Alpha ");
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));

    const input = screen.getByLabelText("Link URL");
    fireEvent.change(input, { target: { value: "https://example.com/blank" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply link" }));

    await waitFor(() => {
      expect(editorHtml(editor)).toContain('<a target="_blank" rel="noopener noreferrer nofollow" href="https://example.com/blank">https://example.com/blank</a>');
    });
  });

  it("keeps typing plain after keyboard redo restores an empty-cursor link", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta", html: "Alpha beta" }];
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
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editor = await screen.findByLabelText("Chapter editor");
    expect(activeEditor).not.toBeNull();
    placeCursorAfterEditorText(editor, "Alpha ");
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    fireEvent.change(screen.getByLabelText("Link URL"), { target: { value: "https://example.com/blank" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply link" }));
    await waitFor(() => expect(editor.querySelector("a")).toHaveTextContent("https://example.com/blank"));

    const undo = screen.getByRole("button", { name: "Undo" });
    undo.focus();
    fireEvent.keyDown(undo, { key: "z", ctrlKey: true });
    await waitFor(() => expect(editor.querySelector("a")).toBeNull());

    const redo = screen.getByRole("button", { name: "Redo" });
    redo.focus();
    fireEvent.keyDown(redo, { key: "y", ctrlKey: true });
    await waitFor(() => expect(editor.querySelector("a")).toHaveTextContent("https://example.com/blank"));

    act(() => {
      activeEditor!.commands.insertContent(" tail");
    });

    await waitFor(() => {
      expect(editor).toHaveTextContent("https://example.com/blank tail");
      expect(editor.querySelector("a")).toHaveTextContent("https://example.com/blank");
      expect(editor.querySelector("a")).not.toHaveTextContent("tail");
    });
  });

  it("closes the link editor when the active chapter changes", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta", html: "Alpha beta" }];
    book.chapters.push({
      ...book.chapters[0],
      id: "chapter-2",
      title: "Chapter 2",
      content: [{ id: "body-2", type: "paragraph", text: "Second chapter", html: "Second chapter" }]
    });
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "beta");
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    expect(screen.getByRole("dialog", { name: "Link editor" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Chapter 2" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Link editor" })).not.toBeInTheDocument();
    });
  });

  it("does not reuse the previous chapter text selection for inline formatting", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "body-1", type: "paragraph", text: "Alpha beta omega", html: "Alpha beta omega" }
    ];
    book.chapters.push({
      ...book.chapters[0],
      id: "chapter-2",
      title: "Chapter 2",
      content: [{ id: "body-2", type: "paragraph", text: "Second chapter text", html: "Second chapter text" }]
    });
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "beta");
    fireEvent.click(screen.getByRole("button", { name: "Chapter 2" }));
    await waitFor(() => expect(editorHtml(editor)).toContain("Second chapter text"));

    const italic = screen.getByRole("button", { name: "Italic" });
    expect(italic).not.toBeDisabled();
    fireEvent.click(italic);

    await waitFor(() => expect(editorHtml(editor)).not.toContain("<em>"));
  });

  it("remounts the title input when the active content changes", async () => {
    const book = createBlankBook();
    book.chapters.push({
      ...book.chapters[0],
      id: "chapter-2",
      title: "Chapter 2",
      content: [{ id: "body-2", type: "paragraph", text: "Second chapter", html: "Second chapter" }]
    });
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const firstTitleInput = await screen.findByLabelText("Chapter title");
    fireEvent.change(firstTitleInput, { target: { value: "Renamed Chapter One" } });
    fireEvent.click(screen.getByRole("button", { name: "Chapter 2" }));

    const secondTitleInput = screen.getByLabelText("Chapter title");
    expect(secondTitleInput).not.toBe(firstTitleInput);
    expect(secondTitleInput).toHaveValue("Chapter 2");

    fireEvent.click(screen.getByRole("button", { name: "Title Page" }));
    const frontMatterTitleInput = screen.getByLabelText("Front matter title");
    expect(frontMatterTitleInput).not.toBe(secondTitleInput);
    expect(frontMatterTitleInput).toHaveValue("Title Page");
  });

  it("does not expose the previous chapter undo history after switching chapters", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "First chapter", html: "First chapter" }];
    book.chapters.push({
      ...book.chapters[0],
      id: "chapter-2",
      title: "Chapter 2",
      content: [{ id: "body-2", type: "paragraph", text: "Second chapter", html: "Second chapter" }]
    });
    let activeEditor: Editor | null = null;

    try {
      render(
        <BookProvider initialBook={book}>
          <EditorBridgeProvider>
            <EditorProbe
              onEditor={(editor) => {
                activeEditor = editor;
              }}
            />
            <OutlinePanel />
            <EditorToolbar />
            <ManuscriptEditor />
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      act(() => placeCursorAfterEditorText(editor, "First chapter"));
      act(() => {
        activeEditor!.commands.insertContent(" edited");
      });
      expect(activeEditor!.getText()).toBe("First chapter edited");
      await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).not.toBeDisabled());

      fireEvent.click(screen.getByRole("button", { name: "Chapter 2" }));
      await waitFor(() => expect(activeEditor!.getText()).toBe("Second chapter"));

      expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();

      act(() => placeCursorAfterEditorText(editor, "Second chapter"));
      act(() => {
        activeEditor!.commands.insertContent(" edited");
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).not.toBeDisabled());
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(activeEditor!.getText()).toBe("Second chapter"));

      fireEvent.click(screen.getByRole("button", { name: "Chapter 1" }));
      await waitFor(() => expect(activeEditor!.getText()).toBe("First chapter edited"));
      expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    } finally {
      restoreEditorGeometry();
    }
  });

  it("runs book undo after a chapter merge replaces the active editor content", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "First chapter", html: "First chapter" }];
    book.chapters.push({
      ...book.chapters[0],
      id: "chapter-2",
      title: "Chapter 2",
      content: [{ id: "body-2", type: "paragraph", text: "Second chapter", html: "Second chapter" }]
    });
    let activeEditor: Editor | null = null;

    try {
      render(
        <BookProvider initialBook={book}>
          <EditorBridgeProvider>
            <EditorProbe
              onEditor={(editor) => {
                activeEditor = editor;
              }}
            />
            <OutlinePanel />
            <EditorToolbar />
            <ManuscriptEditor />
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      act(() => placeCursorAfterEditorText(editor, "First chapter"));
      act(() => {
        activeEditor!.commands.insertContent(" edited");
      });
      expect(activeEditor!.can().undo()).toBe(true);

      fireEvent.click(screen.getByTitle("Merge Chapter 1 down"));
      await waitFor(() => {
        expect(screen.getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1"]);
        expect(activeEditor!.getText()).toContain("Second chapter");
      });

      expect(activeEditor!.can().undo()).toBe(false);
      expect(screen.getByRole("button", { name: "Undo" })).not.toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));

      await waitFor(() => {
        expect(screen.getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1", "Chapter 2"]);
        expect(activeEditor!.getText()).toBe("First chapter edited");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("does not reuse a blurred previous chapter selection when inserting a link", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta omega", html: "Alpha beta omega" }];
    book.chapters.push({
      ...book.chapters[0],
      id: "chapter-2",
      title: "Chapter 2",
      content: [{ id: "body-2", type: "paragraph", text: "Second chapter text", html: "Second chapter text" }]
    });
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "beta");
      editor.blur();
      const chapter2Button = screen.getByRole("button", { name: "Chapter 2" });
      chapter2Button.focus();
      expect(document.activeElement).toBe(chapter2Button);
      fireEvent.click(chapter2Button);
      await waitFor(() => expect(editorHtml(editor)).toContain("Second chapter text"));

      fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
      const linkUrl = await screen.findByLabelText("Link URL");
      fireEvent.change(linkUrl, { target: { value: "https://new.example" } });
      fireEvent.click(screen.getByRole("button", { name: "Apply link" }));

      await waitFor(() => {
        const link = editor.querySelector("a");
        expect(link).toHaveAttribute("href", "https://new.example");
        expect(link).toHaveTextContent("https://new.example");
        expect((editor.textContent ?? "").replace(link?.textContent ?? "", "")).toContain("Second chapter text");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    ["divider", "Divider", "hr"],
    ["footnote", "Insert footnote", ".footnote-reference-node"],
    ["table", "Insert table", "table"],
    ["page break", "Page break", ".page-break-node"],
    ["scene break", "Insert scene break", ".scene-break-node"],
    ["ornamental break", "Insert ornamental break", ".ornamental-break-node"],
    ["poem block", "Insert poem block", ".verse-node"],
    ["written note", "Insert written note", ".written-note-node"],
    ["text message block", "Insert text message block", ".text-message-node"]
  ])("does not reuse a blurred previous chapter selection when inserting a %s", async (_label, buttonName, selector) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta omega", html: "Alpha beta omega" }];
    book.chapters.push({
      ...book.chapters[0],
      id: "chapter-2",
      title: "Chapter 2",
      content: [{ id: "body-2", type: "paragraph", text: "Second chapter text", html: "Second chapter text" }]
    });
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "beta");
      editor.blur();
      const chapter2Button = screen.getByRole("button", { name: "Chapter 2" });
      chapter2Button.focus();
      fireEvent.click(chapter2Button);
      await waitFor(() => expect(editorHtml(editor)).toContain("Second chapter text"));

      fireEvent.click(screen.getByRole("button", { name: buttonName }));

      await waitFor(() => {
        expect(editor.querySelector(selector)).not.toBeNull();
        expect(editor).toHaveTextContent("Second chapter text");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("inserts block tools at the saved editor selection after toolbar focus changes", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "beta");

      const divider = screen.getByRole("button", { name: "Divider" });
      divider.focus();
      fireEvent.click(divider);

      await waitFor(() => {
        const html = editorHtml(editor);
        expect(html).toMatch(/Alpha[\s\S]*<hr[\s\S]*gamma/);
        expect(html).not.toContain("beta");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(editor.querySelector("hr")).toBeNull();
        expect(editor).toHaveTextContent("Alpha beta gamma");
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => {
        expect(editor.querySelector("hr")).not.toBeNull();
        expect(editor).not.toHaveTextContent("beta");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("inserts a table at the saved editor selection after toolbar focus changes", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "beta");

      const tableButton = screen.getByRole("button", { name: "Insert table" });
      tableButton.focus();
      fireEvent.click(tableButton);

      await waitFor(() => {
        const html = editorHtml(editor);
        expect(editor.querySelectorAll("table tr")).toHaveLength(3);
        expect(html).toMatch(/Alpha[\s\S]*<table[\s\S]*gamma/);
        expect(html).not.toContain("beta");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(editor.querySelector("table")).toBeNull();
        expect(editor).toHaveTextContent("Alpha beta gamma");
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => {
        expect(editor.querySelectorAll("table tr")).toHaveLength(3);
        expect(editor).not.toHaveTextContent("beta");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    ["page break", "Page break", "page-break-node"],
    ["scene break", "Insert scene break", "scene-break-node"],
    ["ornamental break", "Insert ornamental break", "ornamental-break-node"],
    ["poem block", "Insert poem block", "verse-node"],
    ["written note", "Insert written note", "written-note-node"],
    ["text message block", "Insert text message block", "text-message-node"]
  ])("inserts the %s at the saved editor selection after toolbar focus changes", async (_label, buttonName, nodeClass) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "beta");

      const insertButton = screen.getByRole("button", { name: buttonName });
      insertButton.focus();
      fireEvent.click(insertButton);

      await waitFor(() => {
        const html = editorHtml(editor);
        expect(editor.querySelector(`.${nodeClass}`)).not.toBeNull();
        expect(html).toMatch(new RegExp(`Alpha[\\s\\S]*${nodeClass}[\\s\\S]*gamma`));
        expect(html).not.toContain("beta");
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(editor.querySelector(`.${nodeClass}`)).toBeNull();
        expect(editor).toHaveTextContent("Alpha beta gamma");
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => {
        expect(editor.querySelector(`.${nodeClass}`)).not.toBeNull();
        expect(editor).not.toHaveTextContent("beta");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("tracks smart block toolbar state from the anchor of a backward mixed selection", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "verse-1",
        type: "verse",
        text: "Verse opening",
        html: "Verse opening"
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorTextRangeBackward(editor, "Verse opening", "Plain ending");

      await waitFor(() => expect(screen.getByRole("button", { name: "Insert poem block" })).not.toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("tracks smart block toolbar state from the first block when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "verse-1",
        type: "verse",
        text: "Verse opening",
        html: "Verse opening"
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const poem = screen.getByRole("button", { name: "Insert poem block" });
      placeCursorAfterEditorText(editor, "Plain ending");
      await waitFor(() => expect(poem).not.toHaveClass("active"));

      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => expect(poem).toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs poem toolbar state after moving the cursor", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "verse-1",
        type: "verse",
        text: "Verse opening",
        html: "Verse opening"
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const poem = screen.getByRole("button", { name: "Insert poem block" });
      act(() => placeCursorAfterEditorText(editor, "Verse opening"));
      await waitFor(() => {
        expect(poem).toHaveClass("active");
        expect(screen.getByLabelText("Paragraph style")).toBeDisabled();
        expect(screen.getByRole("button", { name: "Ordered list" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Unordered list" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Block quote" })).toBeDisabled();
        expectBlockInsertButtonsDisabled(true);
        expect(screen.getByRole("button", { name: "Insert footnote" })).toBeDisabled();
      });

      act(() => placeCursorAfterEditorText(editor, "Plain ending"));
      await waitFor(() => {
        expect(poem).not.toHaveClass("active");
        expect(poem).not.toBeDisabled();
        expect(screen.getByLabelText("Paragraph style")).not.toBeDisabled();
        expect(screen.getByRole("button", { name: "Insert footnote" })).not.toBeDisabled();
      });

      act(() => placeCursorAfterEditorText(editor, "Verse opening"));
      await waitFor(() => {
        expect(poem).toHaveClass("active");
        expect(poem).toBeDisabled();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs written note toolbar state after moving the cursor", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "note-1",
        type: "written-note",
        title: "Mara",
        text: "Note opening",
        html: "Note opening"
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const note = screen.getByRole("button", { name: "Insert written note" });
      act(() => placeCursorAfterEditorText(editor, "Note opening"));
      await waitFor(() => {
        expect(note).toHaveClass("active");
        expect(screen.getByLabelText("Paragraph style")).toBeDisabled();
        expect(screen.getByRole("button", { name: "Ordered list" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Unordered list" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Block quote" })).toBeDisabled();
        expectBlockInsertButtonsDisabled(true);
        expect(screen.getByRole("button", { name: "Insert footnote" })).toBeDisabled();
      });

      act(() => placeCursorAfterEditorText(editor, "Plain ending"));
      await waitFor(() => {
        expect(note).not.toHaveClass("active");
        expect(note).not.toBeDisabled();
        expect(screen.getByLabelText("Paragraph style")).not.toBeDisabled();
        expect(screen.getByRole("button", { name: "Insert footnote" })).not.toBeDisabled();
      });

      act(() => placeCursorAfterEditorText(editor, "Note opening"));
      await waitFor(() => {
        expect(note).toHaveClass("active");
        expect(note).toBeDisabled();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("disables structural toolbar actions when a selection enters a Written Note", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "plain-1", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      { id: "note-1", type: "written-note", title: "Mara", text: "Note ending", html: "Note ending" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    act(() => selectEditorTextRange(editor, "Plain opening", "Note ending"));

    await waitFor(() => {
      expect(screen.getByLabelText("Paragraph style")).toBeDisabled();
      expect(screen.getByRole("button", { name: "Ordered list" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Unordered list" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Block quote" })).toBeDisabled();
      expectBlockInsertButtonsDisabled(true);
      expect(screen.getByRole("button", { name: "Insert footnote" })).toBeDisabled();
    });
  });

  it("keeps footnote insertion available when a protected selection ends in ordinary text", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "verse-1", type: "verse", text: "Verse opening", html: "Verse opening" },
      { id: "plain-1", type: "paragraph", text: "Plain ending", html: "Plain ending" }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    act(() => selectEditorTextRange(editor, "Verse opening", "Plain ending"));

    await waitFor(() => {
      expect(screen.getByLabelText("Paragraph style")).toBeDisabled();
      expect(screen.getByRole("button", { name: "Ordered list" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Unordered list" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Block quote" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Insert footnote" })).not.toBeDisabled();
    });
  });

  it("keeps mixed-list actions available while blocking unsupported cross-list actions", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "plain-1", type: "paragraph", text: "Plain opening", html: "Plain opening" },
      { id: "list-1", type: "unordered-list", items: ["Listed ending"], htmlItems: ["Listed ending"] }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    act(() => selectEditorTextRange(editor, "Plain opening", "Listed ending"));

    await waitFor(() => {
      expect(screen.getByLabelText("Paragraph style")).toBeDisabled();
      expect(screen.getByRole("button", { name: "Ordered list" })).not.toBeDisabled();
      expect(screen.getByRole("button", { name: "Unordered list" })).not.toBeDisabled();
      expect(screen.getByRole("button", { name: "Block quote" })).toBeDisabled();
      expectBlockInsertButtonsDisabled(true);
      expect(screen.getByRole("button", { name: "Insert footnote" })).toBeDisabled();
    });
  });

  it.each([
    ["page break", "Page break", { id: "page-1", type: "page-break" } as const],
    ["divider", "Divider", { id: "divider-1", type: "divider" } as const],
    ["scene break", "Insert scene break", { id: "scene-1", type: "scene-break", marker: "* * *" } as const],
    ["ornamental break", "Insert ornamental break", { id: "ornament-1", type: "ornamental-break", ornament: "***" } as const]
  ])("tracks %s toolbar state from the first block when select-all starts at the document boundary", async (_label, buttonName, block) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      block,
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const button = screen.getByRole("button", { name: buttonName });
      placeCursorAfterEditorText(editor, "Plain ending");
      await waitFor(() => expect(button).not.toHaveClass("active"));

      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => expect(button).toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    ["page break", "Page break", "pageBreak", { id: "page-1", type: "page-break" } as const],
    ["divider", "Divider", "horizontalRule", { id: "divider-1", type: "divider" } as const],
    ["scene break", "Insert scene break", "sceneBreak", { id: "scene-1", type: "scene-break", marker: "* * *" } as const],
    ["ornamental break", "Insert ornamental break", "ornamentalBreak", { id: "ornament-1", type: "ornamental-break", ornament: "***" } as const]
  ])("tracks %s toolbar state from a node selection", async (_label, buttonName, nodeTypeName, block) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      block,
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      const button = screen.getByRole("button", { name: buttonName });
      let nodePos: number | null = null;
      activeEditor!.state.doc.descendants((node, pos) => {
        if (node.type.name === nodeTypeName) {
          nodePos = pos;
          return false;
        }
        return true;
      });
      expect(nodePos).not.toBeNull();

      act(() => {
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(NodeSelection.create(activeEditor!.state.doc, nodePos!)));
      });
      await waitFor(() => expect(button).toHaveClass("active"));

      act(() => placeCursorAfterEditorText(editor, "Plain ending"));
      await waitFor(() => expect(button).not.toHaveClass("active"));

      act(() => {
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(NodeSelection.create(activeEditor!.state.doc, nodePos!)));
      });
      await waitFor(() => expect(button).toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("tracks text message toolbar state from the first block when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "text-message-1",
        type: "text-message",
        entries: [{ id: "entry-1", direction: "incoming", sender: "Mara", text: "Are you there?" }]
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const button = screen.getByRole("button", { name: "Insert text message block" });
      placeCursorAfterEditorText(editor, "Plain ending");
      await waitFor(() => expect(button).not.toHaveClass("active"));

      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => expect(button).toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    [
      "image",
      "Insert image",
      (book: Book): ContentBlock => {
        book.assets = [
          {
            id: "asset-map",
            name: "map.png",
            mimeType: "image/png",
            dataUrl: "data:image/png;base64,abc"
          }
        ];
        return { id: "image-1", type: "image", assetId: "asset-map", alt: "Map" };
      }
    ],
    [
      "table",
      "Insert table",
      (): ContentBlock => ({
        id: "table-1",
        type: "table",
        rows: [
          ["A", "B"],
          ["C", "D"]
        ]
      })
    ]
  ])("tracks %s toolbar state from the first block when select-all starts at the document boundary", async (_label, buttonName, blockFactory) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      blockFactory(book),
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const button = screen.getByRole("button", { name: buttonName });
      placeCursorAfterEditorText(editor, "Plain ending");
      await waitFor(() => expect(button).not.toHaveClass("active"));

      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => expect(button).toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    [
      "text message",
      "Insert text message block",
      "textMessage",
      (): ContentBlock => ({
        id: "text-message-1",
        type: "text-message",
        entries: [{ id: "entry-1", direction: "incoming", sender: "Mara", text: "Are you there?" }]
      })
    ],
    [
      "image",
      "Insert image",
      "image",
      (book: Book): ContentBlock => {
        book.assets = [
          {
            id: "asset-map",
            name: "map.png",
            mimeType: "image/png",
            dataUrl: "data:image/png;base64,abc"
          }
        ];
        return { id: "image-1", type: "image", assetId: "asset-map", alt: "Map" };
      }
    ],
    [
      "table",
      "Insert table",
      "table",
      (): ContentBlock => ({
        id: "table-1",
        type: "table",
        rows: [
          ["A", "B"],
          ["C", "D"]
        ]
      })
    ]
  ])("tracks %s toolbar state from a node selection", async (_label, buttonName, nodeTypeName, blockFactory) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      blockFactory(book),
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      const button = screen.getByRole("button", { name: buttonName });
      let nodePos: number | null = null;
      activeEditor!.state.doc.descendants((node, pos) => {
        if (node.type.name === nodeTypeName) {
          nodePos = pos;
          return false;
        }
        return true;
      });
      expect(nodePos).not.toBeNull();

      act(() => {
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(NodeSelection.create(activeEditor!.state.doc, nodePos!)));
      });
      await waitFor(() => expect(button).toHaveClass("active"));

      act(() => placeCursorAfterEditorText(editor, "Plain ending"));
      await waitFor(() => expect(button).not.toHaveClass("active"));

      act(() => {
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(NodeSelection.create(activeEditor!.state.doc, nodePos!)));
      });
      await waitFor(() => expect(button).toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("updates image properties from the first image when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ];
    book.chapters[0].content = [
      {
        id: "image-1",
        type: "image",
        assetId: "asset-map",
        alt: "Opening map",
        caption: "Opening caption",
        displayWidth: "medium"
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "Plain ending");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      expect(await screen.findByRole("dialog", { name: "Image properties" })).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByLabelText("Image alt text")).toHaveValue("Opening map");
        expect(screen.getByLabelText("Image caption")).toHaveValue("Opening caption");
        expect(screen.getByLabelText("Image display width")).toHaveValue("medium");
      });

      fireEvent.change(screen.getByLabelText("Image alt text"), { target: { value: "Updated map" } });
      fireEvent.change(screen.getByLabelText("Image caption"), { target: { value: "Updated caption" } });
      fireEvent.change(screen.getByLabelText("Image display width"), { target: { value: "full" } });

      await waitFor(() => {
        expect(editorHtml(editor)).toContain('alt="Updated map"');
        expect(editorHtml(editor)).toContain('data-caption="Updated caption"');
        expect(editorHtml(editor)).toContain('data-display-width="full"');
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("updates only the first image when select-all contains multiple images", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,map"
      },
      {
        id: "asset-cover",
        name: "cover.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,cover"
      }
    ];
    book.chapters[0].content = [
      {
        id: "image-1",
        type: "image",
        assetId: "asset-map",
        alt: "Opening map",
        caption: "Opening caption",
        displayWidth: "medium"
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain middle",
        html: "Plain middle"
      },
      {
        id: "image-2",
        type: "image",
        assetId: "asset-cover",
        alt: "Cover art",
        caption: "Cover caption",
        displayWidth: "small"
      },
      {
        id: "plain-2",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "Plain ending");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      expect(await screen.findByRole("dialog", { name: "Image properties" })).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Image alt text"), { target: { value: "Updated map" } });
      fireEvent.change(screen.getByLabelText("Image caption"), { target: { value: "Updated caption" } });
      fireEvent.change(screen.getByLabelText("Image display width"), { target: { value: "full" } });

      await waitFor(() => {
        const images = editor.querySelectorAll("img");
        expect(images).toHaveLength(2);
        expect(images[0]).toHaveAttribute("alt", "Updated map");
        expect(images[0]).toHaveAttribute("data-caption", "Updated caption");
        expect(images[0]).toHaveAttribute("data-display-width", "full");
        expect(images[1]).toHaveAttribute("alt", "Cover art");
        expect(images[1]).toHaveAttribute("data-caption", "Cover caption");
        expect(images[1]).toHaveAttribute("data-display-width", "small");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("deletes only the first image when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ];
    book.chapters[0].content = [
      {
        id: "image-1",
        type: "image",
        assetId: "asset-map",
        alt: "Opening map"
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "Plain ending");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      expect(await screen.findByRole("dialog", { name: "Image properties" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Delete image" }));

      await waitFor(() => {
        expect(editor.querySelector("img")).toBeNull();
        expect(editor).toHaveTextContent("Plain ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("runs table toolbar actions from the first table when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "table-1",
        type: "table",
        rows: [
          ["A", "B"],
          ["C", "D"]
        ]
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "Plain ending");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      expect(await screen.findByRole("group", { name: "Table tools" })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole("button", { name: "Add row before" })).not.toBeDisabled());
      fireEvent.click(screen.getByRole("button", { name: "Add row before" }));

      await waitFor(() => {
        expect(editor.querySelectorAll("tr")).toHaveLength(3);
        expect(editor).toHaveTextContent("Plain ending");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("keeps single-cell table delete row and column disabled when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "table-1",
        type: "table",
        rows: [["Only cell"]]
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "Plain ending");
      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      expect(await screen.findByRole("group", { name: "Table tools" })).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Add row before" })).not.toBeDisabled();
        expect(screen.getByRole("button", { name: "Add column before" })).not.toBeDisabled();
        expect(screen.getByRole("button", { name: "Delete row" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Delete column" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Delete table" })).not.toBeDisabled();
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it("tracks footnote toolbar state from the first inline node when select-all starts at the document boundary", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "footnote-start",
        type: "paragraph",
        text: "Opening",
        html: '<sup data-type="footnote-ref" data-note-id="note-1"></sup>Opening',
        notes: [{ id: "note-1", kind: "footnote", text: "Opening note." }]
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const button = screen.getByRole("button", { name: "Insert footnote" });
      placeCursorAfterEditorText(editor, "Plain ending");
      await waitFor(() => expect(button).not.toHaveClass("active"));

      fireEvent.keyDown(editor, { key: "a", code: "KeyA", ctrlKey: true });

      await waitFor(() => expect(button).toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("does not track footnote state from a backward mixed selection anchored in plain text", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "footnote-start",
        type: "paragraph",
        text: "Lead Opening",
        html: 'Lead <sup data-type="footnote-ref" data-note-id="note-1"></sup>Opening',
        notes: [{ id: "note-1", kind: "footnote", text: "Opening note." }]
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorTextRangeBackward(editor, "Lead ", "Plain ending");

      await waitFor(() => expect(screen.getByRole("button", { name: "Insert footnote" })).not.toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("syncs footnote toolbar state from a node selection", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "footnote-start",
        type: "paragraph",
        text: "Opening",
        html: '<sup data-type="footnote-ref" data-note-id="note-1"></sup>Opening',
        notes: [{ id: "note-1", kind: "footnote", text: "Opening note." }]
      },
      {
        id: "plain-1",
        type: "paragraph",
        text: "Plain ending",
        html: "Plain ending"
      }
    ];
    let activeEditor: Editor | null = null;

    try {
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
          </EditorBridgeProvider>
        </BookProvider>
      );

      const editor = await screen.findByLabelText("Chapter editor");
      expect(activeEditor).not.toBeNull();
      const button = screen.getByRole("button", { name: "Insert footnote" });
      let nodePos: number | null = null;
      activeEditor!.state.doc.descendants((node, pos) => {
        if (node.type.name === "footnoteReference") {
          nodePos = pos;
          return false;
        }
        return true;
      });
      expect(nodePos).not.toBeNull();

      act(() => {
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(NodeSelection.create(activeEditor!.state.doc, nodePos!)));
      });
      await waitFor(() => expect(button).toHaveClass("active"));

      act(() => placeCursorAfterEditorText(editor, "Plain ending"));
      await waitFor(() => expect(button).not.toHaveClass("active"));

      act(() => {
        activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(NodeSelection.create(activeEditor!.state.doc, nodePos!)));
      });
      await waitFor(() => expect(button).toHaveClass("active"));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("inserts a footnote after the saved text selection without replacing the manuscript", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      selectEditorText(editor, "beta");

      const footnoteButton = screen.getByRole("button", { name: "Insert footnote" });
      footnoteButton.focus();
      fireEvent.click(footnoteButton);

      await waitFor(() => {
        const html = editorHtml(editor);
        expect(editor.querySelector(".footnote-reference-node")).not.toBeNull();
        expect(html).toMatch(/beta[\s\S]*footnote-reference-node[\s\S]*gamma/);
      });

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => {
        expect(editor.querySelector(".footnote-reference-node")).toBeNull();
        expect(editor).toHaveTextContent("Alpha beta gamma");
      });

      fireEvent.click(screen.getByRole("button", { name: "Redo" }));
      await waitFor(() => {
        expect(editor.querySelector(".footnote-reference-node")).not.toBeNull();
        expect(editor).toHaveTextContent("beta");
      });
    } finally {
      restoreEditorGeometry();
    }
  });

  it.each([
    ["Windows", "Win32", { key: "z", code: "KeyZ", ctrlKey: true }, { key: "y", code: "KeyY", ctrlKey: true }],
    ["macOS", "MacIntel", { key: "z", code: "KeyZ", metaKey: true }, { key: "z", code: "KeyZ", metaKey: true, shiftKey: true }]
  ] as const)("reconnects the toolbar when button-focused Undo removes an untouched footnote on %s", async (_label, platform, undoShortcut, redoShortcut) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "beta");
      fireEvent.click(screen.getByRole("button", { name: "Insert footnote" }));
      fireEvent.click(await screen.findByRole("button", { name: "Edit footnote" }));
      const done = await screen.findByRole("button", { name: "Done" });
      act(() => done.focus());

      fireEvent.keyDown(done, { ...undoShortcut });

      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "Edit footnote" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Find and replace" })).not.toBeDisabled();
        expect(editor).toHaveFocus();
      });

      fireEvent.keyDown(editor, { ...redoShortcut });
      await waitFor(() => expect(screen.getByRole("button", { name: "Edit footnote" })).toBeInTheDocument());
    } finally {
      platformSpy.mockRestore();
      restoreEditorGeometry();
    }
  });

  it.each([
    ["Windows", "Win32", { key: "z", code: "KeyZ", ctrlKey: true }, { key: "y", code: "KeyY", ctrlKey: true }],
    ["macOS", "MacIntel", { key: "z", code: "KeyZ", metaKey: true }, { key: "z", code: "KeyZ", metaKey: true, shiftKey: true }]
  ] as const)("routes Text Message and Footnote field history through the editor on %s", async (_label, platform, undoShortcut, redoShortcut) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "message-1",
        type: "text-message",
        entries: [{ id: "entry-1", sender: "A", direction: "incoming", text: "Original message" }]
      },
      {
        id: "paragraph-1",
        type: "paragraph",
        text: "Sentence",
        html: 'Sentence<sup data-type="footnote-ref" data-note-id="note-1"></sup>',
        notes: [{ id: "note-1", kind: "footnote", text: "Original note" }]
      }
    ];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      await screen.findByLabelText("Chapter editor");
      const messageInput = screen.getByLabelText("Message 1 text");
      act(() => messageInput.focus());
      fireEvent.change(messageInput, { target: { value: "Changed message" } });
      await waitFor(() => expect(messageInput).toHaveValue("Changed message"));

      const composingMessageUndo = dispatchComposingKeyDown(messageInput, "z", { ...undoShortcut });
      expect(composingMessageUndo.defaultPrevented).toBe(false);
      expect(messageInput).toHaveValue("Changed message");

      fireEvent.keyDown(messageInput, { ...undoShortcut });
      await waitFor(() => {
        expect(messageInput).toHaveValue("Original message");
        expect(messageInput).toHaveFocus();
      });
      fireEvent.keyDown(messageInput, { ...redoShortcut });
      await waitFor(() => expect(messageInput).toHaveValue("Changed message"));

      fireEvent.click(screen.getByRole("button", { name: "Edit footnote" }));
      const footnoteInput = await screen.findByLabelText("Footnote text");
      act(() => footnoteInput.focus());
      fireEvent.change(footnoteInput, { target: { value: "Changed note" } });
      await waitFor(() => expect(footnoteInput).toHaveValue("Changed note"));

      const composingFootnoteUndo = dispatchComposingKeyDown(footnoteInput, "z", { ...undoShortcut });
      expect(composingFootnoteUndo.defaultPrevented).toBe(false);
      expect(footnoteInput).toHaveValue("Changed note");

      fireEvent.keyDown(footnoteInput, { ...undoShortcut });
      await waitFor(() => {
        expect(footnoteInput).toHaveValue("Original note");
        expect(footnoteInput).toHaveFocus();
      });
      fireEvent.keyDown(footnoteInput, { ...redoShortcut });
      await waitFor(() => expect(footnoteInput).toHaveValue("Changed note"));
    } finally {
      platformSpy.mockRestore();
      restoreEditorGeometry();
    }
  });

  it.each([
    ["Text Message", "Insert text message block", "Message 1 text", ".text-message-node"],
    ["Footnote", "Insert footnote", "Footnote text", ".footnote-reference-node"]
  ])("reconnects the toolbar when field-focused Undo removes an untouched %s", async (_label, insertButton, fieldLabel, nodeSelector) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta", html: "Alpha beta" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      placeCursorAfterEditorText(editor, "beta");
      fireEvent.click(screen.getByRole("button", { name: insertButton }));
      if (fieldLabel === "Footnote text") {
        fireEvent.click(await screen.findByRole("button", { name: "Edit footnote" }));
      }
      const field = await screen.findByLabelText(fieldLabel);
      act(() => field.focus());

      fireEvent.keyDown(field, { key: "z", code: "KeyZ", ctrlKey: true });

      await waitFor(() => {
        expect(editor.querySelector(nodeSelector)).toBeNull();
        expect(screen.getByRole("button", { name: "Find and replace" })).not.toBeDisabled();
        expect(editor).toHaveFocus();
      });

      fireEvent.keyDown(editor, { key: "y", code: "KeyY", ctrlKey: true });
      await waitFor(() => expect(editor.querySelector(nodeSelector)).not.toBeNull());
    } finally {
      restoreEditorGeometry();
    }
  });

  it("closes the footnote editor when focus moves to the chapter title", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "beta");
    fireEvent.click(screen.getByRole("button", { name: "Insert footnote" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit footnote" }));

    const footnoteText = await screen.findByLabelText("Footnote text");
    act(() => footnoteText.focus());
    expect(footnoteText).toBeInTheDocument();

    act(() => screen.getByLabelText("Chapter title").focus());

    await waitFor(() => expect(screen.queryByLabelText("Footnote text")).not.toBeInTheDocument());
  });

  it("keeps composing Escape in the footnote editor before closing it", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "beta");
    fireEvent.click(screen.getByRole("button", { name: "Insert footnote" }));
    const marker = await screen.findByRole("button", { name: "Edit footnote" });
    fireEvent.click(marker);

    const footnoteText = await screen.findByLabelText("Footnote text");
    act(() => footnoteText.focus());
    const composingEscape = dispatchComposingKeyDown(footnoteText, "Escape");
    expect(composingEscape.defaultPrevented).toBe(false);
    expect(footnoteText).toBeInTheDocument();

    fireEvent.keyDown(footnoteText, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByLabelText("Footnote text")).not.toBeInTheDocument();
      expect(marker).toHaveFocus();
      expect(screen.getByRole("button", { name: "Find and replace" })).not.toBeDisabled();
    });
  });

  it.each(["marker", "editor"] as const)("closes the footnote editor with Escape from the %s focus", async (focusTarget) => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    selectEditorText(editor, "beta");
    fireEvent.click(screen.getByRole("button", { name: "Insert footnote" }));
    const marker = await screen.findByRole("button", { name: "Edit footnote" });
    fireEvent.click(marker);
    await screen.findByLabelText("Footnote text");

    const target = focusTarget === "marker" ? marker : editor;
    act(() => target.focus());
    fireEvent.keyDown(target, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByLabelText("Footnote text")).not.toBeInTheDocument();
      expect(marker).toHaveFocus();
      expect(screen.getByRole("button", { name: "Find and replace" })).not.toBeDisabled();
    });
  });

  it("disables toolbar controls when no editor target is active", () => {
    render(
      <BookProvider initialBook={createBlankBook()}>
        <EditorBridgeProvider>
          <EditorToolbar />
        </EditorBridgeProvider>
      </BookProvider>
    );

    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Bold" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Italic" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Insert link" })).toBeDisabled();
    expect(screen.getByLabelText("Font size")).toBeDisabled();
  });

  it("runs editor undo before book structural undo", async () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta", html: "Alpha beta" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const outline = screen.getByLabelText("Manuscript outline");
      selectEditorText(editor, "beta");
      fireEvent.click(screen.getByRole("button", { name: "Bold" }));
      await waitFor(() => expect(editorHtml(editor)).toContain("<strong>beta</strong>"));

      fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
      expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1", "Chapter 2"]);

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(editorHtml(editor)).not.toContain("<strong>beta</strong>"));
      expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1", "Chapter 2"]);

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await waitFor(() => expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1"]));
    } finally {
      restoreEditorGeometry();
    }
  });

  it("redoes book structural changes from the toolbar", async () => {
    const book = createBlankBook();
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const outline = screen.getByLabelText("Manuscript outline");

    fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1", "Chapter 2"]);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1"]);
    });

    const redo = screen.getByRole("button", { name: "Redo" });
    expect(redo).not.toBeDisabled();
    fireEvent.click(redo);
    await waitFor(() => {
      expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1", "Chapter 2"]);
    });
  });

  it("runs book structural undo redo from keyboard shortcuts while toolbar buttons are focused", async () => {
    const book = createBlankBook();
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const outline = screen.getByLabelText("Manuscript outline");

    fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1", "Chapter 2"]);

    const undo = screen.getByRole("button", { name: "Undo" });
    undo.focus();
    fireEvent.keyDown(undo, { key: "z", ctrlKey: true });
    await waitFor(() => {
      expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1"]);
    });

    const redo = screen.getByRole("button", { name: "Redo" });
    redo.focus();
    fireEvent.keyDown(redo, { key: "y", ctrlKey: true });
    await waitFor(() => {
      expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1", "Chapter 2"]);
    });
  });

  it("runs book undo redo shortcuts without an active editor", async () => {
    const book = createBlankBook();
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const outline = screen.getByLabelText("Manuscript outline");
    fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
    expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    await waitFor(() => expect(screen.queryByLabelText("Chapter editor")).not.toBeInTheDocument());
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(undo).not.toBeDisabled();
    undo.focus();
    fireEvent.keyDown(undo, { key: "z", ctrlKey: true });
    await waitFor(() => expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(1));

    const redo = screen.getByRole("button", { name: "Redo" });
    expect(redo).not.toBeDisabled();
    redo.focus();
    fireEvent.keyDown(redo, { key: "y", ctrlKey: true });
    await waitFor(() => expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(2));
  });

  it("runs undo while a non-text toolbar input is focused", async () => {
    const book = createBlankBook();
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const outline = screen.getByLabelText("Manuscript outline");
    fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
    expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(2);

    const textColor = screen.getByLabelText("Text color");
    textColor.focus();
    fireEvent.keyDown(textColor, { key: "z", ctrlKey: true });

    await waitFor(() => expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(1));
  });

  it("leaves undo to text toolbar inputs", async () => {
    const book = createBlankBook();
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const outline = screen.getByLabelText("Manuscript outline");
    fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
    expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Find and replace" }));
    const findInput = screen.getByLabelText("Find text");
    findInput.focus();
    const undoEvent = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    act(() => findInput.dispatchEvent(undoEvent));

    expect(undoEvent.defaultPrevented).toBe(false);
    expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(2);
  });

  it("uses only native Command shortcuts for toolbar-focused book undo redo on macOS", async () => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
    const book = createBlankBook();
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      await screen.findByLabelText("Chapter editor");
      const outline = screen.getByLabelText("Manuscript outline");
      fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
      expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(2);

      const undo = screen.getByRole("button", { name: "Undo" });
      undo.focus();
      const ctrlUndo = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        undo.dispatchEvent(ctrlUndo);
      });
      expect(ctrlUndo.defaultPrevented).toBe(false);
      expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(2);

      fireEvent.keyDown(undo, { key: "z", metaKey: true });
      await waitFor(() => expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(1));

      const redo = screen.getByRole("button", { name: "Redo" });
      redo.focus();
      const ctrlRedo = new KeyboardEvent("keydown", { key: "y", ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        redo.dispatchEvent(ctrlRedo);
      });
      expect(ctrlRedo.defaultPrevented).toBe(false);
      expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(1);

      const commandY = new KeyboardEvent("keydown", { key: "y", metaKey: true, bubbles: true, cancelable: true });
      act(() => {
        redo.dispatchEvent(commandY);
      });
      expect(commandY.defaultPrevented).toBe(false);
      expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(1);

      fireEvent.keyDown(redo, { key: "z", metaKey: true, shiftKey: true });
      await waitFor(() => expect(within(outline).getAllByTestId("chapter-outline-title")).toHaveLength(2));
    } finally {
      platformSpy.mockRestore();
    }
  });

  it("clears book redo history after a new structural change", async () => {
    const book = createBlankBook();
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const outline = screen.getByLabelText("Manuscript outline");

    fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1"]);
    });

    const redo = screen.getByRole("button", { name: "Redo" });
    expect(redo).not.toBeDisabled();
    fireEvent.click(screen.getByTitle("Add chapter after Chapter 1"));
    await waitFor(() => expect(redo).toBeDisabled());
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1", "Chapter 2"]);
  });

  it("undoes duplicated chapters from the toolbar", async () => {
    const book = createBlankBook();
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const outline = screen.getByLabelText("Manuscript outline");

    fireEvent.click(screen.getByTitle("Duplicate Chapter 1"));
    expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1", "Chapter 1 Copy"]);

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(within(outline).getAllByTestId("chapter-outline-title").map((item) => item.textContent)).toEqual(["Chapter 1"]);
    });
  });

  it("renders text-message blocks in read-through mode", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "tm1",
        type: "text-message",
        entries: [
          { id: "msg-1", sender: "Detective", direction: "incoming", text: "Where are you?" },
          { id: "msg-2", sender: "Captain", direction: "outgoing", text: "Outside.\nStay hidden." }
        ]
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Read" }));

    const textMessageBlock = document.querySelector(".text-message-block");
    expect(textMessageBlock).not.toBeNull();
    expect(textMessageBlock).toHaveTextContent("Detective");
    expect(textMessageBlock).toHaveTextContent("Captain");
    expect(screen.getByText("Where are you?")).toBeInTheDocument();
    expect(textMessageBlock?.querySelector(".text-message-row.incoming")).toHaveTextContent("Where are you?");
    expect(textMessageBlock?.querySelector(".text-message-row.outgoing")).toHaveTextContent("Outside.Stay hidden.");
    expect(textMessageBlock?.querySelector(".text-message-row.outgoing br")).not.toBeNull();
  });

  it("renders footnotes in read-through mode", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "p1",
        type: "paragraph",
        text: "Sentence",
        html: 'Sentence<sup data-type="footnote-ref" data-note-id="note-1"></sup>',
        notes: [{ id: "note-1", kind: "footnote", text: "Footnote body." }]
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Read" }));

    expect(screen.getByText("Notes")).toBeInTheDocument();
    expect(screen.getByText(/Footnote body\./)).toBeInTheDocument();
  });

  it("renders included front matter before chapters in read-through mode", async () => {
    const book = createBlankBook();
    book.frontMatter[0].title = "Opening Note";
    book.frontMatter[0].includeInExport = true;
    book.frontMatter[0].content = [{ id: "fm-visible", type: "paragraph", text: "Visible front matter" }];
    book.frontMatter[1].title = "Hidden Copyright";
    book.frontMatter[1].includeInExport = false;
    book.frontMatter[1].content = [{ id: "fm-hidden", type: "paragraph", text: "Hidden front matter" }];
    book.frontMatter[2].includeInExport = false;
    book.frontMatter[3].includeInExport = false;
    book.chapters[0].title = "Chapter Body";
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Chapter text" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Read" }));

    const readPage = document.querySelector(".editor-page") as HTMLElement;
    expect(within(readPage).getByText("Opening Note")).toBeInTheDocument();
    expect(within(readPage).getByText("Visible front matter")).toBeInTheDocument();
    expect(within(readPage).queryByText("Hidden Copyright")).not.toBeInTheDocument();
    expect(within(readPage).queryByText("Hidden front matter")).not.toBeInTheDocument();

    const surfaceTitles = Array.from(readPage.querySelectorAll(".chapter-surface h1")).map((heading) => heading.textContent);
    expect(surfaceTitles).toEqual(["Opening Note", "Chapter Body"]);
  });

  it("skips dirty empty chapter entries in read-through mode", async () => {
    const book = createBlankBook();
    book.chapters = [
      null,
      { id: "chapter-clean", title: "Readable Chapter", content: [{ id: "body-1", type: "paragraph", text: "Clean text" }] }
    ] as never;
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Read" }));

    const readPage = document.querySelector(".editor-page") as HTMLElement;
    expect(within(readPage).getByText("Readable Chapter")).toBeInTheDocument();
    expect(within(readPage).getByText("Clean text")).toBeInTheDocument();
  });

  it("preserves verse and written-note rich inline HTML in read-through mode", async () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "v-rich",
        type: "verse",
        text: "Red line\nLinked line",
        html: '<strong>Red line</strong><br /><a href="https://example.com/poem">Linked line</a>'
      },
      {
        id: "wn-rich",
        type: "written-note",
        title: "Reminder",
        text: "Italic note",
        html: '<em>Italic note</em>'
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Read" }));

    expect(document.querySelector(".verse-block strong")).toHaveTextContent("Red line");
    expect(document.querySelector('.verse-block a[href="https://example.com/poem"]')).toHaveTextContent("Linked line");
    expect(document.querySelector(".written-note em")).toHaveTextContent("Italic note");
  });

  it("inserts toolbar images as project assets", async () => {
    class MockFileReader extends EventTarget {
      result: string | ArrayBuffer | null = null;

      readAsDataURL() {
        this.result = "data:image/png;base64,toolbar";
        this.dispatchEvent(new Event("load"));
      }
    }

    vi.stubGlobal("FileReader", MockFileReader as unknown as typeof FileReader);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    expect(screen.getByRole("button", { name: "Insert image" })).toBeInTheDocument();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    expect(await screen.findByText("Choose an image file to insert.")).toBeInTheDocument();
    Object.defineProperty(fileInput!, "files", {
      configurable: true,
      value: [new File(["image"], "toolbar.png", { type: "image/png" })]
    });
    Object.defineProperty(fileInput!, "value", { configurable: true, writable: true, value: "C:\\fakepath\\toolbar.png" });
    fireEvent(fileInput!, new Event("change", { bubbles: true }));
    expect(fileInput!.value).toBe("");

    await waitFor(() => {
      expect(editorHtml(editor)).toContain('data-asset-id="asset-');
      expect(editorHtml(editor)).toContain('alt="toolbar.png"');
    });
    expect(await screen.findByText("Image inserted.")).toBeInTheDocument();

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem("kdp-editor.projects") ?? "[]");
      expect(JSON.stringify(stored)).toContain('"name":"toolbar.png"');
      expect(JSON.stringify(stored)).toContain('"dataUrl":"data:image/png;base64,toolbar"');
    });
  });

  it("rejects toolbar image formats that cannot survive save and reopen", async () => {
    let readerCount = 0;

    class TrackingFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 0;
      readAsDataURL = vi.fn();

      constructor() {
        super();
        readerCount += 1;
      }
    }

    vi.stubGlobal("FileReader", TrackingFileReader as unknown as typeof FileReader);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["<svg></svg>"], "cover.svg", { type: "image/svg+xml" })] }
    });

    expect(await screen.findByText("Use a PNG, JPEG, GIF, or WebP image.")).toBeInTheDocument();
    expect(fileInput).toHaveAttribute("accept", "image/png,image/jpeg,image/jpg,image/gif,image/webp");
    expect(readerCount).toBe(0);
    expect(editor.querySelector("img")).toBeNull();
    expect(activeStoredBook().assets).toHaveLength(0);
  });

  it("rejects an unsupported image payload after file reading", async () => {
    class MismatchedFileReader extends EventTarget {
      result: string | ArrayBuffer | null = null;

      readAsDataURL() {
        this.result = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
        this.dispatchEvent(new Event("load"));
      }
    }

    vi.stubGlobal("FileReader", MismatchedFileReader as unknown as typeof FileReader);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["spoofed"], "spoofed.png", { type: "image/png" })] }
    });

    expect(await screen.findByText("Use a PNG, JPEG, GIF, or WebP image.")).toBeInTheDocument();
    expect(editor.querySelector("img")).toBeNull();
    expect(activeStoredBook().assets).toHaveLength(0);
  });

  it("reports when the editor rejects an otherwise valid image insertion", async () => {
    class MockFileReader extends EventTarget {
      result: string | ArrayBuffer | null = null;

      readAsDataURL() {
        this.result = "data:image/png;base64,rejected";
        this.dispatchEvent(new Event("load"));
      }
    }

    class ImmediateImage {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }

    vi.stubGlobal("FileReader", MockFileReader as unknown as typeof FileReader);
    vi.stubGlobal("Image", ImmediateImage as unknown as typeof Image);

    const book = createBlankBook();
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
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();
    expect(activeEditor).not.toBeNull();
    const rejectedChain = {
      focus: () => rejectedChain,
      setTextSelection: () => rejectedChain,
      setImage: () => rejectedChain,
      run: () => false
    };
    const chainSpy = vi.spyOn(activeEditor!, "chain").mockReturnValue(rejectedChain as never);

    try {
      fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
      fireEvent.change(fileInput!, {
        target: { files: [new File(["image"], "rejected.png", { type: "image/png" })] }
      });

      expect(await screen.findByText("Could not insert image.")).toBeInTheDocument();
      expect(screen.queryByText("Image inserted.")).not.toBeInTheDocument();
      expect(editor.querySelector("img")).toBeNull();
    } finally {
      chainSpy.mockRestore();
    }
  });

  it("cancels a pending image read when returning to the bookshelf", async () => {
    let pendingReader: PendingFileReader | null = null;

    class PendingFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 0;
      abort = vi.fn(() => {
        this.readyState = 2;
      });

      readAsDataURL() {
        this.readyState = PendingFileReader.LOADING;
        pendingReader = this;
      }
    }

    vi.stubGlobal("FileReader", PendingFileReader as unknown as typeof FileReader);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["image"], "pending.png", { type: "image/png" })] }
    });
    expect(pendingReader).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Bookshelf" }));

    await waitFor(() => expect(screen.queryByLabelText("Chapter editor")).not.toBeInTheDocument());
    expect(pendingReader!.abort).toHaveBeenCalledTimes(1);
  });

  it("lets a newer image selection supersede a pending image task", async () => {
    const readers: ControlledFileReader[] = [];

    class ControlledFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 0;
      abort = vi.fn(() => {
        this.readyState = 2;
      });

      readAsDataURL() {
        this.readyState = ControlledFileReader.LOADING;
        readers.push(this);
      }

      finish(dataUrl: string) {
        this.readyState = 2;
        this.result = dataUrl;
        this.dispatchEvent(new Event("load"));
      }
    }

    class ImmediateImage {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }

    vi.stubGlobal("FileReader", ControlledFileReader as unknown as typeof FileReader);
    vi.stubGlobal("Image", ImmediateImage as unknown as typeof Image);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["first"], "first.png", { type: "image/png" })] }
    });
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["second"], "second.png", { type: "image/png" })] }
    });
    expect(readers).toHaveLength(2);

    act(() => {
      readers[0].finish("data:image/png;base64,first");
      readers[1].finish("data:image/png;base64,second");
    });

    await waitFor(() => expect(editor.querySelector('img[alt="second.png"]')).not.toBeNull());
    expect(editor.querySelector('img[alt="first.png"]')).toBeNull();
    expect(readers[0].abort).toHaveBeenCalledTimes(1);
  });

  it("invalidates a pending image task when a newer picker is opened and canceled", async () => {
    let pendingReader: ControlledFileReader | null = null;

    class ControlledFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 0;
      abort = vi.fn(() => {
        this.readyState = 2;
      });

      readAsDataURL() {
        this.readyState = ControlledFileReader.LOADING;
        pendingReader = this;
      }

      finish() {
        this.readyState = 2;
        this.result = "data:image/png;base64,stale";
        this.dispatchEvent(new Event("load"));
      }
    }

    vi.stubGlobal("FileReader", ControlledFileReader as unknown as typeof FileReader);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const imageButton = screen.getByRole("button", { name: "Insert image" });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(imageButton);
    fireEvent.change(fileInput!, {
      target: { files: [new File(["stale"], "stale.png", { type: "image/png" })] }
    });
    expect(pendingReader).not.toBeNull();

    fireEvent.click(imageButton);
    expect(pendingReader!.abort).toHaveBeenCalledTimes(1);
    fireEvent(window, new Event("focus"));
    expect(await screen.findByText("No image selected.")).toBeInTheDocument();

    act(() => pendingReader!.finish());
    expect(editor.querySelector("img")).toBeNull();
    expect(activeStoredBook().assets).toHaveLength(0);
  });

  it("cancels a pending image task when edit mode changes", async () => {
    let pendingReader: ControlledFileReader | null = null;

    class ControlledFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 0;
      abort = vi.fn(() => {
        this.readyState = 2;
      });

      readAsDataURL() {
        this.readyState = ControlledFileReader.LOADING;
        pendingReader = this;
      }

      finish() {
        this.readyState = 2;
        this.result = "data:image/png;base64,stale-mode";
        this.dispatchEvent(new Event("load"));
      }
    }

    class ImmediateImage {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }

    vi.stubGlobal("FileReader", ControlledFileReader as unknown as typeof FileReader);
    vi.stubGlobal("Image", ImmediateImage as unknown as typeof Image);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["stale"], "stale-mode.png", { type: "image/png" })] }
    });
    expect(pendingReader).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    await waitFor(() => expect(screen.queryByLabelText("Chapter editor")).not.toBeInTheDocument());
    expect(pendingReader!.abort).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Image insertion canceled because the editing target changed.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Chapter" }));
    await screen.findByLabelText("Chapter editor");
    await act(async () => {
      pendingReader!.finish();
      await Promise.resolve();
    });

    expect(editor.querySelector("img")).toBeNull();
    expect(activeStoredBook().assets).toHaveLength(0);
  });

  it("ignores a file chosen after the image target changed", async () => {
    const readAsDataURL = vi.fn();

    class ControlledFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 0;
      abort = vi.fn();
      readAsDataURL = readAsDataURL;
    }

    vi.stubGlobal("FileReader", ControlledFileReader as unknown as typeof FileReader);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    await waitFor(() => expect(screen.queryByLabelText("Chapter editor")).not.toBeInTheDocument());

    fireEvent.change(fileInput!, {
      target: { files: [new File(["stale"], "stale-after-switch.png", { type: "image/png" })] }
    });

    expect(readAsDataURL).not.toHaveBeenCalled();
    expect(await screen.findByText("Image insertion canceled because the editing target changed.")).toBeInTheDocument();
    expect(activeStoredBook().assets).toHaveLength(0);
  });

  it("cancels a pending image task when focus leaves the editor for the title", async () => {
    let pendingReader: ControlledFileReader | null = null;

    class ControlledFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 0;
      abort = vi.fn(() => {
        this.readyState = 2;
      });

      readAsDataURL() {
        this.readyState = ControlledFileReader.LOADING;
        pendingReader = this;
      }

      finish() {
        this.readyState = 2;
        this.result = "data:image/png;base64,stale-title";
        this.dispatchEvent(new Event("load"));
      }
    }

    vi.stubGlobal("FileReader", ControlledFileReader as unknown as typeof FileReader);

    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta", html: "Alpha beta" }];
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
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();
    expect(activeEditor).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["stale"], "stale-title.png", { type: "image/png" })] }
    });
    expect(pendingReader).not.toBeNull();

    act(() => screen.getByLabelText("Chapter title").focus());

    await waitFor(() => expect(pendingReader!.abort).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Image insertion canceled because the editing target changed.")).toBeInTheDocument();

    act(() => editor.focus());
    act(() => {
      activeEditor!.commands.insertContent(" changed");
    });
    await waitFor(() =>
      expect(screen.queryByText("Image insertion canceled because the editing target changed.")).not.toBeInTheDocument()
    );
    act(() => pendingReader!.finish());

    expect(editor.querySelector("img")).toBeNull();
  });

  it("cancels a pending image task when the manuscript changes", async () => {
    let pendingReader: ControlledFileReader | null = null;

    class ControlledFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 0;
      abort = vi.fn(() => {
        this.readyState = 2;
      });

      readAsDataURL() {
        this.readyState = ControlledFileReader.LOADING;
        pendingReader = this;
      }

      finish() {
        this.readyState = 2;
        this.result = "data:image/png;base64,stale-document";
        this.dispatchEvent(new Event("load"));
      }
    }

    vi.stubGlobal("FileReader", ControlledFileReader as unknown as typeof FileReader);

    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta", html: "Alpha beta" }];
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
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();
    expect(activeEditor).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["stale"], "stale-document.png", { type: "image/png" })] }
    });
    expect(pendingReader).not.toBeNull();

    act(() => {
      activeEditor!.commands.insertContent(" changed");
    });

    await waitFor(() => expect(pendingReader!.abort).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Image insertion canceled because the manuscript changed.")).toBeInTheDocument();

    act(() => pendingReader!.finish());
    expect(editor.querySelector("img")).toBeNull();
  });

  it("ignores a superseded image task that is already loading dimensions", async () => {
    const pendingImages: PendingImage[] = [];

    class ImmediateFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 2;

      readAsDataURL(file: File) {
        this.result = `data:image/png;base64,${file.name}`;
        this.dispatchEvent(new Event("load"));
      }
    }

    class PendingImage {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        pendingImages.push(this);
      }
    }

    vi.stubGlobal("FileReader", ImmediateFileReader as unknown as typeof FileReader);
    vi.stubGlobal("Image", PendingImage as unknown as typeof Image);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["first"], "first.png", { type: "image/png" })] }
    });
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["second"], "second.png", { type: "image/png" })] }
    });
    expect(pendingImages).toHaveLength(2);

    await act(async () => {
      pendingImages[0].onload?.();
      pendingImages[1].onload?.();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(editor.querySelector('img[alt="second.png"]')).not.toBeNull();
      expect(editor.querySelector('img[alt="first.png"]')).toBeNull();
      expect(activeStoredBook().assets).toMatchObject([{ name: "second.png" }]);
    });
  });

  it("does not finish image insertion after the toolbar unmounts during dimension loading", async () => {
    let pendingImage: PendingImage | null = null;

    class ImmediateFileReader extends EventTarget {
      static readonly LOADING = 1;
      result: string | ArrayBuffer | null = null;
      readyState = 2;

      readAsDataURL() {
        this.result = "data:image/png;base64,pending-dimensions";
        this.dispatchEvent(new Event("load"));
      }
    }

    class PendingImage {
      naturalWidth = 320;
      naturalHeight = 240;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        pendingImage = this;
      }
    }

    vi.stubGlobal("FileReader", ImmediateFileReader as unknown as typeof FileReader);
    vi.stubGlobal("Image", PendingImage as unknown as typeof Image);

    const book = createBlankBook();
    const view = render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ManuscriptEditor />
          <EditorToolbar />
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["image"], "pending-dimensions.png", { type: "image/png" })] }
    });
    expect(pendingImage).not.toBeNull();

    view.rerender(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ManuscriptEditor />
        </EditorBridgeProvider>
      </BookProvider>
    );
    await act(async () => {
      pendingImage!.onload?.();
      await Promise.resolve();
    });

    expect(editor.querySelector("img")).toBeNull();
  });

  it("clears a queued picker cancel when the toolbar unmounts", async () => {
    const book = createBlankBook();
    const view = render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ManuscriptEditor />
          <EditorToolbar />
        </EditorBridgeProvider>
      </BookProvider>
    );

    await screen.findByLabelText("Chapter editor");
    vi.useFakeTimers();

    try {
      fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
      act(() => window.dispatchEvent(new Event("focus")));
      expect(vi.getTimerCount()).toBe(1);

      view.rerender(
        <BookProvider initialBook={book}>
          <EditorBridgeProvider>
            <ManuscriptEditor />
          </EditorBridgeProvider>
        </BookProvider>
      );

      expect(vi.getTimerCount()).toBe(0);
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });

  it("inserts toolbar images at the saved editor selection after toolbar focus changes", async () => {
    class MockFileReader extends EventTarget {
      result: string | ArrayBuffer | null = null;

      readAsDataURL() {
        this.result = "data:image/png;base64,selected";
        this.dispatchEvent(new Event("load"));
      }
    }

    vi.stubGlobal("FileReader", MockFileReader as unknown as typeof FileReader);

    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    selectEditorText(editor, "beta");
    const imageButton = screen.getByRole("button", { name: "Insert image" });
    imageButton.focus();
    fireEvent.click(imageButton);
    fireEvent.change(fileInput!, {
      target: { files: [new File(["image"], "selection.png", { type: "image/png" })] }
    });

    await waitFor(() => {
      const html = editorHtml(editor);
      expect(html).toMatch(/Alpha[\s\S]*<img[\s\S]*gamma/);
      expect(html).not.toContain("beta");
      expect(html).toContain('alt="selection.png"');
    });
  });

  it("inserts toolbar images at the saved editor selection after the editor selection collapses on blur", async () => {
    class MockFileReader extends EventTarget {
      result: string | ArrayBuffer | null = null;

      readAsDataURL() {
        this.result = "data:image/png;base64,blurred-selection";
        this.dispatchEvent(new Event("load"));
      }
    }

    vi.stubGlobal("FileReader", MockFileReader as unknown as typeof FileReader);

    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    let activeEditor: Editor | null = null;
    const captureEditor = (editor: Editor | null) => {
      activeEditor = editor;
    };

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <EditorProbe onEditor={captureEditor} />
          <EditorToolbar />
          <ManuscriptEditor />
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();
    expect(activeEditor).not.toBeNull();

    selectEditorText(editor, "beta");
    const imageButton = screen.getByRole("button", { name: "Insert image" });
    imageButton.focus();
    act(() => {
      const docEnd = activeEditor!.state.doc.content.size;
      activeEditor!.view.dispatch(activeEditor!.state.tr.setSelection(TextSelection.near(activeEditor!.state.doc.resolve(docEnd), -1)));
    });

    fireEvent.click(imageButton);
    fireEvent.change(fileInput!, {
      target: { files: [new File(["image"], "blurred-selection.png", { type: "image/png" })] }
    });

    await waitFor(() => {
      const html = editorHtml(editor);
      expect(html).toMatch(/Alpha[\s\S]*<img[\s\S]*gamma/);
      expect(html).not.toContain("beta");
      expect(html).toContain('alt="blurred-selection.png"');
    });
  });

  it("preserves toolbar image asset metadata across undo and redo", async () => {
    class MockFileReader extends EventTarget {
      result: string | ArrayBuffer | null = null;

      readAsDataURL() {
        this.result = "data:image/jpeg;base64,toolbar-redo";
        this.dispatchEvent(new Event("load"));
      }
    }

    class MockImage {
      naturalWidth = 640;
      naturalHeight = 480;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }

    vi.stubGlobal("FileReader", MockFileReader as unknown as typeof FileReader);
    vi.stubGlobal("Image", MockImage as unknown as typeof Image);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["image"], "cover-map.jpg", { type: "image/jpeg" })] }
    });

    await waitFor(() => {
      const asset = activeStoredBook().assets[0];
      expect(editorHtml(editor)).toContain('data-asset-id="asset-');
      expect(asset).toMatchObject({
        name: "cover-map.jpg",
        mimeType: "image/jpeg",
        dataUrl: "data:image/jpeg;base64,toolbar-redo",
        width: 640,
        height: 480
      });
    });
    expect(await screen.findByText("Image inserted.")).toBeInTheDocument();

    act(() => screen.getByLabelText("Chapter title").focus());
    await waitFor(() => expect(screen.queryByText("Image inserted.")).not.toBeInTheDocument());
    act(() => editor.focus());
    await waitFor(() => expect(screen.getByRole("button", { name: "Find and replace" })).not.toBeDisabled());

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(editorHtml(editor)).not.toContain('data-asset-id="asset-');
      expect(activeStoredBook().assets).toHaveLength(0);
      expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
      expect(screen.queryByText("Image inserted.")).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => {
      const asset = activeStoredBook().assets[0];
      expect(editorHtml(editor)).toContain('data-asset-id="asset-');
      expect(asset).toMatchObject({
        name: "cover-map.jpg",
        mimeType: "image/jpeg",
        dataUrl: "data:image/jpeg;base64,toolbar-redo",
        width: 640,
        height: 480
      });
    });
  });

  it("reports image upload cancel and read failure", async () => {
    class FailingFileReader extends EventTarget {
      result: string | ArrayBuffer | null = null;

      readAsDataURL() {
        this.dispatchEvent(new Event("error"));
      }
    }

    vi.stubGlobal("FileReader", FailingFileReader as unknown as typeof FileReader);

    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    expect(await screen.findByText("Choose an image file to insert.")).toBeInTheDocument();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    expect(await screen.findByText("No image selected.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["broken"], "broken.png", { type: "image/png" })] }
    });
    expect(await screen.findByText("Could not read image.")).toBeInTheDocument();
  });

  it("keeps an explicit empty-file picker cancel settled across mode changes", async () => {
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, { target: { files: [] } });
    expect(await screen.findByText("No image selected.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Read" }));
    await waitFor(() => expect(screen.queryByLabelText("Chapter editor")).not.toBeInTheDocument());
    expect(screen.getByText("No image selected.")).toBeInTheDocument();
    expect(screen.queryByText("Image insertion canceled because the editing target changed.")).not.toBeInTheDocument();
  });

  it("reports a canceled image picker after a previous successful image insert", async () => {
    class MockFileReader extends EventTarget {
      result: string | ArrayBuffer | null = null;

      readAsDataURL() {
        this.result = "data:image/png;base64,selected";
        this.dispatchEvent(new Event("load"));
      }
    }

    vi.stubGlobal("FileReader", MockFileReader as unknown as typeof FileReader);

    const book = createBlankBook();
    book.chapters[0].content = [{ id: "body-1", type: "paragraph", text: "Alpha beta gamma", html: "Alpha beta gamma" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();

    selectEditorText(editor, "beta");
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    fireEvent.change(fileInput!, {
      target: { files: [new File(["image"], "first.png", { type: "image/png" })] }
    });
    expect(await screen.findByText("Image inserted.")).toBeInTheDocument();

    placeCursorAfterEditorText(editor, "gamma");
    const insertImage = screen.getByRole("button", { name: "Insert image" });
    await waitFor(() => expect(insertImage).not.toBeDisabled());
    fireEvent.click(insertImage);
    expect(await screen.findByText("Choose an image file to insert.")).toBeInTheDocument();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(await screen.findByText("No image selected.")).toBeInTheDocument();
  });

  it("edits selected image properties without stealing text input focus", async () => {
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ];
    book.chapters[0].content = [
      {
        id: "img1",
        type: "image",
        assetId: "asset-map",
        alt: "Original alt"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const image = editor.querySelector("img");
    expect(image).not.toBeNull();

    fireEvent.mouseDown(image!);
    fireEvent.click(image!);

    expect(await screen.findByRole("dialog", { name: "Image properties" })).toBeInTheDocument();
    const altInput = screen.getByLabelText("Image alt text");
    expect(altInput).toHaveFocus();
    altInput.focus();
    fireEvent.change(altInput, { target: { value: "Updated alt" } });
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(altInput).toHaveFocus();

    const captionInput = screen.getByLabelText("Image caption");
    captionInput.focus();
    fireEvent.change(captionInput, { target: { value: "Map caption" } });
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(captionInput).toHaveFocus();

    fireEvent.change(screen.getByLabelText("Image display width"), { target: { value: "medium" } });

    await waitFor(() => {
      expect(editorHtml(editor)).toContain('alt="Updated alt"');
      expect(editorHtml(editor)).toContain('data-caption="Map caption"');
      expect(editorHtml(editor)).toContain('data-display-width="medium"');
    });
  });

  it("closes image properties with Escape from the alt text field", async () => {
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ];
    book.chapters[0].content = [{ id: "img1", type: "image", assetId: "asset-map", alt: "" }];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const image = editor.querySelector("img");
    expect(image).not.toBeNull();

    fireEvent.mouseDown(image!);
    fireEvent.click(image!);

    const altInput = await screen.findByLabelText("Image alt text");
    expect(altInput).toHaveFocus();
    fireEvent.keyDown(altInput, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Image properties" })).not.toBeInTheDocument();
  });

  it.each([
    ["Windows", "Win32", { key: "z", code: "KeyZ", ctrlKey: true }, { key: "y", code: "KeyY", ctrlKey: true }],
    ["macOS", "MacIntel", { key: "z", code: "KeyZ", metaKey: true }, { key: "z", code: "KeyZ", metaKey: true, shiftKey: true }]
  ] as const)("routes image text field history through the editor on %s", async (_label, platform, undoShortcut, redoShortcut) => {
    const restoreEditorGeometry = stubEditorGeometry();
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ];
    book.chapters[0].content = [{ id: "img1", type: "image", assetId: "asset-map", alt: "Original alt" }];
    seedBook(book);

    try {
      render(<App />);
      openEditorFromShelf();

      const editor = await screen.findByLabelText("Chapter editor");
      const image = editor.querySelector("img");
      expect(image).not.toBeNull();
      fireEvent.mouseDown(image!);
      fireEvent.click(image!);

      const altInput = await screen.findByLabelText("Image alt text");
      altInput.focus();
      fireEvent.change(altInput, { target: { value: "Updated alt" } });
      await waitFor(() => expect(editor.querySelector("img")).toHaveAttribute("alt", "Updated alt"));

      const composingUndo = new KeyboardEvent("keydown", {
        ...undoShortcut,
        bubbles: true,
        cancelable: true
      });
      Object.defineProperty(composingUndo, "isComposing", { value: true });
      act(() => altInput.dispatchEvent(composingUndo));
      expect(composingUndo.defaultPrevented).toBe(false);
      expect(altInput).toHaveValue("Updated alt");
      expect(editor.querySelector("img")).toHaveAttribute("alt", "Updated alt");

      fireEvent.keyDown(altInput, { ...undoShortcut });
      await waitFor(() => {
        expect(altInput).toHaveValue("Original alt");
        expect(editor.querySelector("img")).toHaveAttribute("alt", "Original alt");
        expect(altInput).toHaveFocus();
      });

      fireEvent.keyDown(altInput, { ...redoShortcut });
      await waitFor(() => {
        expect(altInput).toHaveValue("Updated alt");
        expect(editor.querySelector("img")).toHaveAttribute("alt", "Updated alt");
        expect(altInput).toHaveFocus();
      });
    } finally {
      platformSpy.mockRestore();
      restoreEditorGeometry();
    }
  });

  it("separates image text fields and width changes on blur", async () => {
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ];
    book.chapters[0].content = [
      {
        id: "img1",
        type: "image",
        assetId: "asset-map",
        alt: "Original alt"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const image = editor.querySelector("img");
    expect(image).not.toBeNull();

    fireEvent.mouseDown(image!);
    fireEvent.click(image!);

    expect(await screen.findByRole("dialog", { name: "Image properties" })).toBeInTheDocument();
    const altInput = screen.getByLabelText("Image alt text");
    altInput.focus();
    fireEvent.change(altInput, { target: { value: "Updated" } });
    fireEvent.change(altInput, { target: { value: "Updated alt" } });
    fireEvent.blur(altInput);

    const captionInput = screen.getByLabelText("Image caption");
    captionInput.focus();
    fireEvent.change(captionInput, { target: { value: "Map" } });
    fireEvent.change(captionInput, { target: { value: "Map caption" } });
    fireEvent.blur(captionInput);
    fireEvent.change(screen.getByLabelText("Image display width"), { target: { value: "medium" } });

    await waitFor(() => {
      expect(editor.querySelector("img")).toHaveAttribute("alt", "Updated alt");
      expect(editorHtml(editor)).toContain('data-caption="Map caption"');
      expect(editorHtml(editor)).toContain('data-display-width="medium"');
    });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(editor.querySelector("img")).toHaveAttribute("alt", "Updated alt");
      expect(editorHtml(editor)).toContain('data-caption="Map caption"');
      expect(editorHtml(editor)).not.toContain('data-display-width="medium"');
    });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(editor.querySelector("img")).toHaveAttribute("alt", "Updated alt");
      expect(editorHtml(editor)).not.toContain("data-caption=");
    });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editor.querySelector("img")).toHaveAttribute("alt", "Original alt"));

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => {
      expect(editor.querySelector("img")).toHaveAttribute("alt", "Updated alt");
      expect(editorHtml(editor)).not.toContain("data-caption=");
      expect(editorHtml(editor)).not.toContain('data-display-width="medium"');
    });

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editorHtml(editor)).toContain('data-caption="Map caption"'));

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editorHtml(editor)).toContain('data-display-width="medium"'));
  });

  it("does not split image property history when the selected width already matches", async () => {
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ];
    book.chapters[0].content = [
      {
        id: "img1",
        type: "image",
        assetId: "asset-map",
        alt: "Map",
        displayWidth: "medium"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const image = editor.querySelector("img");
    expect(image).not.toBeNull();
    fireEvent.mouseDown(image!);
    fireEvent.click(image!);

    const width = await screen.findByLabelText("Image display width");
    expect(width).toHaveValue("medium");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    const alt = screen.getByLabelText("Image alt text");
    fireEvent.change(alt, { target: { value: "First edit" } });
    fireEvent.change(width, { target: { value: "medium" } });
    fireEvent.change(alt, { target: { value: "Second edit" } });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editor.querySelector("img")).toHaveAttribute("alt", "Map"));
  });

  it("deletes selected images from the toolbar", async () => {
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ];
    book.chapters[0].content = [
      {
        id: "img1",
        type: "image",
        assetId: "asset-map",
        alt: "Original alt"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const image = editor.querySelector("img");
    expect(image).not.toBeNull();

    fireEvent.mouseDown(image!);
    fireEvent.click(image!);

    expect(await screen.findByRole("dialog", { name: "Image properties" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete image" }));

    await waitFor(() => {
      expect(editor.querySelector("img")).toBeNull();
      expect(editorHtml(editor)).not.toContain('data-asset-id="asset-map"');
    });

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem("kdp-editor.projects") ?? "[]");
      expect(JSON.stringify(stored[0].book.chapters[0].content)).not.toContain('"type":"image"');
      expect(JSON.stringify(stored[0].book.assets)).not.toContain('"id":"asset-map"');
    });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() => {
      expect(editor.querySelector("img")).not.toBeNull();
      const stored = JSON.parse(localStorage.getItem("kdp-editor.projects") ?? "[]");
      expect(JSON.stringify(stored[0].book.chapters[0].content)).toContain('"type":"image"');
      expect(JSON.stringify(stored[0].book.assets)).toContain('"id":"asset-map"');
    });
  });

  it("keeps rapid image deletion separate from the preceding property edit", async () => {
    const book = createBlankBook();
    book.assets = [
      {
        id: "asset-map",
        name: "map.png",
        mimeType: "image/png",
        dataUrl: "data:image/png;base64,abc"
      }
    ];
    book.chapters[0].content = [
      {
        id: "img1",
        type: "image",
        assetId: "asset-map",
        alt: "Original alt"
      }
    ];
    seedBook(book);

    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    const image = editor.querySelector("img");
    expect(image).not.toBeNull();

    fireEvent.mouseDown(image!);
    fireEvent.click(image!);

    expect(await screen.findByRole("dialog", { name: "Image properties" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Image alt text"), { target: { value: "Updated alt" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete image" }));
    await waitFor(() => expect(editor.querySelector("img")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editor.querySelector("img")).toHaveAttribute("alt", "Updated alt"));

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editor.querySelector("img")).toHaveAttribute("alt", "Original alt"));

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editor.querySelector("img")).toHaveAttribute("alt", "Updated alt"));

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editor.querySelector("img")).toBeNull());
  });

  it("edits selected tables from the toolbar", async () => {
    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    fireEvent.click(editor);
    await waitFor(() => expect(screen.getByRole("button", { name: "Insert table" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Insert table" }));

    await waitFor(() => expect(editor.querySelectorAll("table tr")).toHaveLength(3));
    expect(await screen.findByRole("group", { name: "Table tools" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add row after" }));
    await waitFor(() => expect(editor.querySelectorAll("table tr")).toHaveLength(4));

    fireEvent.click(screen.getByRole("button", { name: "Add column after" }));
    await waitFor(() => expect(editor.querySelector("table tr")?.children).toHaveLength(4));

    fireEvent.click(screen.getByRole("button", { name: "Toggle header row" }));
    await waitFor(() => expect(editor.querySelectorAll("table th").length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    await waitFor(() => expect(editor.querySelectorAll("table tr")).toHaveLength(3));

    fireEvent.click(screen.getByRole("button", { name: "Delete column" }));
    await waitFor(() => expect(editor.querySelector("table tr")?.children).toHaveLength(3));

    fireEvent.click(screen.getByRole("button", { name: "Delete table" }));
    await waitFor(() => expect(editor.querySelector("table")).toBeNull());
  });

  it("disables block insert tools while editing a table", async () => {
    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    fireEvent.click(editor);
    await waitFor(() => expect(screen.getByRole("button", { name: "Insert table" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Insert table" }));

    expect(await screen.findByRole("group", { name: "Table tools" })).toBeInTheDocument();
    await waitFor(() => {
      [
        "Insert image",
        "Insert table",
        "Page break",
        "Insert scene break",
        "Insert ornamental break",
        "Insert poem block",
        "Insert written note",
        "Insert text message block",
        "Divider"
      ].forEach((name) => expect(screen.getByRole("button", { name })).toBeDisabled());
      expect(screen.getByRole("button", { name: "Ordered list" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Unordered list" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Block quote" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Insert footnote" })).not.toBeDisabled();
    });
  });

  it("preserves a multi-cell selection when deleting table rows from the toolbar", async () => {
    const book = createBlankBook();
    let activeEditor: Editor | null = null;
    const captureEditor = (editor: Editor | null) => {
      activeEditor = editor;
    };

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <EditorProbe onEditor={captureEditor} />
          <EditorToolbar />
          <ManuscriptEditor />
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editorElement = await screen.findByLabelText("Chapter editor");
    fireEvent.click(editorElement);
    await waitFor(() => expect(screen.getByRole("button", { name: "Insert table" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Insert table" }));
    await waitFor(() => expect(editorElement.querySelectorAll("table tr")).toHaveLength(3));
    expect(activeEditor).not.toBeNull();

    const cellPositions: number[] = [];
    activeEditor!.state.doc.descendants((node, pos) => {
      if (node.type.name === "tableCell") cellPositions.push(pos);
    });
    expect(cellPositions).toHaveLength(9);

    act(() => {
      activeEditor!.view.focus();
      activeEditor!.view.dispatch(
        activeEditor!.state.tr.setSelection(CellSelection.create(activeEditor!.state.doc, cellPositions[0], cellPositions[5]))
      );
    });

    await waitFor(() => expect(screen.getByRole("button", { name: "Delete row" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Delete row" }));
    await waitFor(() => expect(editorElement.querySelectorAll("table tr")).toHaveLength(1));

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editorElement.querySelectorAll("table tr")).toHaveLength(3));

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editorElement.querySelectorAll("table tr")).toHaveLength(1));
  });

  it("disables table deletion commands when every row or column is selected", async () => {
    const book = createBlankBook();
    let activeEditor: Editor | null = null;
    const captureEditor = (editor: Editor | null) => {
      activeEditor = editor;
    };

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <EditorProbe onEditor={captureEditor} />
          <EditorToolbar />
          <ManuscriptEditor />
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editorElement = await screen.findByLabelText("Chapter editor");
    fireEvent.click(editorElement);
    await waitFor(() => expect(screen.getByRole("button", { name: "Insert table" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Insert table" }));
    await waitFor(() => expect(editorElement.querySelectorAll("table tr")).toHaveLength(3));
    expect(activeEditor).not.toBeNull();

    const cellPositions: number[] = [];
    activeEditor!.state.doc.descendants((node, pos) => {
      if (node.type.name === "tableCell") cellPositions.push(pos);
    });

    act(() => {
      activeEditor!.view.focus();
      activeEditor!.view.dispatch(
        activeEditor!.state.tr.setSelection(CellSelection.create(activeEditor!.state.doc, cellPositions[0], cellPositions[1]))
      );
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete column" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Delete column" }));
    await waitFor(() => expect(editorElement.querySelector("table tr")?.children).toHaveLength(1));

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editorElement.querySelector("table tr")?.children).toHaveLength(3));

    act(() => {
      const positions: number[] = [];
      activeEditor!.state.doc.descendants((node, pos) => {
        if (node.type.name === "tableCell") positions.push(pos);
      });
      activeEditor!.view.focus();
      activeEditor!.view.dispatch(
        activeEditor!.state.tr.setSelection(CellSelection.create(activeEditor!.state.doc, positions[0], positions[2]))
      );
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete column" })).toBeDisabled());

    act(() => {
      const positions: number[] = [];
      activeEditor!.state.doc.descendants((node, pos) => {
        if (node.type.name === "tableCell") positions.push(pos);
      });
      activeEditor!.view.focus();
      activeEditor!.view.dispatch(
        activeEditor!.state.tr.setSelection(CellSelection.create(activeEditor!.state.doc, positions[0], positions[6]))
      );
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete row" })).toBeDisabled());
  });

  it("keeps rapid table row and column additions as separate history steps", async () => {
    render(<App />);
    openEditorFromShelf();

    const editor = await screen.findByLabelText("Chapter editor");
    fireEvent.click(editor);
    await waitFor(() => expect(screen.getByRole("button", { name: "Insert table" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Insert table" }));
    await waitFor(() => expect(editor.querySelectorAll("table tr")).toHaveLength(3));

    fireEvent.click(await screen.findByRole("button", { name: "Add row after" }));
    await waitFor(() => expect(editor.querySelectorAll("table tr")).toHaveLength(4));
    fireEvent.click(screen.getByRole("button", { name: "Add column after" }));
    await waitFor(() => expect(editor.querySelector("table tr")?.children).toHaveLength(4));

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => {
      expect(editor.querySelectorAll("table tr")).toHaveLength(4);
      expect(editor.querySelector("table tr")?.children).toHaveLength(3);
    });

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editor.querySelectorAll("table tr")).toHaveLength(3));

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editor.querySelector("table")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editor.querySelectorAll("table tr")).toHaveLength(3));

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editor.querySelectorAll("table tr")).toHaveLength(4));

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editor.querySelector("table tr")?.children).toHaveLength(4));

    fireEvent.click(screen.getByRole("button", { name: "Toggle header row" }));
    await waitFor(() => expect(editor.querySelectorAll("table th").length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Delete table" }));
    await waitFor(() => expect(editor.querySelector("table")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editor.querySelectorAll("table th").length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(editor.querySelectorAll("table th")).toHaveLength(0));

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editor.querySelectorAll("table th").length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    await waitFor(() => expect(editor.querySelector("table")).toBeNull());
  });

  it("renders board mode and jumps from a board card back to chapter editing", async () => {
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByRole("button", { name: "Board" }));

    expect(screen.getByRole("heading", { name: "Story Board" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Open Chapter 1/i }));

    expect(screen.getByLabelText("Chapter title")).toBeInTheDocument();
    expect(screen.getByLabelText("Chapter editor")).toBeInTheDocument();
  });

  it("renders and edits a selected front matter item", async () => {
    render(<App />);
    openEditorFromShelf();

    // Click the "Copyright" front matter item in the outline
    const frontMatterItems = screen.getAllByTestId("front-matter-outline-title");
    const copyrightButton = frontMatterItems.find((el) => el.textContent === "Copyright");
    expect(copyrightButton).toBeDefined();
    fireEvent.click(copyrightButton!);

    // Should now show a front matter editor with front matter title input
    const editor = await screen.findByLabelText("Front matter editor");
    expect(editor).toHaveAttribute("contenteditable", "true");

    const titleInput = screen.getByLabelText("Front matter title");
    expect(titleInput).toBeInTheDocument();
    expect(titleInput).toHaveValue("Copyright");

    // Edit the title
    fireEvent.change(titleInput, { target: { value: "Copyright Notice" } });
    expect(titleInput).toHaveValue("Copyright Notice");
  });

  it("prevents smart typesetting block button labels from becoming mojibake", () => {
    render(<App />);
    openEditorFromShelf();

    const sceneBtn = screen.getByRole("button", { name: "Insert scene break" });
    const ornamentalBtn = screen.getByRole("button", { name: "Insert ornamental break" });
    const poemBtn = screen.getByRole("button", { name: "Insert poem block" });
    const noteBtn = screen.getByRole("button", { name: "Insert written note" });
    const textMsgBtn = screen.getByRole("button", { name: "Insert text message block" });

    expect(sceneBtn.textContent).toBe("Scene");
    expect(ornamentalBtn.textContent).toBe("Ornament");
    expect(poemBtn.textContent).toBe("Poem");
    expect(noteBtn.textContent).toBe("Note");
    expect(textMsgBtn.textContent).toBe("Text");

    [sceneBtn, ornamentalBtn, poemBtn, noteBtn, textMsgBtn].forEach((btn) => {
      expect(btn.textContent ?? "").toMatch(/^[A-Za-z]+$/);
    });
  });
});

describe("markdown paste", () => {
  let restoreEditorGeometry: () => void = () => undefined;

  beforeEach(() => {
    restoreEditorGeometry = stubEditorGeometry();
  });

  afterEach(() => {
    restoreEditorGeometry();
  });

  it("converts pasted Markdown into formatted chapter content", async () => {
    let activeEditor: Editor | null = null;
    render(
      <BookProvider>
        <EditorBridgeProvider>
          <EditorProbe onEditor={(instance) => { activeEditor = instance; }} />
          <EditorToolbar />
          <ManuscriptEditor />
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editorElement = await screen.findByLabelText("Chapter editor");
    expect(activeEditor).not.toBeNull();

    act(() => {
      activeEditor!.commands.selectAll();
      const event = new Event("paste", { bubbles: true, cancelable: true });
      const md = "# Pasted Heading\n\nParagraph with **bold** and *italic*.\n\n- First item\n- Second item";
      Object.defineProperty(event, "clipboardData", {
        value: {
          types: ["text/plain"],
          getData: (type: string) => (type === "text/plain" ? md : "")
        }
      });
      editorElement.dispatchEvent(event);
    });

    await waitFor(() => {
      expect(editorElement.querySelector("h1")?.textContent).toBe("Pasted Heading");
      expect(editorElement.querySelector("strong")?.textContent).toBe("bold");
      expect(editorElement.querySelector("em")?.textContent).toBe("italic");
      expect(editorElement.querySelectorAll("ul li")).toHaveLength(2);
    });
  });

  it("keeps plain-text paste inside a verse block unformatted", async () => {
    let activeEditor: Editor | null = null;
    render(
      <BookProvider>
        <EditorBridgeProvider>
          <EditorProbe onEditor={(instance) => { activeEditor = instance; }} />
          <EditorToolbar />
          <ManuscriptEditor />
        </EditorBridgeProvider>
      </BookProvider>
    );

    const editorElement = await screen.findByLabelText("Chapter editor");
    expect(activeEditor).not.toBeNull();

    act(() => {
      activeEditor!.commands.setVerseBlock("Line one");
    });

    await waitFor(() => expect(editorElement.querySelector('[data-type="verse"]')).not.toBeNull());
    selectEditorText(editorElement, "Line one");

    act(() => {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: {
          types: ["text/plain"],
          getData: (type: string) => (type === "text/plain" ? "# Not a heading" : "")
        }
      });
      editorElement.dispatchEvent(event);
    });

    await waitFor(() => {
      expect(editorElement.querySelector('[data-type="verse"] h1')).toBeNull();
      expect(editorElement.querySelector('[data-type="verse"]')?.textContent).toContain("# Not a heading");
    });
  });
});