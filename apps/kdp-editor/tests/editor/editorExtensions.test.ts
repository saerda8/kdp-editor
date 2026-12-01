import { Editor, type JSONContent } from "@tiptap/core";
import { closeHistory, undoDepth } from "@tiptap/pm/history";
import { NodeSelection } from "@tiptap/pm/state";
import { act, fireEvent, render } from "@testing-library/react";
import { EditorContent } from "@tiptap/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ContentBlock } from "../../src/domain/types";
import { editorExtensions } from "../../src/editor/editorExtensions";
import { blocksToEditorHtml, editorJsonToContentUpdate } from "../../src/editor/editorSerialization";
import { sanitizeEditorHtml } from "../../src/editor/htmlSanitizer";

type TestTextMessageEntry = { sender: string; direction: "incoming" | "outgoing"; text: string };

function textMessageEntries(editor: Editor): TestTextMessageEntry[] {
  const node = editor.getJSON().content?.find((item) => item.type === "textMessage");
  const entries = (node?.attrs as { entries?: TestTextMessageEntry[] } | undefined)?.entries ?? [];
  return entries.map(({ sender, direction, text }) => ({ sender, direction, text }));
}

function stubEditorGeometry() {
  const originalRangeGetClientRects = Range.prototype.getClientRects;
  const originalRangeGetBoundingClientRect = Range.prototype.getBoundingClientRect;
  const originalTextGetClientRects = (Text.prototype as { getClientRects?: () => DOMRectList }).getClientRects;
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

  Object.defineProperty(Text.prototype, "getClientRects", { configurable: true, value: () => [rect] });
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, value: () => [rect] });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, value: () => rect });
  Object.defineProperty(window, "scrollBy", { configurable: true, value: () => undefined });

  return () => {
    Object.defineProperty(window, "scrollBy", { configurable: true, value: originalScrollBy });
    Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, value: originalRangeGetClientRects });
    Object.defineProperty(Range.prototype, "getBoundingClientRect", {
      configurable: true,
      value: originalRangeGetBoundingClientRect
    });
    if (originalTextGetClientRects) {
      Object.defineProperty(Text.prototype, "getClientRects", { configurable: true, value: originalTextGetClientRects });
    } else {
      delete (Text.prototype as { getClientRects?: () => DOMRectList }).getClientRects;
    }
  };
}

function pasteHtml(editor: Editor, html: string) {
  const text = html.replace(/<[^>]*>/g, "");
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      types: ["text/html", "text/plain"],
      getData: (type: string) => {
        if (type === "text/html") return html;
        if (type === "text/plain") return text;
        return "";
      }
    }
  });
  editor.view.dom.dispatchEvent(event);
}

function pastePlainText(editor: Editor, text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      types: ["text/plain"],
      getData: (type: string) => (type === "text/plain" ? text : "")
    }
  });
  editor.view.dom.dispatchEvent(event);
}

function pasteEmptyClipboard(editor: Editor) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      types: [],
      getData: () => ""
    }
  });
  editor.view.dom.dispatchEvent(event);
}

function cutSelection(editor: Editor) {
  const clipboard: Record<string, string> = {};
  const event = new Event("cut", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      clearData: () => {
        Object.keys(clipboard).forEach((key) => delete clipboard[key]);
      },
      setData: (type: string, value: string) => {
        clipboard[type] = value;
      },
      getData: (type: string) => clipboard[type] ?? ""
    }
  });
  editor.view.dom.dispatchEvent(event);
  return clipboard;
}

function dropHtml(editor: Editor, html: string, pos: number) {
  const text = html.replace(/<[^>]*>/g, "");
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clientX", { value: 0 });
  Object.defineProperty(event, "clientY", { value: 0 });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      files: [],
      types: ["text/html", "text/plain"],
      getData: (type: string) => {
        if (type === "text/html") return html;
        if (type === "text/plain" || type === "Text") return text;
        return "";
      }
    }
  });

  const originalPosAtCoords = editor.view.posAtCoords;
  editor.view.posAtCoords = () => ({ pos, inside: -1 });
  try {
    editor.view.dom.dispatchEvent(event);
  } finally {
    editor.view.posAtCoords = originalPosAtCoords;
  }
}

function moveSelectionByDrop(editor: Editor, pos: number) {
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clientX", { value: 0 });
  Object.defineProperty(event, "clientY", { value: 0 });
  Object.defineProperty(event, "dataTransfer", {
    value: {
      files: [],
      types: ["text/html", "text/plain"],
      getData: () => ""
    }
  });

  const originalPosAtCoords = editor.view.posAtCoords;
  editor.view.posAtCoords = () => ({ pos, inside: -1 });
  editor.view.dragging = {
    slice: editor.state.selection.content(),
    move: true
  } as typeof editor.view.dragging;
  try {
    editor.view.dom.dispatchEvent(event);
  } finally {
    editor.view.posAtCoords = originalPosAtCoords;
    editor.view.dragging = null;
  }
}

function selectText(editor: Editor, text: string) {
  let from: number | null = null;

  editor.state.doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return true;
    const index = node.text.indexOf(text);
    if (index === -1) return true;
    from = pos + index;
    return false;
  });

  if (from === null) {
    throw new Error(`Could not find text: ${text}`);
  }

  editor.commands.setTextSelection({ from, to: from + text.length });
}

function selectTopLevelText(editor: Editor, text: string) {
  let from: number | null = null;

  editor.state.doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return true;
    if (editor.state.doc.resolve(pos).depth !== 1) return true;
    const index = node.text.indexOf(text);
    if (index === -1) return true;
    from = pos + index;
    return false;
  });

  if (from === null) {
    throw new Error(`Could not find top-level text: ${text}`);
  }

  editor.commands.setTextSelection({ from, to: from + text.length });
}

function selectBlockContent(editor: Editor, nodeType: "verseBlock" | "writtenNote") {
  let from: number | null = null;
  let to: number | null = null;

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== nodeType) return true;
    node.descendants((child, childPos) => {
      if (!child.isText) return true;
      const textFrom = pos + 1 + childPos;
      from ??= textFrom;
      to = textFrom + child.nodeSize;
      return true;
    });
    return false;
  });

  if (from === null || to === null) {
    throw new Error(`Could not find block: ${nodeType}`);
  }

  editor.commands.setTextSelection({ from, to });
}

function placeCursorInEmptyBlock(
  editor: Editor,
  nodeType: "verseBlock" | "writtenNote" | "tableCell" | "listItem" | "blockquote"
) {
  let at: number | null = null;

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== nodeType) return true;
    node.descendants((child, childPos) => {
      if (!child.isTextblock || child.content.size > 0) return true;
      at = pos + childPos + 2;
      return false;
    });
    return false;
  });

  if (at === null) {
    throw new Error(`Could not find empty block: ${nodeType}`);
  }

  editor.commands.setTextSelection(at);
}

function typeTextThroughInputRules(editor: Editor, text: string) {
  for (const character of text) {
    const { from, to } = editor.state.selection;
    let handled = false;
    editor.view.someProp("handleTextInput", (handler) => {
      if (!handler(editor.view, from, to, character, () => editor.state.tr.insertText(character, from, to))) return false;
      handled = true;
      return true;
    });
    if (!handled) editor.view.dispatch(editor.state.tr.insertText(character, from, to));
  }
}

function editorKeyEventResult(editor: Editor, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  let handled = false;

  editor.view.someProp("handleKeyDown", (handler) => {
    if (!handler(editor.view, event)) return false;
    handled = true;
    return true;
  });

  return { event, handled };
}

function pressEditorKey(editor: Editor, key: string, init: KeyboardEventInit = {}) {
  return editorKeyEventResult(editor, key, init).handled;
}

function placeCursorAtTextEdge(editor: Editor, text: string, edge: "before" | "after") {
  let at: number | null = null;

  editor.state.doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return true;
    const index = node.text.indexOf(text);
    if (index === -1) return true;
    at = pos + index + (edge === "after" ? text.length : 0);
    return false;
  });

  if (at === null) {
    throw new Error(`Could not find text: ${text}`);
  }

  editor.commands.setTextSelection(at);
}

function footnoteReferenceAttrs(editor: Editor) {
  const paragraph = editor.getJSON().content?.find((node) => node.type === "paragraph");
  const footnote = paragraph?.content?.find(
    (node): node is JSONContent & { attrs: Record<string, unknown> } => node.type === "footnoteReference"
  );
  return footnote?.attrs;
}

function withoutBlockIds(html: string): string {
  const document = new DOMParser().parseFromString(html, "text/html");
  document.body.querySelectorAll("[data-block-id]").forEach((element) => element.removeAttribute("data-block-id"));
  return document.body.innerHTML;
}

function assignedTopLevelBlockIds(editor: Editor): string[] {
  return (editor.getJSON().content ?? [])
    .map((node) => node.attrs?.blockId)
    .filter((blockId): blockId is string => typeof blockId === "string" && Boolean(blockId));
}

describe("editorExtensions", () => {
  it("supports heading level 4 in the editor schema", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Minor section</p>"
    });

    expect(editor.commands.setHeading({ level: 4 })).toBe(true);
    expect(withoutBlockIds(editor.getHTML())).toContain("<h4>Minor section</h4>");

    editor.destroy();
  });

  it.each([
    {
      label: "heading in verse",
      content: '<div data-type="verse"><p>Verse line</p></div>',
      text: "Verse line",
      shortcut: "Mod-Alt-2",
      forbiddenNode: "heading"
    },
    {
      label: "list in written note",
      content: '<div data-type="written-note"><h3>Title</h3><p>Note body</p></div>',
      text: "Note body",
      shortcut: "Mod-Shift-8",
      forbiddenNode: "bulletList"
    },
    {
      label: "block quote in table",
      content: "<table><tbody><tr><td><p>Cell text</p></td></tr></tbody></table>",
      text: "Cell text",
      shortcut: "Mod-Shift-b",
      forbiddenNode: "blockquote"
    }
  ])("blocks the $label keyboard shortcut", ({ content, text, shortcut, forbiddenNode }) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      selectText(editor, text);
      expect(editor.commands.keyboardShortcut(shortcut)).toBe(true);
      expect(JSON.stringify(editor.getJSON())).not.toContain(`\"type\":\"${forbiddenNode}\"`);
    } finally {
      editor.destroy();
    }
  });

  it("blocks the paragraph shortcut on a Written Note title", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="written-note"><h3>Title</h3><p>Body</p></div>'
    });

    try {
      selectText(editor, "Title");
      expect(editor.commands.keyboardShortcut("Mod-Alt-0")).toBe(true);

      const note = editor.getJSON().content?.find((node) => node.type === "writtenNote");
      expect(note?.content?.[0]?.type).toBe("heading");
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "written-note", title: "Title", text: "Body" })
      );
    } finally {
      editor.destroy();
    }
  });

  it("only blocks the platform paragraph shortcut on a macOS Written Note title", () => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="written-note"><h3>Title</h3><p>Body</p></div>'
    });

    try {
      selectText(editor, "Title");
      const ctrlShortcut = editorKeyEventResult(editor, "0", { ctrlKey: true, altKey: true });
      expect(ctrlShortcut.event.defaultPrevented).toBe(false);

      editor.commands.setContent('<div data-type="written-note"><h3>Title</h3><p>Body</p></div>');
      selectText(editor, "Title");
      const commandShortcut = editorKeyEventResult(editor, "0", { metaKey: true, altKey: true });
      expect(commandShortcut.handled).toBe(true);
      expect(commandShortcut.event.defaultPrevented).toBe(true);
      expect(editor.getJSON().content?.[0]?.content?.[0]?.type).toBe("heading");
    } finally {
      editor.destroy();
      platformSpy.mockRestore();
    }
  });

  it("blocks the paragraph shortcut when a selection enters a Written Note title", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="written-note"><h3>Title</h3><p>Body</p></div>'
    });

    try {
      selectText(editor, "Before");
      const from = editor.state.selection.from;
      selectText(editor, "Title");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });
      expect(editor.commands.keyboardShortcut("Mod-Alt-0")).toBe(true);

      const note = editor.getJSON().content?.find((node) => node.type === "writtenNote");
      expect(note?.content?.[0]?.type).toBe("heading");
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "written-note", title: "Title", text: "Body" })
      );
    } finally {
      editor.destroy();
    }
  });

  it("blocks a heading shortcut when a selection enters a Verse block", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="verse"><p>Verse line</p></div>'
    });

    try {
      selectText(editor, "Before");
      const from = editor.state.selection.from;
      selectText(editor, "Verse line");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });
      expect(editor.commands.keyboardShortcut("Mod-Alt-2")).toBe(true);

      const verse = editor.getJSON().content?.find((node) => node.type === "verseBlock");
      expect(verse?.content?.[0]?.type).toBe("paragraph");
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "verse", text: "Verse line" })
      );
    } finally {
      editor.destroy();
    }
  });

  it("blocks an active list shortcut when the selection enters a Verse block", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<ul><li><p>List item</p></li></ul><div data-type="verse"><p>Verse line</p></div>'
    });

    try {
      selectText(editor, "List item");
      const from = editor.state.selection.from;
      selectText(editor, "Verse line");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });
      const before = editor.getJSON();

      expect(editor.commands.keyboardShortcut("Mod-Shift-8")).toBe(true);
      expect(editor.getJSON()).toEqual(before);
    } finally {
      editor.destroy();
    }
  });

  it("blocks an active block quote shortcut when the selection enters a table", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<blockquote><p>Quoted text</p></blockquote><table><tbody><tr><td><p>Cell text</p></td></tr></tbody></table>"
    });

    try {
      selectText(editor, "Quoted text");
      const from = editor.state.selection.from;
      selectText(editor, "Cell text");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });
      const before = editor.getJSON();

      expect(editor.commands.keyboardShortcut("Mod-Shift-b")).toBe(true);
      expect(editor.getJSON()).toEqual(before);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    ["list", "<ul><li><p>List item</p></li></ul>", "List item", "Mod-Shift-8", "bulletList"],
    ["block quote", "<blockquote><p>Quoted text</p></blockquote>", "Quoted text", "Mod-Shift-b", "blockquote"]
  ] as const)("keeps a contained active %s shortcut removable", (_label, content, text, shortcut, removedType) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      selectText(editor, text);
      expect(editor.commands.keyboardShortcut(shortcut)).toBe(true);
      expect(JSON.stringify(editor.getJSON())).not.toContain(`"type":"${removedType}"`);
    } finally {
      editor.destroy();
    }
  });

  it("keeps the ordinary heading paragraph shortcut available", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<h2>Heading</h2>" });

    try {
      selectText(editor, "Heading");
      expect(editor.commands.keyboardShortcut("Mod-Alt-0")).toBe(true);
      expect(editor.getJSON().content?.[0]?.type).toBe("paragraph");
    } finally {
      editor.destroy();
    }
  });

  it.each([
    ["heading", "Mod-Alt-2", "heading"],
    ["bullet list", "Mod-Shift-8", "bulletList"],
    ["block quote", "Mod-Shift-b", "blockquote"]
  ] as const)("keeps the ordinary paragraph %s shortcut available", (_label, shortcut, expectedNode) => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p>Body text</p>" });

    try {
      selectText(editor, "Body text");
      expect(editor.commands.keyboardShortcut(shortcut)).toBe(true);
      expect(JSON.stringify(editor.getJSON())).toContain(`\"type\":\"${expectedNode}\"`);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    {
      label: "heading in verse",
      content: '<div data-type="verse"><p></p></div>',
      nodeType: "verseBlock" as const,
      marker: "# ",
      forbiddenNode: "heading"
    },
    {
      label: "list in written note",
      content: '<div data-type="written-note"><h3>Title</h3><p></p></div>',
      nodeType: "writtenNote" as const,
      marker: "- ",
      forbiddenNode: "bulletList"
    },
    {
      label: "block quote in table",
      content: "<table><tbody><tr><td><p></p></td></tr></tbody></table>",
      nodeType: "tableCell" as const,
      marker: "> ",
      forbiddenNode: "blockquote"
    }
  ])("keeps the $label input marker as plain text", ({ content, nodeType, marker, forbiddenNode }) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      placeCursorInEmptyBlock(editor, nodeType);
      typeTextThroughInputRules(editor, marker);
      expect(JSON.stringify(editor.getJSON())).not.toContain(`\"type\":\"${forbiddenNode}\"`);
      expect(editor.state.doc.textContent).toContain(marker);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    ["heading", "# ", "heading"],
    ["bullet list", "- ", "bulletList"],
    ["block quote", "> ", "blockquote"]
  ] as const)("keeps the ordinary paragraph %s input rule available", (_label, marker, expectedNode) => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p></p>" });

    try {
      typeTextThroughInputRules(editor, marker);
      expect(JSON.stringify(editor.getJSON())).toContain(`\"type\":\"${expectedNode}\"`);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    ["table", "<table><tbody><tr><td><p></p></td></tr></tbody></table>", "tableCell"],
    ["list", "<ul><li><p></p></li></ul>", "listItem"],
    ["block quote", "<blockquote><p></p></blockquote>", "blockquote"],
    ["verse", '<div data-type="verse"><p></p></div>', "verseBlock"],
    ["written note", '<div data-type="written-note"><p></p></div>', "writtenNote"]
  ] as const)("keeps a horizontal-rule input marker literal inside %s", (_label, content, nodeType) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      placeCursorInEmptyBlock(editor, nodeType);
      typeTextThroughInputRules(editor, "---");
      expect(JSON.stringify(editor.getJSON())).not.toContain('"type":"horizontalRule"');
      expect(editor.state.doc.textContent).toContain("---");
    } finally {
      editor.destroy();
    }
  });

  it("keeps the ordinary paragraph horizontal-rule input rule available", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p></p>" });

    try {
      typeTextThroughInputRules(editor, "---");
      expect(JSON.stringify(editor.getJSON())).toContain('"type":"horizontalRule"');
    } finally {
      editor.destroy();
    }
  });

  it("keeps unsupported code-block input markers as ordinary text", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p></p>" });

    try {
      typeTextThroughInputRules(editor, "``` ");
      expect(JSON.stringify(editor.getJSON())).not.toContain('"type":"codeBlock"');
      expect(editor.state.doc.textContent).toContain("``` ");
    } finally {
      editor.destroy();
    }
  });

  it("does not create unsupported strike marks from the native keyboard shortcut", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p>Body text</p>" });

    try {
      selectText(editor, "Body text");
      editor.commands.keyboardShortcut("Mod-Shift-s");
      expect(JSON.stringify(editor.getJSON())).not.toContain('"type":"strike"');
    } finally {
      editor.destroy();
    }
  });

  it("keeps unsupported strike input markers as ordinary text", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p></p>" });

    try {
      typeTextThroughInputRules(editor, "~~Removed~~");
      expect(JSON.stringify(editor.getJSON())).not.toContain('"type":"strike"');
      expect(editor.state.doc.textContent).toContain("~~Removed~~");
    } finally {
      editor.destroy();
    }
  });

  it("keeps a zero-start ordered-list input marker as ordinary text", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p></p>" });

    try {
      typeTextThroughInputRules(editor, "0. ");
      expect(JSON.stringify(editor.getJSON())).not.toContain('"type":"orderedList"');
      expect(editor.state.doc.textContent).toContain("0. ");
    } finally {
      editor.destroy();
    }
  });

  it("keeps a positive ordered-list input marker available", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p></p>" });

    try {
      typeTextThroughInputRules(editor, "7. ");
      expect(editor.getJSON().content?.[0]).toMatchObject({ type: "orderedList", attrs: { start: 7 } });
    } finally {
      editor.destroy();
    }
  });

  it("nests and restores bullet list items with list indent commands", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<ul><li><p>First</p></li><li><p>Second</p></li><li><p>Third</p></li></ul>"
    });

    selectText(editor, "Second");

    expect(editor.commands.sinkListItem("listItem")).toBe(true);
    expect(withoutBlockIds(editor.getHTML())).toContain(
      "<ul><li><p>First</p><ul><li><p>Second</p></li></ul></li><li><p>Third</p></li></ul>"
    );

    expect(editor.commands.liftListItem("listItem")).toBe(true);
    expect(withoutBlockIds(editor.getHTML())).toContain(
      "<ul><li><p>First</p></li><li><p>Second</p></li><li><p>Third</p></li></ul>"
    );
    expect(withoutBlockIds(editor.getHTML())).not.toContain("<ul><li><p>Second</p></li></ul>");

    editor.destroy();
  });

  it("nests and restores ordered list items with list indent commands", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<ol><li><p>One</p></li><li><p>Two</p></li><li><p>Three</p></li></ol>"
    });

    selectText(editor, "Two");

    expect(editor.commands.sinkListItem("listItem")).toBe(true);
    expect(withoutBlockIds(editor.getHTML())).toContain(
      "<ol><li><p>One</p><ol><li><p>Two</p></li></ol></li><li><p>Three</p></li></ol>"
    );

    expect(editor.commands.liftListItem("listItem")).toBe(true);
    expect(withoutBlockIds(editor.getHTML())).toContain(
      "<ol><li><p>One</p></li><li><p>Two</p></li><li><p>Three</p></li></ol>"
    );
    expect(withoutBlockIds(editor.getHTML())).not.toContain("<ol><li><p>Two</p></li></ol>");

    editor.destroy();
  });

  it("keeps block ids unique when lifting a middle list item splits the list", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<ol data-block-id="list-root"><li><p>One</p></li><li><p>Two</p></li><li><p>Three</p></li></ol>'
    });

    try {
      selectText(editor, "Two");
      expect(editor.commands.liftListItem("listItem")).toBe(true);

      const splitContent = editor.getJSON().content ?? [];
      expect(splitContent.map((node) => node.type)).toEqual(["orderedList", "paragraph", "orderedList", "paragraph"]);
      const splitIds = splitContent
        .map((node) => node.attrs?.blockId)
        .filter((blockId): blockId is string => typeof blockId === "string" && Boolean(blockId));
      expect(splitIds).toHaveLength(3);
      expect(new Set(splitIds).size).toBe(splitIds.length);

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getJSON().content?.map((node) => node.type)).toEqual(["orderedList", "paragraph"]);

      expect(editor.commands.redo()).toBe(true);
      const redoneIds = (editor.getJSON().content ?? [])
        .map((node) => node.attrs?.blockId)
        .filter((blockId): blockId is string => typeof blockId === "string" && Boolean(blockId));
      expect(redoneIds).toHaveLength(3);
      expect(new Set(redoneIds).size).toBe(redoneIds.length);
    } finally {
      editor.destroy();
    }
  });

  it("assigns a unique block id when a new block is inserted between persisted blocks", () => {
    const previousBlocks: ContentBlock[] = [
      { id: "block-before", type: "paragraph", text: "Before" },
      { id: "block-after", type: "paragraph", text: "After" }
    ];
    const editor = new Editor({
      extensions: editorExtensions,
      content: blocksToEditorHtml(previousBlocks)
    });

    try {
      expect(
        editor.commands.insertContentAt(editor.state.doc.child(0).nodeSize, {
          type: "paragraph",
          content: [{ type: "text", text: "Inserted" }]
        })
      ).toBe(true);

      const insertedContent = editor.getJSON().content ?? [];
      expect(insertedContent.map((node) => node.type)).toEqual(["paragraph", "paragraph", "paragraph"]);
      const insertedIds = insertedContent.map((node) => node.attrs?.blockId);
      expect(insertedIds[0]).toBe("block-before");
      expect(insertedIds[2]).toBe("block-after");
      expect(insertedIds.every((blockId) => typeof blockId === "string" && Boolean(blockId))).toBe(true);
      expect(new Set(insertedIds).size).toBe(insertedIds.length);

      expect(editorJsonToContentUpdate(editor.getJSON(), previousBlocks).content.map((block) => block.id)).toEqual(insertedIds);

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getJSON().content?.map((node) => node.attrs?.blockId)).toEqual(["block-before", "block-after"]);

      expect(editor.commands.redo()).toBe(true);
      const redoneIds = editor.getJSON().content?.map((node) => node.attrs?.blockId) ?? [];
      expect(redoneIds[0]).toBe("block-before");
      expect(redoneIds[2]).toBe("block-after");
      expect(redoneIds.every((blockId) => typeof blockId === "string" && Boolean(blockId))).toBe(true);
      expect(new Set(redoneIds).size).toBe(redoneIds.length);
    } finally {
      editor.destroy();
    }
  });

  it("indents and outdents normal paragraphs with a first-line indent attribute", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Indented paragraph</p>"
    });

    expect(editor.commands.increaseFirstLineIndent()).toBe(true);
    expect(editor.getHTML()).toContain("text-indent: 2em");

    expect(editor.commands.decreaseFirstLineIndent()).toBe(true);
    expect(editor.getHTML()).not.toContain("text-indent");

    editor.destroy();
  });

  it.each([
    {
      label: "increase at the maximum",
      content: '<p style="text-indent: 8em">Capped paragraph</p>',
      run: (editor: Editor) => editor.commands.increaseFirstLineIndent()
    },
    {
      label: "decrease at zero",
      content: "<p>Plain paragraph</p>",
      run: (editor: Editor) => editor.commands.decreaseFirstLineIndent()
    }
  ])("does not create history for a no-op first-line indent $label", ({ content, run }) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      expect(editor.can().undo()).toBe(false);
      expect(run(editor)).toBe(false);
      expect(editor.can().undo()).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it("does not apply first-line indentation to list item paragraphs in a mixed selection", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<h2>Section heading</h2><ol><li><p>First item</p></li></ol>"
    });

    try {
      let listItemTextEnd = 0;
      editor.state.doc.descendants((node, position) => {
        if (node.isText && node.text === "First item") listItemTextEnd = position + node.nodeSize;
      });
      expect(listItemTextEnd).toBeGreaterThan(1);
      editor.commands.setTextSelection({ from: 1, to: listItemTextEnd });

      const changed = editor.commands.increaseFirstLineIndent();
      expect(editor.getHTML()).not.toContain("text-indent");
      expect(changed).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it("sets text color, highlight color, text alignment, and line height", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Styled paragraph</p>"
    });

    editor.commands.selectAll();

    expect(editor.commands.setTextColor("#c1121f")).toBe(true);
    expect(editor.commands.setHighlightColor("#fff2a8")).toBe(true);
    expect(editor.commands.setTextAlign("center")).toBe(true);
    expect(editor.commands.setLineHeight("1.75")).toBe(true);

    expect(editor.getAttributes("textStyle")).toMatchObject({
      color: "#c1121f",
      backgroundColor: "#fff2a8"
    });
    expect(editor.getHTML()).toContain("text-align: center");
    expect(editor.getHTML()).toContain("line-height: 1.75");

    editor.destroy();
  });

  it.each([
    {
      label: "text alignment",
      content: '<p style="text-align: center">Centered paragraph</p>',
      run: (editor: Editor) => editor.commands.setTextAlign("center")
    },
    {
      label: "line height",
      content: '<p style="line-height: 1.75">Spaced paragraph</p>',
      run: (editor: Editor) => editor.commands.setLineHeight("1.75")
    }
  ])("does not create history when $label is already applied", ({ content, run }) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      expect(editor.can().undo()).toBe(false);
      expect(run(editor)).toBe(false);
      expect(editor.can().undo()).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    {
      commandName: "setTextColor",
      apply: (editor: Editor) => editor.commands.setTextColor("#c1121f"),
      assertApplied: (editor: Editor) => {
        expect(editor.getAttributes("textStyle")).toMatchObject({ color: "#c1121f" });
      }
    },
    {
      commandName: "setHighlightColor",
      apply: (editor: Editor) => editor.commands.setHighlightColor("#fff2a8"),
      assertApplied: (editor: Editor) => {
        expect(editor.getAttributes("textStyle")).toMatchObject({ backgroundColor: "#fff2a8" });
      }
    },
    {
      commandName: "setFontSize",
      apply: (editor: Editor) => editor.commands.setFontSize("30pt"),
      assertApplied: (editor: Editor) => {
        expect(editor.getHTML()).toContain("font-size: 30pt");
      }
    }
  ])("$commandName is undone and redone as one low-level history step", ({ apply, assertApplied }) => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Styled paragraph</p>"
    });

    editor.commands.selectAll();

    expect(apply(editor)).toBe(true);
    assertApplied(editor);

    expect(editor.commands.undo()).toBe(true);
    expect(withoutBlockIds(editor.getHTML())).toBe("<p>Styled paragraph</p>");

    expect(editor.commands.redo()).toBe(true);
    assertApplied(editor);

    editor.destroy();
  });

  it("does not create history when selected text already has the requested color", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Styled paragraph", marks: [{ type: "textStyle", attrs: { color: "#c1121f" } }] }]
          }
        ]
      }
    });

    try {
      editor.commands.selectAll();
      expect(editor.can().undo()).toBe(false);
      expect(editor.commands.setTextColor("#c1121f")).toBe(false);
      expect(editor.can().undo()).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it("does not create history when the selected highlight is already default", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p>Plain paragraph</p>" });

    try {
      editor.commands.selectAll();
      expect(editor.can().undo()).toBe(false);
      expect(editor.commands.setHighlightColor("transparent")).toBe(false);
      expect(editor.can().undo()).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it("returns false when the collapsed text style already has the requested font size", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Styled paragraph", marks: [{ type: "textStyle", attrs: { fontSize: "30pt" } }] }]
          }
        ]
      }
    });

    try {
      editor.commands.setTextSelection(2);
      expect(editor.can().undo()).toBe(false);
      expect(editor.commands.setFontSize("30pt")).toBe(false);
      expect(editor.can().undo()).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it("undoes and redoes repeated font-size changes one step at a time", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Styled paragraph</p>"
    });

    try {
      editor.commands.selectAll();

      expect(editor.commands.setFontSize("18pt")).toBe(true);
      expect(editor.getHTML()).toContain("font-size: 18pt");

      expect(editor.commands.setFontSize("30pt")).toBe(true);
      expect(editor.getHTML()).toContain("font-size: 30pt");
      expect(editor.getHTML()).not.toContain("font-size: 18pt");

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getHTML()).toContain("font-size: 18pt");
      expect(editor.getHTML()).not.toContain("font-size: 30pt");

      expect(editor.commands.undo()).toBe(true);
      expect(withoutBlockIds(editor.getHTML())).toBe("<p>Styled paragraph</p>");

      expect(editor.commands.redo()).toBe(true);
      expect(editor.getHTML()).toContain("font-size: 18pt");

      expect(editor.commands.redo()).toBe(true);
      expect(editor.getHTML()).toContain("font-size: 30pt");
    } finally {
      editor.destroy();
    }
  });

  it("sets a link on selected text without changing the text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Visit author page today</p>"
    });

    const from = editor.state.doc.textBetween(0, editor.state.doc.content.size).indexOf("author page") + 1;
    const to = from + "author page".length;

    expect(editor.chain().setTextSelection({ from, to }).setLink({ href: "https://example.com/author" }).run()).toBe(true);

    expect(editor.getText()).toBe("Visit author page today");
    expect(editor.getHTML()).toContain('<a target="_blank" rel="noopener noreferrer nofollow" href="https://example.com/author">author page</a>');
    expect(editor.getHTML()).not.toContain('href=""');

    editor.destroy();
  });

  it("updates an existing link href while preserving its text and inline styles", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Read <strong><a href="https://old.example/book">book notes</a></strong> now</p>'
    });

    const from = editor.state.doc.textBetween(0, editor.state.doc.content.size).indexOf("book notes") + 1;

    expect(
      editor
        .chain()
        .setTextSelection(from)
        .extendMarkRange("link")
        .setLink({ href: "https://new.example/book" })
        .run()
    ).toBe(true);

    expect(editor.getText()).toBe("Read book notes now");
    expect(editor.getHTML()).toContain('href="https://new.example/book"');
    expect(editor.getHTML()).toContain("<strong>");
    expect(editor.getHTML()).not.toContain("https://old.example/book");
    expect(editor.getHTML()).not.toContain('href=""');

    editor.destroy();
  });

  it("unsets an existing link without removing its text or leaving an empty href", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Read <a href="https://example.com/book">book notes</a> now</p>'
    });

    const from = editor.state.doc.textBetween(0, editor.state.doc.content.size).indexOf("book notes") + 1;

    expect(editor.chain().setTextSelection(from).extendMarkRange("link").unsetLink().run()).toBe(true);

    expect(editor.getText()).toBe("Read book notes now");
    expect(editor.getHTML()).not.toContain("<a ");
    expect(editor.getHTML()).not.toContain("https://example.com/book");
    expect(editor.getHTML()).not.toContain('href=""');

    editor.destroy();
  });

  it("rejects unsafe link protocols even when control characters are inserted", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Visit author page today</p>"
    });

    const from = editor.state.doc.textBetween(0, editor.state.doc.content.size).indexOf("author page") + 1;
    const to = from + "author page".length;

    expect(editor.chain().setTextSelection({ from, to }).setLink({ href: "java\nscript:alert(1)" }).run()).toBe(false);
    expect(editor.chain().setTextSelection({ from, to }).setLink({ href: "data:text/html,hi" }).run()).toBe(false);
    expect(editor.chain().setTextSelection({ from, to }).setLink({ href: "//example.com/book" }).run()).toBe(false);
    expect(editor.getHTML()).not.toContain("<a ");

    editor.destroy();
  });

  it("cleans unsafe HTML when pasted into the editor", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    editor.commands.selectAll();
    pasteHtml(
      editor,
      '<p onclick="steal()" style="line-height: 1.33; position: fixed">Pasted <script>alert(1)</script><a href="java\nscript:alert(1)">bad</a><a href="https://example.com" data-block-id="foreign">good</a><span style="font-size: 18pt; position: fixed; color: #123456">style</span></p>'
    );

    const html = editor.getHTML();
    expect(html).toContain("Pasted");
    expect(html).toContain("bad");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain("font-size: 18pt");
    expect(html).toContain("color: rgb(18, 52, 86)");
    expect(html).toContain("line-height: 1.33");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("java\nscript");
    expect(html).not.toContain("alert(1)");
    expect(html).not.toContain("position: fixed");
    expect(html).not.toContain("foreign");

    expect(editor.commands.undo()).toBe(true);
    expect(withoutBlockIds(editor.getHTML())).toBe("<p>Before</p>");

    expect(editor.commands.redo()).toBe(true);
    expect(editor.getHTML()).toContain("Pasted");
    expect(editor.getHTML()).toContain('href="https://example.com"');
    expect(editor.getHTML()).not.toContain("alert(1)");

    editor.destroy();
  });

  it("preserves trusted project image metadata while dropping spoofed remote metadata on paste", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.selectAll();
      pasteHtml(
        editor,
        [
          '<img src="data:image/png;base64,abc" alt="Map" data-asset-id="asset-map" data-asset-name="map.png" data-asset-mime="image/png" data-asset-width="320" data-asset-height="200" data-caption="Map caption" data-display-width="full" onclick="steal()">',
          '<img src="https://example.com/remote.png" alt="Remote" data-asset-id="spoofed-asset" data-asset-name="spoofed.png" data-asset-mime="image/png" data-asset-width="999" data-asset-height="999" data-caption="Spoofed caption" data-display-width="small">'
        ].join("")
      );

      const images = editor.getJSON().content?.filter((node) => node.type === "image") ?? [];
      expect(images).toHaveLength(2);
      expect(images[0]?.attrs).toMatchObject({
        src: "data:image/png;base64,abc",
        assetId: "asset-map",
        assetName: "map.png",
        assetMime: "image/png",
        assetWidth: "320",
        assetHeight: "200",
        alt: "Map",
        caption: "Map caption",
        displayWidth: "full"
      });
      expect(images[1]?.attrs).toMatchObject({ src: "https://example.com/remote.png", alt: "Remote" });
      expect(images[1]?.attrs).toMatchObject({
        assetId: null,
        assetName: null,
        assetMime: null,
        assetWidth: null,
        assetHeight: null,
        caption: null,
        displayWidth: null
      });
      expect(editor.getHTML()).not.toContain("onclick");

      const update = editorJsonToContentUpdate(editor.getJSON());
      expect(update.content).toMatchObject([
        {
          type: "image",
          assetId: "asset-map",
          alt: "Map",
          caption: "Map caption",
          displayWidth: "full"
        },
        { type: "image", assetId: "https://example.com/remote.png", alt: "Remote" }
      ]);
      expect(update.assets).toEqual([
        {
          id: "asset-map",
          name: "map.png",
          mimeType: "image/png",
          dataUrl: "data:image/png;base64,abc",
          width: 320,
          height: 200
        }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("preserves trusted structural break nodes while dropping unrelated data attributes on paste", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.selectAll();
      pasteHtml(
        editor,
        [
          '<div data-type="page-break" data-block-id="duplicate" onclick="steal()"><span>Page break</span></div>',
          '<div data-type="scene-break" data-marker="* * *" data-block-id="duplicate"><span>* * *</span></div>',
          '<div data-type="ornamental-break" data-ornament="&#10086;" data-block-id="duplicate"><span>&#10086;</span></div>',
          '<div data-type="untrusted-break" data-marker="spoofed">Plain text</div>'
        ].join("")
      );

      expect(editor.getJSON().content).toMatchObject([
        { type: "pageBreak" },
        { type: "sceneBreak", attrs: { marker: "* * *" } },
        { type: "ornamentalBreak", attrs: { ornament: "❦" } },
        { type: "paragraph", content: [{ type: "text", text: "Plain text" }] }
      ]);
      const blockIds = assignedTopLevelBlockIds(editor);
      expect(blockIds).toHaveLength(4);
      expect(new Set(blockIds).size).toBe(blockIds.length);
      expect(blockIds).not.toContain("duplicate");
      expect(editor.getHTML()).not.toContain("onclick");
      expect(editor.getHTML()).not.toContain("untrusted-break");
      expect(editor.getHTML()).not.toContain("spoofed");
    } finally {
      editor.destroy();
    }
  });

  it("preserves verse and written-note containers when their HTML is pasted", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.selectAll();
      pasteHtml(
        editor,
        [
          '<div data-type="verse" data-pm-slice="0 0 []" data-block-id="duplicate" onclick="steal()"><p>First <strong>line</strong><br>Second line</p></div>',
          '<div data-type="written-note" data-block-id="duplicate"><h3>Captain\'s log</h3><p>Body <em>text</em></p></div>'
        ].join("")
      );

      const nonEmptyNodes =
        editor.getJSON().content?.filter((node) => node.type !== "paragraph" || Boolean(node.content?.length)) ?? [];
      expect(nonEmptyNodes).toMatchObject([
        {
          type: "verseBlock",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "First " },
                { type: "text", marks: [{ type: "bold" }], text: "line" },
                { type: "hardBreak" },
                { type: "text", text: "Second line" }
              ]
            }
          ]
        },
        {
          type: "writtenNote",
          content: [
            { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Captain's log" }] },
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Body " },
                { type: "text", marks: [{ type: "italic" }], text: "text" }
              ]
            }
          ]
        }
      ]);

      const nonEmptyBlocks = editorJsonToContentUpdate(editor.getJSON()).content.filter(
        (block) => block.type !== "paragraph" || Boolean(block.text)
      );
      expect(nonEmptyBlocks).toMatchObject([
        { type: "verse", text: "First line\nSecond line", html: "<p>First <strong>line</strong><br />Second line</p>" },
        { type: "written-note", title: "Captain's log", text: "Body text", html: "<p>Body <em>text</em></p>" }
      ]);
      const blockIds = assignedTopLevelBlockIds(editor);
      expect(blockIds).toHaveLength(2);
      expect(new Set(blockIds).size).toBe(blockIds.length);
      expect(blockIds).not.toContain("duplicate");
      expect(editor.getHTML()).not.toContain("onclick");
      expect(sanitizeEditorHtml('<div data-type="verse" data-pm-slice="1 1 []"><p>Nested</p></div>')).not.toContain(
        "data-pm-slice"
      );
    } finally {
      editor.destroy();
    }
  });

  it("keeps pasted tables out of an existing Verse block", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="verse"><p>Replace me</p></div>'
    });

    try {
      selectText(editor, "Replace me");
      pasteHtml(editor, "<table><tbody><tr><td><p>Table text</p></td></tr></tbody></table>");

      const verse = editor.getJSON().content?.find((node) => node.type === "verseBlock");
      expect(verse).toBeDefined();
      expect(JSON.stringify(verse ?? null)).not.toContain('"type":"table"');
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "verse", text: "Table text" })
      );

      expect(editor.commands.undo()).toBe(true);
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "verse", text: "Replace me" })
      );
      expect(editor.commands.redo()).toBe(true);
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "verse", text: "Table text" })
      );
    } finally {
      editor.destroy();
    }
  });

  it("keeps dropped tables out of an existing Verse block", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="verse"><p>Verse line</p></div>'
    });

    try {
      selectText(editor, "Verse line");
      const dropPos = editor.state.selection.from;
      editor.commands.setTextSelection(dropPos);
      dropHtml(editor, "<table><tbody><tr><td><p>Table text</p></td></tr></tbody></table>", dropPos);

      expect(editor.state.selection.empty).toBe(false);
      expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ")).toContain("Table text");
      const verse = editor.getJSON().content?.find((node) => node.type === "verseBlock");
      expect(verse).toBeDefined();
      expect(JSON.stringify(verse ?? null)).not.toContain('"type":"table"');
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "verse", text: expect.stringContaining("Table text") })
      );

      expect(editor.commands.undo()).toBe(true);
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "verse", text: "Verse line" })
      );
      expect(editor.commands.redo()).toBe(true);
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "verse", text: expect.stringContaining("Table text") })
      );
    } finally {
      editor.destroy();
    }
  });

  it.each([
    [
      "block quote",
      "<blockquote><p>Quote line</p></blockquote>",
      "Quote line",
      "<table><tbody><tr><td><p>Table text</p></td></tr></tbody></table>",
      "blockquote",
      "table",
      "Table text"
    ],
    ["list item", "<ul><li><p>List line</p></li></ul>", "List line", "<h2>Heading text</h2>", "bulletList", "heading", "Heading text"]
  ])("keeps unsupported dropped blocks out of a %s", (_label, content, targetText, droppedHtml, rootType, unsupportedType, droppedText) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      selectText(editor, targetText);
      const dropPos = editor.state.selection.from;
      editor.commands.setTextSelection(dropPos);
      dropHtml(editor, droppedHtml, dropPos);

      const root = editor.getJSON().content?.find((node) => node.type === rootType);
      expect(root).toBeDefined();
      expect(JSON.stringify(root ?? null)).not.toContain(`"type":"${unsupportedType}"`);
      expect(JSON.stringify(root ?? null)).toContain(droppedText);

      expect(editor.commands.undo()).toBe(true);
      expect(JSON.stringify(editor.getJSON())).toContain(targetText);
      expect(JSON.stringify(editor.getJSON())).not.toContain(droppedText);
    } finally {
      editor.destroy();
    }
  });

  it("keeps an external drop separate from adjacent typing history", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p></p>" });

    try {
      editor.commands.insertContent("Typed");
      dropHtml(editor, "<p>Dropped</p>", editor.state.doc.content.size);
      expect(editor.getText()).toContain("Typed");
      expect(editor.getText()).toContain("Dropped");
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      editor.commands.insertContent("After");

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Dropped");
      expect(editor.getText()).not.toContain("After");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("Typed");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("");
    } finally {
      editor.destroy();
    }
  });

  it("does not split typing history for an internal drop that leaves content unchanged", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p></p>" });

    try {
      editor.commands.insertContent("AB");
      selectText(editor, "A");
      const dropPos = editor.state.selection.from;
      const beforeDrop = editor.getJSON();
      moveSelectionByDrop(editor, dropPos);
      expect(editor.getJSON()).toEqual(beforeDrop);

      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      editor.commands.insertContent("C");
      expect(editor.getText()).toBe("ABC");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("");
    } finally {
      editor.destroy();
    }
  });

  it("keeps pasted lists out of an existing Written Note body", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="written-note"><h3>Title</h3><p>Replace me</p></div>'
    });

    try {
      selectText(editor, "Replace me");
      pasteHtml(editor, "<ol><li><p>First item</p></li><li><p>Second item</p></li></ol>");

      const note = editor.getJSON().content?.find((node) => node.type === "writtenNote");
      expect(JSON.stringify(note)).not.toContain('"type":"orderedList"');
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "written-note", title: "Title", text: "First item\nSecond item" })
      );
    } finally {
      editor.destroy();
    }
  });

  it("preserves supported formatting while flattening a pasted smart-block wrapper", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="verse"><p>Replace me</p></div>'
    });

    try {
      selectText(editor, "Replace me");
      pasteHtml(
        editor,
        '<blockquote><p style="text-align: center">Bold <strong>text</strong><sup data-type="footnote-ref" data-note-id="note-copy" data-note-text="Copied note"></sup></p></blockquote>'
      );

      const verse = editor.getJSON().content?.find((node) => node.type === "verseBlock");
      expect(verse?.content?.[0]).toMatchObject({
        type: "paragraph",
        attrs: { textAlign: "center" },
        content: [
          { type: "text", text: "Bold " },
          { type: "text", marks: [{ type: "bold" }], text: "text" }
        ]
      });
      expect(JSON.stringify(verse)).not.toContain('"type":"blockquote"');
      expect(JSON.stringify(verse)).not.toContain('"type":"footnoteReference"');
    } finally {
      editor.destroy();
    }
  });

  it("keeps pasted lists out of an existing table cell", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<table><tbody><tr><td><p>Replace me</p></td></tr></tbody></table>"
    });

    try {
      selectText(editor, "Replace me");
      pasteHtml(editor, "<ul><li><p>First item</p></li><li><p>Second item</p></li></ul>");

      const table = editor.getJSON().content?.find((node) => node.type === "table");
      expect(table).toBeDefined();
      expect(JSON.stringify(table ?? null)).not.toContain('"type":"bulletList"');
      expect(JSON.stringify(table ?? null)).toContain('"text":"First item"');
      expect(JSON.stringify(table ?? null)).toContain('"text":"Second item"');
    } finally {
      editor.destroy();
    }
  });

  it("keeps pasted tables out of an existing block quote", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<blockquote><p>Replace me</p></blockquote>"
    });

    try {
      selectText(editor, "Replace me");
      pasteHtml(editor, "<table><tbody><tr><td><p>Table text</p></td></tr></tbody></table>");

      const quote = editor.getJSON().content?.find((node) => node.type === "blockquote");
      expect(quote).toBeDefined();
      expect(JSON.stringify(quote ?? null)).not.toContain('"type":"table"');
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "blockquote", text: "Table text" })
      );
    } finally {
      editor.destroy();
    }
  });

  it.each([
    ["table cell", "<table><tbody><tr><td><p>Replace me</p></td></tr></tbody></table>", "table"],
    ["block quote", "<blockquote><p>Replace me</p></blockquote>", "blockquote"]
  ] as const)("preserves supported heading and footnote paste inside a %s", (_label, content, rootType) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      selectText(editor, "Replace me");
      pasteHtml(
        editor,
        '<h2>Heading <sup data-type="footnote-ref" data-note-id="note-copy" data-note-text="Copied note"></sup></h2>'
      );

      const root = editor.getJSON().content?.find((node) => node.type === rootType);
      expect(root).toBeDefined();
      expect(JSON.stringify(root ?? null)).toContain('"type":"heading"');
      expect(JSON.stringify(root ?? null)).toContain('"type":"footnoteReference"');
    } finally {
      editor.destroy();
    }
  });

  it("keeps pasted block quotes out of an existing list item", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<ul><li><p>Replace me</p></li></ul>"
    });

    try {
      selectText(editor, "Replace me");
      pasteHtml(editor, "<blockquote><p>Quoted text</p></blockquote>");

      const list = editor.getJSON().content?.find((node) => node.type === "bulletList");
      expect(list).toBeDefined();
      expect(JSON.stringify(list ?? null)).not.toContain('"type":"blockquote"');
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({ type: "unordered-list", items: ["Quoted text"] })
      );
    } finally {
      editor.destroy();
    }
  });

  it("keeps pasted headings and footnotes out of an existing list item", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<ol><li><p>Replace me</p></li></ol>"
    });

    try {
      selectText(editor, "Replace me");
      pasteHtml(
        editor,
        '<h2>Heading <sup data-type="footnote-ref" data-note-id="note-copy" data-note-text="Copied note"></sup></h2>'
      );

      const list = editor.getJSON().content?.find((node) => node.type === "orderedList");
      expect(list).toBeDefined();
      expect(JSON.stringify(list ?? null)).not.toContain('"type":"heading"');
      expect(JSON.stringify(list ?? null)).not.toContain('"type":"footnoteReference"');
      expect(JSON.stringify(list ?? null)).toContain('"text":"Heading "');
    } finally {
      editor.destroy();
    }
  });

  it("keeps supported pasted list items within the existing list structure", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<ul><li><p>Parent item</p><p>Replace me</p></li></ul>"
    });

    try {
      selectText(editor, "Replace me");
      pasteHtml(editor, '<ol start="4"><li><p>Fourth</p></li><li><p>Fifth</p></li></ol>');

      const list = editor.getJSON().content?.find((node) => node.type === "bulletList");
      const firstListItem = list?.content?.[0] as JSONContent | undefined;
      expect(list).toBeDefined();
      expect(list?.content).toHaveLength(2);
      expect(firstListItem?.content).toHaveLength(2);
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toContainEqual(
        expect.objectContaining({
          type: "unordered-list",
          items: ["Parent item Fourth", "Fifth"],
          htmlItems: ["<p>Parent item</p><p>Fourth</p>", "Fifth"]
        })
      );
    } finally {
      editor.destroy();
    }
  });

  it("preserves validated text-message entries when their HTML is pasted", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    const entries = [
      { id: "msg-copy-1", sender: "A", direction: "incoming", text: "Hello" },
      { id: "msg-copy-2", sender: "B", direction: "outgoing", text: "World" }
    ];

    try {
      editor.commands.selectAll();
      pasteHtml(
        editor,
        `<div data-type="text-message" data-entries='${JSON.stringify(entries)}' data-block-id="duplicate" onclick="steal()"><script>alert(1)</script><p>Spoofed display text</p></div>`
      );

      const messageNode = editor.getJSON().content?.find((node) => node.type === "textMessage");
      expect(messageNode?.attrs?.entries).toEqual(entries);
      expect(editorJsonToContentUpdate(editor.getJSON()).content).toMatchObject([
        { type: "text-message", entries }
      ]);
      expect(messageNode?.attrs?.blockId).toEqual(expect.any(String));
      expect(messageNode?.attrs?.blockId).not.toBe("duplicate");
      expect(editor.getHTML()).not.toContain("onclick");
      expect(editor.getHTML()).not.toContain("Spoofed display text");

      const duplicateEntries = [
        { id: "msg-duplicate", sender: "A", direction: "incoming", text: "One" },
        { id: "msg-duplicate", sender: "B", direction: "outgoing", text: "Two" }
      ];
      expect(
        sanitizeEditorHtml(
          `<div data-type="text-message" data-entries='${JSON.stringify(duplicateEntries)}'><p>Ignored</p></div>`
        )
      ).toBe('<div data-type="text-message"></div>');
    } finally {
      editor.destroy();
    }
  });

  it("assigns a fresh note id when a footnote reference is pasted", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>Original<sup data-type="footnote-ref" data-note-id="note-original" data-note-text="Original note"></sup></p>'
    });

    try {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      pasteHtml(
        editor,
        ' Copy<sup data-type="footnote-ref" data-note-id="note-original" data-note-kind="endnote" data-note-text="Copied note"></sup>'
      );

      const paragraph = editor.getJSON().content?.find((node) => node.type === "paragraph");
      const references = (paragraph?.content?.filter((node) => node.type === "footnoteReference") ?? []) as JSONContent[];
      const noteIds = references.map((node) => node.attrs?.noteId);
      expect(references).toHaveLength(2);
      expect(noteIds[0]).toBe("note-original");
      expect(noteIds[1]).toEqual(expect.stringMatching(/^note-[\w-]+$/));
      expect(noteIds[1]).not.toBe("note-original");
      expect(references[1]?.attrs).toMatchObject({ noteKind: "endnote", noteText: "Copied note" });

      const block = editorJsonToContentUpdate(editor.getJSON()).content[0];
      expect(block).toMatchObject({
        type: "paragraph",
        notes: [
          { id: "note-original", kind: "footnote", text: "Original note" },
          { id: noteIds[1], kind: "endnote", text: "Copied note" }
        ]
      });

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getJSON().content?.[0]?.content?.filter((node) => node.type === "footnoteReference")).toHaveLength(1);
      expect(editor.commands.redo()).toBe(true);
      const redoneReferences = (editor
        .getJSON()
        .content?.[0]?.content?.filter((node) => node.type === "footnoteReference") ?? []) as JSONContent[];
      expect(redoneReferences[1]?.attrs?.noteId).toBe(noteIds[1]);
    } finally {
      editor.destroy();
    }
  });

  it("preserves named highlight colors when HTML is pasted into the editor", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.selectAll();
      pasteHtml(editor, '<p><span style="background-color: gold">Named highlight</span></p>');

      expect(JSON.stringify(editor.getJSON())).toContain('"backgroundColor":"gold"');
      expect(editor.getHTML()).toContain("background-color: gold");
    } finally {
      editor.destroy();
    }
  });

  it("preserves semantic mark highlights when HTML is pasted without an explicit color", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.selectAll();
      pasteHtml(editor, "<p><mark>Marked highlight</mark></p>");

      expect(JSON.stringify(editor.getJSON())).toContain('"backgroundColor":"#fff2a8"');
      expect(editor.getHTML()).toContain("background-color: rgb(255, 242, 168)");
    } finally {
      editor.destroy();
    }
  });

  it("selects a horizontal rule when the user clicks it so Delete can remove it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p><hr><p>After</p>"
    });
    const divider = editor.view.dom.querySelector("hr");

    expect(divider).not.toBeNull();
    divider?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("horizontalRule");

    editor.destroy();
  });

  it("focuses the editor when a horizontal rule is clicked", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p><hr><p>After</p>"
    });
    document.body.append(editor.view.dom);
    const otherFocusTarget = document.createElement("button");
    document.body.append(otherFocusTarget);
    otherFocusTarget.focus();
    const divider = editor.view.dom.querySelector("hr");

    expect(divider).not.toBeNull();
    expect(editor.view.hasFocus()).toBe(false);
    divider?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

    expect(editor.view.hasFocus()).toBe(true);

    otherFocusTarget.remove();
    editor.destroy();
  });

  it("selects a page break when clicked so Delete can remove it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="page-break"></div><p>After</p>'
    });
    const pageBreak = editor.view.dom.querySelector('div[data-type="page-break"]');

    expect(pageBreak).not.toBeNull();
    pageBreak?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("pageBreak");

    editor.destroy();
  });

  it.each([
    {
      label: "horizontal rule",
      content: "<p>Before</p><hr><p>After</p>",
      absent: "<hr"
    },
    {
      label: "page break",
      content: '<p>Before</p><div data-type="page-break"></div><p>After</p>',
      absent: 'data-type="page-break"'
    },
    {
      label: "scene break",
      content: '<p>Before</p><div data-type="scene-break" data-marker="* * *"></div><p>After</p>',
      absent: 'data-type="scene-break"'
    },
    {
      label: "ornamental break",
      content: '<p>Before</p><div data-type="ornamental-break" data-ornament="* * *"></div><p>After</p>',
      absent: 'data-type="ornamental-break"'
    }
  ])("deletes an adjacent $label with Delete and Backspace", ({ content, absent }) => {
    const deleteEditor = new Editor({
      extensions: editorExtensions,
      content
    });
    try {
      placeCursorAtTextEdge(deleteEditor, "Before", "after");
      act(() => {
        fireEvent.keyDown(deleteEditor.view.dom, { key: "Delete" });
      });

      expect(deleteEditor.getHTML()).not.toContain(absent);
      expect(deleteEditor.getText()).toContain("Before");
      expect(deleteEditor.getText()).toContain("After");
      expect(deleteEditor.commands.undo()).toBe(true);
      expect(deleteEditor.getHTML()).toContain(absent);
      expect(deleteEditor.commands.redo()).toBe(true);
      expect(deleteEditor.getHTML()).not.toContain(absent);
    } finally {
      deleteEditor.destroy();
    }

    const backspaceEditor = new Editor({
      extensions: editorExtensions,
      content
    });
    try {
      placeCursorAtTextEdge(backspaceEditor, "After", "before");
      act(() => {
        fireEvent.keyDown(backspaceEditor.view.dom, { key: "Backspace" });
      });

      expect(backspaceEditor.getHTML()).not.toContain(absent);
      expect(backspaceEditor.getText()).toContain("Before");
      expect(backspaceEditor.getText()).toContain("After");
      expect(backspaceEditor.commands.undo()).toBe(true);
      expect(backspaceEditor.getHTML()).toContain(absent);
      expect(backspaceEditor.commands.redo()).toBe(true);
      expect(backspaceEditor.getHTML()).not.toContain(absent);
    } finally {
      backspaceEditor.destroy();
    }
  });

  it("selects a scene break or ornamental break when clicked", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="scene-break" data-marker="* * *"></div><div data-type="ornamental-break" data-ornament="❦"></div><p>After</p>'
    });

    const sceneBreak = editor.view.dom.querySelector('div[data-type="scene-break"]');
    expect(sceneBreak).not.toBeNull();
    sceneBreak?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("sceneBreak");

    const ornamentalBreak = editor.view.dom.querySelector('div[data-type="ornamental-break"]');
    expect(ornamentalBreak).not.toBeNull();
    ornamentalBreak?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("ornamentalBreak");

    editor.destroy();
  });

  it("selects a text message block from its non-editing chrome so Delete can remove it", () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p><p>After</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        expect(editor.commands.setTextMessage()).toBe(true);
        editor.view.dispatch(closeHistory(editor.state.tr));
      });

      const toolbar = view.container.querySelector<HTMLElement>(".text-message-node-toolbar");
      expect(toolbar).not.toBeNull();
      act(() => {
        fireEvent.mouseDown(toolbar!);
      });

      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("textMessage");

      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });
      expect(editor.getHTML()).not.toContain('data-type="text-message"');
      expect(editor.getText()).toContain("Before");
      expect(editor.getText()).toContain("After");

      act(() => {
        expect(editor.commands.undo()).toBe(true);
      });
      expect(editor.getHTML()).toContain('data-type="text-message"');
      act(() => {
        expect(editor.commands.redo()).toBe(true);
      });
      expect(editor.getHTML()).not.toContain('data-type="text-message"');
    } finally {
      view.unmount();
      editor.destroy();
      restoreEditorGeometry();
    }
  });

  it("does not select a whole text message block when editing its fields", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        expect(editor.commands.setTextMessage()).toBe(true);
      });

      const sender = view.container.querySelector<HTMLInputElement>('input[aria-label="Message 1 sender"]');
      const text = view.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message 1 text"]');
      const remove = view.container.querySelector<HTMLButtonElement>('button[aria-label="Remove message 1"]');

      expect(sender).not.toBeNull();
      expect(text).not.toBeNull();
      expect(remove).not.toBeNull();

      act(() => {
        fireEvent.mouseDown(sender!);
      });
      expect(editor.state.selection.$from.nodeAfter?.type.name).not.toBe("textMessage");

      act(() => {
        fireEvent.mouseDown(text!);
      });
      expect(editor.state.selection.$from.nodeAfter?.type.name).not.toBe("textMessage");

      act(() => {
        fireEvent.mouseDown(remove!);
      });
      expect(editor.state.selection.$from.nodeAfter?.type.name).not.toBe("textMessage");
    } finally {
      view.unmount();
      editor.destroy();
    }
  });

  it("inserts verse blocks and written notes", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    expect(editor.commands.setVerseBlock("Poem text")).toBe(true);
    expect(editor.getHTML()).toContain('data-type="verse"');
    expect(editor.getHTML()).toContain('Poem text');

    expect(editor.commands.setWrittenNote({ title: "Note Title", text: "Note body" })).toBe(true);
    expect(editor.getHTML()).toContain('data-type="written-note"');
    expect(editor.getHTML()).toContain('Note Title');
    expect(editor.getHTML()).toContain('Note body');

    editor.destroy();
  });

  it("does not delete a matching verse block when Backspace deletes selected body text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Mirror line</p><div data-type="verse"><p>Mirror line</p></div>'
    });

    try {
      selectTopLevelText(editor, "Mirror line");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Backspace" });
      });

      expect(editor.getHTML()).not.toContain("<p>Mirror line</p><div");
      expect(editor.getHTML()).toContain('data-type="verse"');
      expect(editor.getHTML()).toContain("<p>Mirror line</p></div>");
    } finally {
      editor.destroy();
    }
  });

  it("does not delete a matching written note when Backspace deletes selected body text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Mirror note</p><div data-type="written-note"><p>Mirror note</p></div>'
    });

    try {
      selectTopLevelText(editor, "Mirror note");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Backspace" });
      });

      expect(editor.getHTML()).not.toContain("<p>Mirror note</p><div");
      expect(editor.getHTML()).toContain('data-type="written-note"');
      expect(editor.getHTML()).toContain("<p>Mirror note</p></div>");
    } finally {
      editor.destroy();
    }
  });

  it("does not delete a written note with matching title and body when ordinary body text is deleted", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>Reminder Mirror note</p><div data-type="written-note"><h3>Reminder</h3><p>Mirror note</p></div>'
    });

    try {
      selectTopLevelText(editor, "Reminder Mirror note");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      expect(editor.getHTML()).not.toContain("<p>Reminder Mirror note</p><div");
      expect(editor.getHTML()).toContain('data-type="written-note"');
      expect(editor.getHTML()).toContain("<h3>Reminder</h3><p>Mirror note</p>");
    } finally {
      editor.destroy();
    }
  });

  it.each(["Backspace", "Delete"])("preserves a Verse block when %s deletes a selection crossing into its text", (key) => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><div data-type="verse"><p>Verse cut keep</p></div><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "Verse cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      act(() => {
        fireEvent.keyDown(editor.view.dom, { key });
      });

      expect(editor.getJSON().content).toMatchObject([
        { type: "paragraph", content: [{ type: "text", text: "Before " }] },
        { type: "verseBlock", content: [{ type: "paragraph", content: [{ type: "text", text: " keep" }] }] },
        { type: "paragraph", content: [{ type: "text", text: "After" }] }
      ]);
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("Verse cut keep");
      expect(editor.commands.redo()).toBe(true);
      expect(editor.getHTML()).toContain('data-type="verse"');
      expect(editor.getText()).not.toContain("remove");
      expect(editor.getText()).not.toContain("Verse cut");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a Written Note title when Delete removes a selection crossing into it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><div data-type="written-note"><h3>Title cut keep</h3><p>Note body</p></div><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "Title cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      expect(editor.getJSON().content).toMatchObject([
        { type: "paragraph", content: [{ type: "text", text: "Before " }] },
        {
          type: "writtenNote",
          content: [
            { type: "heading", content: [{ type: "text", text: " keep" }] },
            { type: "paragraph", content: [{ type: "text", text: "Note body" }] }
          ]
        },
        { type: "paragraph", content: [{ type: "text", text: "After" }] }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("deletes a fully selected Verse block together with selected ordinary text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><div data-type="verse"><p>Verse line</p></div><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectBlockContent(editor, "verseBlock");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      expect(editor.getJSON().content).toMatchObject([
        { type: "paragraph", content: [{ type: "text", text: "Before " }] },
        { type: "paragraph", content: [{ type: "text", text: "After" }] }
      ]);
      expect(editor.getHTML()).not.toContain('data-type="verse"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getHTML()).toContain('data-type="verse"');
    } finally {
      editor.destroy();
    }
  });

  it.each([
    ["list", "Backspace", "bulletList", '<ul><li><p>List cut keep</p></li></ul>', "List cut"],
    ["block quote", "Delete", "blockquote", '<blockquote><p>Quote cut keep</p></blockquote>', "Quote cut"],
    ["table", "Delete", "table", '<table><tbody><tr><td><p>Cell cut keep</p></td></tr></tbody></table>', "Cell cut"]
  ] as const)("preserves a %s when %s deletes a selection crossing into it", (_label, key, nodeType, structure, targetText) => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: `<p>Before remove</p>${structure}<p>After</p>`
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, targetText);
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      act(() => {
        fireEvent.keyDown(editor.view.dom, { key });
      });

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", nodeType, "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"Before "');
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
      expect(JSON.stringify(content[2])).toContain('"text":"After"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain(`${targetText} keep`);
      expect(editor.commands.redo()).toBe(true);
      expect((editor.getJSON().content ?? []).map((node) => node.type)).toEqual(["paragraph", nodeType, "paragraph"]);
    } finally {
      editor.destroy();
    }
  });

  it("preserves a nested list when Delete crosses from ordinary text into a nested item", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>Before remove</p><ul><li><p>Outer line</p><ul><li><p>Nested cut keep</p></li></ul></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "Nested cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[1]).match(/"type":"bulletList"/g)).toHaveLength(2);
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
    } finally {
      editor.destroy();
    }
  });

  it("preserves a block quote when Delete crosses from it into following ordinary text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><blockquote><p>Quote cut</p></blockquote><p>remove After</p>'
    });

    try {
      selectText(editor, "cut");
      const from = editor.state.selection.from;
      selectText(editor, "remove");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "blockquote", "paragraph"]);
      expect(JSON.stringify(content[1])).toContain('"text":"Quote "');
      expect(JSON.stringify(content[2])).toContain('"text":" After"');
    } finally {
      editor.destroy();
    }
  });

  it("preserves a list when cutting a selection crossing into it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      const clipboard = cutSelection(editor);

      expect(clipboard["text/plain"]).toContain("remove");
      expect(clipboard["text/plain"]).toContain("List cut");
      expect(clipboard["text/html"]).toContain("<ul>");
      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"Before "');
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("List cut keep");
      expect(editor.commands.redo()).toBe(true);
      expect((editor.getJSON().content ?? []).map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
    } finally {
      editor.destroy();
    }
  });

  it("keeps protected cutting separate from adjacent typing history", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "After");
      editor.commands.setTextSelection(editor.state.selection.to);
      editor.commands.insertContent("!");
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });
      cutSelection(editor);
      const afterCut = editor.getJSON();

      editor.commands.insertContent("Replacement");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getJSON()).toEqual(afterCut);
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("List cut keep");
      expect(editor.getText()).toContain("After!");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("After");
      expect(editor.getText()).not.toContain("After!");
    } finally {
      editor.destroy();
    }
  });

  it("leaves Shift+Delete crossing selections to the protected cut handler", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });
      const before = editor.getJSON();

      const { event, handled } = editorKeyEventResult(editor, "Delete", { shiftKey: true });

      expect(handled).toBe(false);
      expect(event.defaultPrevented).toBe(false);
      expect(editor.getJSON()).toEqual(before);

      const clipboard = cutSelection(editor);
      expect(clipboard["text/plain"]).toContain("remove");
      expect(clipboard["text/plain"]).toContain("List cut");
      expect(clipboard["text/html"]).toContain("<ul>");
      expect((editor.getJSON().content ?? []).map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
    } finally {
      editor.destroy();
    }
  });

  it("keeps macOS Shift+Delete on the protected deletion path", () => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      const { event, handled } = editorKeyEventResult(editor, "Delete", { shiftKey: true });

      expect(handled).toBe(true);
      expect(event.defaultPrevented).toBe(true);
      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"Before "');
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
    } finally {
      editor.destroy();
      platformSpy.mockRestore();
    }
  });

  it("keeps ordinary in-paragraph cutting on the native path", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p>Before cut keep</p>" });

    try {
      selectText(editor, "cut");
      const clipboard = cutSelection(editor);

      expect(clipboard["text/plain"]).toBe("cut");
      expect(editor.getText()).toBe("Before  keep");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("Before cut keep");
    } finally {
      editor.destroy();
    }
  });

  it("keeps native cutting separate from adjacent typing history", () => {
    const editor = new Editor({ extensions: editorExtensions, content: "<p></p>" });

    try {
      editor.commands.insertContent("Typed");
      selectText(editor, "Typed");
      expect(cutSelection(editor)["text/plain"]).toBe("Typed");
      editor.commands.insertContent("After");
      expect(editor.getText()).toBe("After");

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("Typed");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a list when typed text replaces a selection crossing into it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      typeTextThroughInputRules(editor, "X");

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"Before X"');
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("List cut keep");
    } finally {
      editor.destroy();
    }
  });

  it("keeps start formatting when typed text replaces a protected crossing selection", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before <strong>remove</strong></p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      typeTextThroughInputRules(editor, "X");

      expect(editor.getHTML()).toContain("<strong>X</strong>");
      expect((editor.getJSON().content ?? []).map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    {
      label: "Verse trailing blank line",
      content: '<div data-type="verse"><p>Visible line</p><p></p></div>',
      selectedText: "Visible line",
      rootType: "verseBlock",
      childTypes: ["paragraph", "paragraph"]
    },
    {
      label: "Written Note blank body",
      content: '<div data-type="written-note"><h3>Visible title</h3><p></p></div>',
      selectedText: "Visible title",
      rootType: "writtenNote",
      childTypes: ["heading", "paragraph"]
    }
  ])("keeps a $label when replacing all visible text", ({ content, selectedText, rootType, childTypes }) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      selectText(editor, selectedText);
      typeTextThroughInputRules(editor, "Replacement");

      const root = editor.getJSON().content?.[0];
      expect(root?.type).toBe(rootType);
      expect(root?.content?.map((node) => node.type)).toEqual(childTypes);
      expect(JSON.stringify(root?.content?.[0])).toContain('"text":"Replacement"');
      expect(JSON.stringify(root?.content?.[1])).not.toContain('"text"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain(selectedText);
    } finally {
      editor.destroy();
    }
  });

  it("keeps an unselected trailing Verse line when Delete crosses into all visible text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><div data-type="verse"><p>Visible cut</p><p></p></div><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "Visible cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "verseBlock", "paragraph"]);
      expect(content[1]?.content?.map((node) => node.type)).toEqual(["paragraph", "paragraph"]);
      expect(JSON.stringify(content[1])).not.toContain('"text"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("Visible cut");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a list when a blocked input-rule marker precedes a typed crossing replacement", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>---remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      typeTextThroughInputRules(editor, " ");

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"--- "');
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
    } finally {
      editor.destroy();
    }
  });

  it("preserves a list when plain text paste replaces a selection crossing into it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before <strong>remove</strong></p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "After");
      editor.commands.setTextSelection(editor.state.selection.to);
      editor.commands.insertContent("!");
      expect(editor.getText()).toContain("After!");
      expect(undoDepth(editor.state)).toBe(1);
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });
      expect(undoDepth(editor.state)).toBe(1);

      pastePlainText(editor, "Pasted");
      expect(undoDepth(editor.state)).toBe(2);

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(content[0]?.content).toEqual([
        { type: "text", text: "Before " },
        { type: "text", marks: [{ type: "bold" }], text: "Pasted" }
      ]);
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("List cut keep");
      expect(editor.getText()).toContain("After!");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("After");
      expect(editor.getText()).not.toContain("After!");
    } finally {
      editor.destroy();
    }
  });

  it("does not delete a protected crossing selection for an empty clipboard paste", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });
      const before = editor.getJSON();

      pasteEmptyClipboard(editor);

      expect(editor.getJSON()).toEqual(before);
      expect(editor.can().undo()).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it("inherits target marks when plain text paste replaces ordinary text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p><strong>Bold remove</strong> plain</p>'
    });

    try {
      selectText(editor, "remove");
      pastePlainText(editor, "Pasted");

      expect(editor.getJSON().content?.[0]?.content).toEqual([
        { type: "text", marks: [{ type: "bold" }], text: "Bold Pasted" },
        { type: "text", text: " plain" }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("preserves stored marks and leading whitespace when plain text is pasted at a cursor", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Opening</p>"
    });

    try {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      editor.commands.setMark("italic");
      expect(editor.state.storedMarks?.map((mark) => mark.type.name)).toContain("italic");

      pastePlainText(editor, " pasted");

      expect(editor.getJSON().content?.[0]?.content).toEqual([
        { type: "text", text: "Opening" },
        { type: "text", marks: [{ type: "italic" }], text: " pasted" }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("keeps plain text paste separate from adjacent typing history", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p></p>"
    });

    try {
      editor.commands.insertContent("Typed");
      pastePlainText(editor, " pasted");
      editor.commands.insertContent(" after");
      expect(editor.getText()).toBe("Typed pasted after");

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("Typed pasted");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("Typed");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a verse block when formatted paste replaces a selection crossing into it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><div data-type="verse"><p>Verse cut keep</p></div><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "Verse cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      pasteHtml(editor, "<p><strong>Pasted</strong></p>");

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "verseBlock", "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"Before "');
      expect(content[0]?.content).toContainEqual({
        type: "text",
        marks: [{ type: "bold" }],
        text: "Pasted"
      });
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("Verse cut keep");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a list when pasted replacement starts inside it and crosses into a paragraph", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><ul><li><p>Keep replace</p></li></ul><p>remove After</p>'
    });

    try {
      selectText(editor, "replace");
      const from = editor.state.selection.from;
      selectText(editor, "remove");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      pastePlainText(editor, "Pasted");

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[1])).toContain('"text":"Keep Pasted"');
      expect(JSON.stringify(content[2])).toContain('"text":" After"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Keep replace");
      expect(editor.getText()).toContain("remove After");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a list when Enter replaces a selection crossing into it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      expect(editor.commands.keyboardShortcut("Enter")).toBe(true);

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"Before "');
      expect(content[1]?.content).toBeUndefined();
      expect(JSON.stringify(content[2])).toContain('"text":" keep"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("List cut keep");
    } finally {
      editor.destroy();
    }
  });

  it.each([
    {
      label: "drops a link",
      markedText: '<a href="https://example.com">remove</a>',
      markType: "link",
      expected: false
    },
    {
      label: "keeps bold",
      markedText: "<strong>remove</strong>",
      markType: "bold",
      expected: true
    }
  ])("$label when Enter replaces a protected crossing selection", ({ markedText, markType, expected }) => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: `<p>Before ${markedText}</p><ul><li><p>List cut keep</p></li></ul><p>After</p>`
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      expect(pressEditorKey(editor, "Enter")).toBe(true);
      expect(editor.state.storedMarks?.some((mark) => mark.type.name === markType) ?? false).toBe(expected);
      typeTextThroughInputRules(editor, "Next");

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[1])).toContain('"text":"Next"');
      expect(JSON.stringify(content[1]).includes(`"type":"${markType}"`)).toBe(expected);
    } finally {
      editor.destroy();
    }
  });

  it("starts a body paragraph when a crossing Enter replacement begins at a heading end", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<h2>Heading remove</h2><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      expect(editor.commands.keyboardShortcut("Enter")).toBe(true);

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["heading", "paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"Heading "');
      expect(content[1]?.content).toBeUndefined();
      expect(JSON.stringify(content[2])).toContain('"text":" keep"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Heading remove");
      expect(editor.getText()).toContain("List cut keep");
    } finally {
      editor.destroy();
    }
  });

  it("splits a list item when an Enter replacement starts inside it and crosses into a paragraph", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><ul><li><p>Keep replace</p></li></ul><p>remove After</p>'
    });

    try {
      selectText(editor, "replace");
      const from = editor.state.selection.from;
      selectText(editor, "remove");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      expect(editor.commands.keyboardShortcut("Enter")).toBe(true);

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(content[1]?.content).toHaveLength(2);
      expect(JSON.stringify(content[1]?.content?.[0])).toContain('"text":"Keep "');
      expect(JSON.stringify(content[1]?.content?.[1])).not.toContain('"text"');
      expect(JSON.stringify(content[2])).toContain('"text":" After"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Keep replace");
      expect(editor.getText()).toContain("remove After");
    } finally {
      editor.destroy();
    }
  });

  it("keeps a written note title structural when an Enter replacement crosses out of it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="written-note"><h3>Note remove</h3><p>Body keep</p></div><p>cut After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      expect(editor.commands.keyboardShortcut("Enter")).toBe(true);

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["writtenNote", "paragraph"]);
      expect(content[0]?.content?.map((node) => node.type)).toEqual(["heading", "paragraph"]);
      expect(JSON.stringify(content[0]?.content?.[0])).toContain('"text":"Note "');
      expect(JSON.stringify(content[0]?.content?.[1])).not.toContain('"text"');
      expect(JSON.stringify(content[1])).toContain('"text":" After"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Note remove");
      expect(editor.getText()).toContain("Body keep");
      expect(editor.getText()).toContain("cut After");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a list when Shift-Enter replaces a selection crossing into it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      expect(editor.commands.keyboardShortcut("Shift-Enter")).toBe(true);

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(content[0]?.content).toMatchObject([
        { type: "text", text: "Before " },
        { type: "hardBreak" }
      ]);
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("List cut keep");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a list when Mod-Enter replaces a selection crossing into it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      expect(pressEditorKey(editor, "Enter", { ctrlKey: true })).toBe(true);

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(content[0]?.content).toMatchObject([
        { type: "text", text: "Before " },
        { type: "hardBreak" }
      ]);
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("List cut keep");
    } finally {
      editor.destroy();
    }
  });

  it.each([
    { label: "Ctrl-H", key: "h", init: { ctrlKey: true } },
    { label: "Ctrl-D", key: "d", init: { ctrlKey: true } },
    { label: "Alt-D", key: "d", init: { altKey: true } }
  ])("preserves a list when macOS $label deletes a crossing selection", ({ key, init }) => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After</p>'
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      expect(pressEditorKey(editor, key, init)).toBe(true);

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"Before "');
      expect(JSON.stringify(content[1])).toContain('"text":" keep"');
    } finally {
      editor.destroy();
      platformSpy.mockRestore();
    }
  });

  it("treats macOS Ctrl-Alt-Backspace as forward Delete at a Written Note body end", () => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="written-note"><h3>Note Title</h3><p>Note body</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Note body", "after");

      expect(pressEditorKey(editor, "Backspace", { ctrlKey: true, altKey: true })).toBe(true);

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["writtenNote", "paragraph"]);
      expect(JSON.stringify(content[0])).toContain('"text":"Note body"');
      expect(JSON.stringify(content[0])).not.toContain('"text":"After"');
      expect(JSON.stringify(content[1])).toContain('"text":"After"');
    } finally {
      editor.destroy();
      platformSpy.mockRestore();
    }
  });

  it.each([
    {
      label: "drops a link",
      markedText: '<a href="https://example.com">remove</a>',
      markType: "link",
      expected: false
    },
    {
      label: "keeps italic",
      markedText: "<em>remove</em>",
      markType: "italic",
      expected: true
    }
  ])("$label when Shift-Enter replaces a protected crossing selection", ({ markedText, markType, expected }) => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: `<p>Before ${markedText}</p><ul><li><p>List cut keep</p></li></ul><p>After</p>`
    });

    try {
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      expect(pressEditorKey(editor, "Enter", { shiftKey: true })).toBe(true);
      expect(editor.state.storedMarks?.some((mark) => mark.type.name === markType) ?? false).toBe(expected);
      typeTextThroughInputRules(editor, "Next");

      const firstParagraph = editor.getJSON().content?.[0] as JSONContent | undefined;
      const insertedText = firstParagraph?.content?.find((node) => node.text?.startsWith("Next"));
      expect(insertedText?.text).toBe("Next");
      expect(JSON.stringify(insertedText).includes(`"type":"${markType}"`)).toBe(expected);
      expect((editor.getJSON().content ?? []).map((node) => node.type)).toEqual(["paragraph", "bulletList", "paragraph"]);
    } finally {
      editor.destroy();
    }
  });

  it("preserves a source list when moving a selection that crosses into it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before remove</p><ul><li><p>List cut keep</p></li></ul><p>After target</p>'
    });

    try {
      selectText(editor, "target");
      const dropPos = editor.state.selection.from;
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "List cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      moveSelectionByDrop(editor, dropPos);

      expect(editor.state.selection.empty).toBe(false);
      const movedText = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, " ");
      expect(movedText).toContain("remove");
      expect(movedText).toContain("List cut");
      const sourceList = (editor.getJSON().content ?? []).find(
        (node) => node.type === "bulletList" && JSON.stringify(node).includes('"text":" keep"')
      );
      expect(sourceList).toBeDefined();
      expect(editor.getText()).toContain("remove");
      expect(editor.getText()).toContain("List cut");
      const afterDrop = editor.getJSON();

      editor.commands.insertContent("Replacement");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getJSON()).toEqual(afterDrop);
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Before remove");
      expect(editor.getText()).toContain("List cut keep");
      expect(editor.getText()).toContain("After target");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a source verse block when moving its crossing selection to an earlier target", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Drop target</p><div data-type="verse"><p>Keep remove</p></div><p>cut After</p>'
    });

    try {
      selectText(editor, "target");
      const dropPos = editor.state.selection.from;
      selectText(editor, "remove");
      const from = editor.state.selection.from;
      selectText(editor, "cut");
      editor.commands.setTextSelection({ from, to: editor.state.selection.to });

      moveSelectionByDrop(editor, dropPos);

      const sourceVerse = (editor.getJSON().content ?? []).find(
        (node) => node.type === "verseBlock" && JSON.stringify(node).includes('"text":"Keep "')
      );
      expect(sourceVerse).toBeDefined();
      expect(editor.getText()).toContain("remove");
      expect(editor.getText()).toContain("cut");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toContain("Drop target");
      expect(editor.getText()).toContain("Keep remove");
      expect(editor.getText()).toContain("cut After");
    } finally {
      editor.destroy();
    }
  });

  it.each([
    {
      label: "verse block with Backspace",
      nodeType: "verseBlock" as const,
      key: "Backspace",
      content: '<p>Before</p><div data-type="verse"><p>Verse line one</p><p>Verse line two</p></div><p>After</p>',
      marker: 'data-type="verse"'
    },
    {
      label: "verse block with Delete",
      nodeType: "verseBlock" as const,
      key: "Delete",
      content: '<p>Before</p><div data-type="verse"><p>Verse line one</p><p>Verse line two</p></div><p>After</p>',
      marker: 'data-type="verse"'
    },
    {
      label: "written note with Backspace",
      nodeType: "writtenNote" as const,
      key: "Backspace",
      content: '<p>Before</p><div data-type="written-note"><h3>Reminder</h3><p>Note body</p></div><p>After</p>',
      marker: 'data-type="written-note"'
    },
    {
      label: "written note with Delete",
      nodeType: "writtenNote" as const,
      key: "Delete",
      content: '<p>Before</p><div data-type="written-note"><h3>Reminder</h3><p>Note body</p></div><p>After</p>',
      marker: 'data-type="written-note"'
    }
  ])("deletes a selected $label as one undoable block", ({ nodeType, key, content, marker }) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      selectBlockContent(editor, nodeType);
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key });
      });

      expect(editor.getHTML()).not.toContain(marker);
      expect(editor.getText()).toContain("Before");
      expect(editor.getText()).toContain("After");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getHTML()).toContain(marker);
      expect(editor.commands.redo()).toBe(true);
      expect(editor.getHTML()).not.toContain(marker);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    ["empty verse block", "Backspace", "verseBlock", '<div data-type="verse"><p></p></div>', 'data-type="verse"'],
    ["empty verse block", "Delete", "verseBlock", '<div data-type="verse"><p></p></div>', 'data-type="verse"'],
    ["empty written note", "Backspace", "writtenNote", '<div data-type="written-note"><p></p></div>', 'data-type="written-note"'],
    ["empty written note", "Delete", "writtenNote", '<div data-type="written-note"><p></p></div>', 'data-type="written-note"']
  ] as const)("deletes an %s with %s", (_label, key, nodeType, blockHtml, marker) => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: `<p>Before</p>${blockHtml}<p>After</p>`
    });

    try {
      placeCursorInEmptyBlock(editor, nodeType);
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key });
      });

      expect(editor.getHTML()).not.toContain(marker);
      expect(editor.getText()).toContain("Before");
      expect(editor.getText()).toContain("After");
      expect(editor.commands.undo()).toBe(true);
      expect(editor.getHTML()).toContain(marker);
      expect(editor.commands.redo()).toBe(true);
      expect(editor.getHTML()).not.toContain(marker);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    ["verse block", "verseBlock", '<div data-type="verse"><p>Keep this line</p><p></p></div>', 'data-type="verse"'],
    ["written note", "writtenNote", '<div data-type="written-note"><p>Keep this note</p><p></p></div>', 'data-type="written-note"']
  ] as const)("keeps a non-empty %s when Delete is pressed in its blank line", (_label, nodeType, blockHtml, marker) => {
    const editor = new Editor({ extensions: editorExtensions, content: `<p>Before</p>${blockHtml}<p>After</p>` });

    try {
      placeCursorInEmptyBlock(editor, nodeType);
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      expect(editor.getHTML()).toContain(marker);
      expect(editor.getText()).toContain(nodeType === "verseBlock" ? "Keep this line" : "Keep this note");
    } finally {
      editor.destroy();
    }
  });

  it("keeps a non-empty verse block when Backspace is pressed at the start of its first line", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="verse"><p>Verse line</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Verse line", "before");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Backspace" });
      });

      expect(editor.getHTML()).toContain('data-type="verse"');
      expect(editor.getHTML()).toContain("Verse line");
    } finally {
      editor.destroy();
    }
  });

  it("keeps a non-empty written note without a title when Backspace is pressed at the start of its first line", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="written-note"><p>Note body</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Note body", "before");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Backspace" });
      });

      expect(editor.getHTML()).toContain('data-type="written-note"');
      expect(editor.getHTML()).toContain("Note body");
    } finally {
      editor.destroy();
    }
  });

  it("keeps a written note title structural when Backspace is pressed at its start", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="written-note"><h3>Note Title</h3><p>Note body</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Note Title", "before");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Backspace" });
      });

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "writtenNote", "paragraph"]);
      expect(content[1]?.content).toMatchObject([
        { type: "heading", content: [{ type: "text", text: "Note Title" }] },
        { type: "paragraph", content: [{ type: "text", text: "Note body" }] }
      ]);
      expect(editor.getText()).toContain("Before");
    } finally {
      editor.destroy();
    }
  });

  it("keeps a written note body paragraph separate when Backspace is pressed at its start", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="written-note"><h3>Note Title</h3><p>Note body</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Note body", "before");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Backspace" });
      });

      const note = (editor.getJSON().content ?? [])[1];
      expect(note).toMatchObject({ type: "writtenNote" });
      expect(note.content).toHaveLength(2);
      expect(note.content?.[0]).toMatchObject({
        type: "heading",
        content: [{ type: "text", text: "Note Title" }]
      });
      expect(note.content?.[1]).toMatchObject({
        type: "paragraph",
        content: [{ type: "text", text: "Note body" }]
      });
    } finally {
      editor.destroy();
    }
  });

  it("keeps a written note body paragraph separate when Delete is pressed at the title end", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="written-note"><h3>Note Title</h3><p>Note body</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Note Title", "after");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      const note = (editor.getJSON().content ?? [])[1];
      expect(note).toMatchObject({ type: "writtenNote" });
      expect(note.content).toHaveLength(2);
      expect(note.content?.[0]).toMatchObject({
        type: "heading",
        content: [{ type: "text", text: "Note Title" }]
      });
      expect(note.content?.[1]).toMatchObject({
        type: "paragraph",
        content: [{ type: "text", text: "Note body" }]
      });
    } finally {
      editor.destroy();
    }
  });

  it("keeps following text outside a written note when Delete is pressed at its body end", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="written-note"><h3>Note Title</h3><p>Note body</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Note body", "after");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      const content = editor.getJSON().content ?? [];
      expect(content.map((node) => node.type)).toEqual(["paragraph", "writtenNote", "paragraph"]);
      expect(JSON.stringify(content[1])).toContain('"text":"Note body"');
      expect(JSON.stringify(content[1])).not.toContain('"text":"After"');
      expect(JSON.stringify(content[2])).toContain('"text":"After"');
    } finally {
      editor.destroy();
    }
  });

  it("starts written note body text when Enter splits its title", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="written-note"><h3>Note Title</h3><p>Existing body</p></div>'
    });

    try {
      selectText(editor, "Note Title");
      editor.commands.setTextSelection(editor.state.selection.from + 4);
      expect(editor.commands.keyboardShortcut("Enter")).toBe(true);

      const note = editor.getJSON().content?.[0];
      expect(note?.content).toMatchObject([
        { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Note" }] },
        { type: "paragraph", content: [{ type: "text", text: " Title" }] },
        { type: "paragraph", content: [{ type: "text", text: "Existing body" }] }
      ]);
      expect(editorJsonToContentUpdate(editor.getJSON()).content[0]).toMatchObject({
        type: "written-note",
        title: "Note",
        text: " Title\nExisting body",
        html: "<p> Title</p><p>Existing body</p>"
      });

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getJSON().content?.[0]?.content).toMatchObject([
        { type: "heading", content: [{ type: "text", text: "Note Title" }] },
        { type: "paragraph", content: [{ type: "text", text: "Existing body" }] }
      ]);
      expect(editor.commands.redo()).toBe(true);
      expect(editor.getJSON().content?.[0]?.content?.map((node) => node.type)).toEqual(["heading", "paragraph", "paragraph"]);
    } finally {
      editor.destroy();
    }
  });

  it.each([
    {
      label: "keeps italic",
      markedTitle: "<em>Title</em>",
      markType: "italic",
      expected: true
    },
    {
      label: "drops a link",
      markedTitle: '<a href="https://example.com">Title</a>',
      markType: "link",
      expected: false
    }
  ])("$label when Enter splits a Written Note title", ({ markedTitle, markType, expected }) => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: `<div data-type="written-note"><h3>Note ${markedTitle}</h3><p>Existing body</p></div>`
    });

    try {
      selectText(editor, "Title");
      editor.commands.setTextSelection(editor.state.selection.from + 2);

      expect(pressEditorKey(editor, "Enter")).toBe(true);
      expect(editor.state.storedMarks?.some((mark) => mark.type.name === markType) ?? false).toBe(expected);
      typeTextThroughInputRules(editor, "Next");

      const note = editor.getJSON().content?.[0];
      expect(note?.content?.map((node) => node.type)).toEqual(["heading", "paragraph", "paragraph"]);
      const body = note?.content?.[1] as JSONContent | undefined;
      const insertedText = body?.content?.find((node) => node.text?.startsWith("Next"));
      expect(insertedText?.text).toContain("Next");
      expect(JSON.stringify(insertedText).includes(`"type":"${markType}"`)).toBe(expected);
    } finally {
      editor.destroy();
    }
  });

  it("preserves a written note title soft break through persistence", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="written-note"><h3>NoteTitle</h3><p>Body</p></div>'
    });

    try {
      selectText(editor, "NoteTitle");
      editor.commands.setTextSelection(editor.state.selection.from + 4);
      expect(editor.commands.keyboardShortcut("Shift-Enter")).toBe(true);

      const update = editorJsonToContentUpdate(editor.getJSON());
      expect(update.content[0]).toMatchObject({ type: "written-note", title: "Note\nTitle" });
      const reopenedHtml = blocksToEditorHtml(update.content);
      expect(reopenedHtml).toContain("<h3>Note<br />Title</h3>");

      const reopened = new Editor({ extensions: editorExtensions, content: reopenedHtml });
      try {
        const reopenedNote = reopened.getJSON().content?.[0] as JSONContent | undefined;
        expect(reopenedNote?.content?.[0]?.content).toMatchObject([
          { type: "text", text: "Note" },
          { type: "hardBreak" },
          { type: "text", text: "Title" }
        ]);
      } finally {
        reopened.destroy();
      }
    } finally {
      editor.destroy();
    }
  });

  it("preserves written note title formatting through persistence", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<div data-type="written-note"><h3 style="text-align: center; line-height: 1.5"><strong>Styled</strong> <span style="color: rgb(193, 18, 31)"><em>Title</em></span></h3><p>Body</p></div>'
    });

    try {
      const update = editorJsonToContentUpdate(editor.getJSON());
      expect(update.content[0]).toMatchObject({
        type: "written-note",
        title: "Styled Title",
        titleHtml: '<strong>Styled</strong> <span style="color: rgb(193, 18, 31)"><em>Title</em></span>',
        titleTextAlign: "center",
        titleLineHeight: "1.5"
      });

      const reopened = new Editor({ extensions: editorExtensions, content: blocksToEditorHtml(update.content) });
      try {
        const heading = reopened.getJSON().content?.[0] as JSONContent | undefined;
        const title = heading?.content?.[0] as JSONContent | undefined;
        expect(title).toMatchObject({ type: "heading", attrs: { level: 3, textAlign: "center", lineHeight: "1.5" } });
        expect(title?.content).toMatchObject([
          { type: "text", marks: [{ type: "bold" }], text: "Styled" },
          { type: "text", text: " " },
          {
            type: "text",
            marks: [{ type: "italic" }, { type: "textStyle", attrs: { color: "rgb(193, 18, 31)" } }],
            text: "Title"
          }
        ]);
      } finally {
        reopened.destroy();
      }
    } finally {
      editor.destroy();
    }
  });

  it.each([
    {
      label: "verse line",
      content: '<div data-type="verse"><p>Line one</p></div>',
      text: "Line one",
      containerType: "verseBlock",
      paragraphTexts: ["Line", " one"]
    },
    {
      label: "written note body",
      content: '<div data-type="written-note"><h3>Title</h3><p>Body text</p></div>',
      text: "Body text",
      containerType: "writtenNote",
      paragraphTexts: ["Body", " text"]
    }
  ])("keeps native Enter paragraph splitting in a $label", ({ content, text, containerType, paragraphTexts }) => {
    const editor = new Editor({ extensions: editorExtensions, content });

    try {
      selectText(editor, text);
      editor.commands.setTextSelection(editor.state.selection.from + 4);
      expect(editor.commands.keyboardShortcut("Enter")).toBe(true);

      const container = editor.getJSON().content?.find((node) => node.type === containerType);
      const paragraphs = (container?.content?.filter((node) => node.type === "paragraph") ?? []) as JSONContent[];
      expect(paragraphs.map((node) => node.content?.[0]?.text ?? "")).toEqual(paragraphTexts);
    } finally {
      editor.destroy();
    }
  });

  it("keeps verse lines separate when Backspace is pressed at the start of a later line", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="verse"><p>Line one</p><p>Line two</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Line two", "before");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Backspace" });
      });

      const verse = (editor.getJSON().content ?? [])[1];
      expect(verse).toMatchObject({ type: "verseBlock" });
      expect(verse.content).toHaveLength(2);
      expect(verse.content?.[0]).toMatchObject({
        type: "paragraph",
        content: [{ type: "text", text: "Line one" }]
      });
      expect(verse.content?.[1]).toMatchObject({
        type: "paragraph",
        content: [{ type: "text", text: "Line two" }]
      });
    } finally {
      editor.destroy();
    }
  });

  it("keeps verse lines separate when Delete is pressed at the end of an earlier line", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="verse"><p>Line one</p><p>Line two</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Line one", "after");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      const verse = (editor.getJSON().content ?? [])[1];
      expect(verse).toMatchObject({ type: "verseBlock" });
      expect(verse.content).toHaveLength(2);
      expect(verse.content?.[0]).toMatchObject({
        type: "paragraph",
        content: [{ type: "text", text: "Line one" }]
      });
      expect(verse.content?.[1]).toMatchObject({
        type: "paragraph",
        content: [{ type: "text", text: "Line two" }]
      });
    } finally {
      editor.destroy();
    }
  });

  it("keeps a non-empty verse block when Delete is pressed before it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="verse"><p>Verse line</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Before", "after");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      expect(editor.getHTML()).toContain('data-type="verse"');
      expect(editor.getHTML()).toContain("Verse line");
    } finally {
      editor.destroy();
    }
  });

  it("keeps a non-empty written note when Delete is pressed before it", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: '<p>Before</p><div data-type="written-note"><p>Note body</p></div><p>After</p>'
    });

    try {
      placeCursorAtTextEdge(editor, "Before", "after");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Delete" });
      });

      expect(editor.getHTML()).toContain('data-type="written-note"');
      expect(editor.getHTML()).toContain("Note body");
    } finally {
      editor.destroy();
    }
  });

  it.each([
    [
      "verse block",
      "verseBlock",
      '<p>Before</p><div data-type="verse"><p>Verse line</p></div><p>After</p>',
      "Verse line"
    ],
    [
      "written note",
      "writtenNote",
      '<p>Before</p><div data-type="written-note"><p>Note body</p></div><p>After</p>',
      "Note body"
    ]
  ] as const)("keeps a non-empty %s as a sibling when Backspace is pressed after it", (_label, nodeType, content, smartBlockText) => {
    const editor = new Editor({
      extensions: editorExtensions,
      content
    });

    try {
      placeCursorAtTextEdge(editor, "After", "before");
      act(() => {
        fireEvent.keyDown(editor.view.dom, { key: "Backspace" });
      });

      const topLevel = editor.getJSON().content ?? [];
      expect(topLevel).toHaveLength(3);
      expect(topLevel[1]).toMatchObject({ type: nodeType });
      expect(topLevel[1].content).toHaveLength(1);
      expect(JSON.stringify(topLevel[1])).toContain(smartBlockText);
      expect(topLevel[2]).toMatchObject({
        type: "paragraph",
        content: [{ type: "text", text: "After" }]
      });
    } finally {
      editor.destroy();
    }
  });

  it("inserts text message blocks", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    expect(editor.commands.setTextMessage()).toBe(true);

    const json = editor.getJSON();
    const node = json.content?.find((item) => item.type === "textMessage");
    expect(node).toBeTruthy();
    expect(node?.attrs?.entries).toHaveLength(2);
    expect(node?.attrs?.entries[0]).toMatchObject({ sender: "A", direction: "incoming" });
    expect(node?.attrs?.entries[1]).toMatchObject({ sender: "B", direction: "outgoing" });
    expect(editor.getHTML()).toContain('data-type="text-message"');

    editor.destroy();
  });

  it("drops dirty primitive text message entries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>Before</p><div data-type="text-message" data-entries=\'[null,"dirty",{"id":"msg-1","sender":"A","direction":"incoming","text":"Visible"}]\'></div>'
    });

    try {
      const node = editor.getJSON().content?.find((item) => item.type === "textMessage");
      expect(node?.attrs?.entries).toHaveLength(1);
      expect(node?.attrs?.entries[0]).toMatchObject({ id: "msg-1", sender: "A", direction: "incoming", text: "Visible" });
    } finally {
      editor.destroy();
    }
  });

  it("regenerates duplicate text message entry ids", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<div data-type="text-message" data-entries=\'[{"id":"duplicate","sender":"A","direction":"incoming","text":"First"},{"id":"duplicate","sender":"B","direction":"outgoing","text":"Second"}]\'></div>'
    });

    try {
      const node = editor.getJSON().content?.find((item) => item.type === "textMessage");
      const entries = node?.attrs?.entries ?? [];

      expect(entries).toHaveLength(2);
      expect(entries[0].id).toBe("duplicate");
      expect(entries[1].id).not.toBe("duplicate");
      expect(new Set(entries.map((entry: { id: string }) => entry.id)).size).toBe(2);
    } finally {
      editor.destroy();
    }
  });

  it("inserts footnote references inline", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Sentence</p>"
    });

    expect(editor.commands.setFootnote({ id: "note-1", text: "Footnote body." })).toBe(true);

    expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteId: "note-1", noteText: "Footnote body." });
    expect(editor.getHTML()).toContain('data-type="footnote-ref"');
    expect(editor.getHTML()).toContain('data-note-id="note-1"');

    editor.destroy();
  });

  it("selects a footnote reference when its marker is clicked", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        expect(editor.commands.setFootnote({ id: "note-1", text: "Initial note" })).toBe(true);
      });

      const marker = view.getByRole("button", { name: "Edit footnote" });
      act(() => {
        fireEvent.mouseDown(marker);
      });

      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("footnoteReference");
    } finally {
      view.unmount();
      editor.destroy();
    }
  });

  it("edits footnote node-view text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        expect(editor.commands.setFootnote({ id: "note-1", text: "Initial note" })).toBe(true);
      });

      const marker = view.getByRole("button", { name: "Edit footnote" });
      fireEvent.click(marker);
      const text = view.getByLabelText("Footnote text");
      fireEvent.change(text, { target: { value: "Updated note" } });

      expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteId: "note-1", noteText: "Updated note" });
    } finally {
      view.unmount();
      editor.destroy();
    }
  });

  it("groups continuous footnote typing into one history step", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        expect(editor.commands.setFootnote({ id: "note-typing", text: "Initial note" })).toBe(true);
        editor.view.dispatch(closeHistory(editor.state.tr));
      });

      fireEvent.click(view.getByRole("button", { name: "Edit footnote" }));
      const footnoteText = () => view.getByLabelText("Footnote text");
      footnoteText().focus();
      fireEvent.change(footnoteText(), { target: { value: "First note" } });
      fireEvent.change(footnoteText(), { target: { value: "Second note" } });
      fireEvent.change(footnoteText(), { target: { value: "Final note" } });
      fireEvent.blur(footnoteText());

      expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteText: "Final note" });
      act(() => {
        expect(editor.commands.undo()).toBe(true);
      });
      expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteText: "Initial note" });
      act(() => {
        expect(editor.commands.redo()).toBe(true);
      });
      expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteText: "Final note" });
    } finally {
      view.unmount();
      editor.destroy();
    }
  });

  it("keeps footnote removal separate from following typing", () => {
    const restoreEditorGeometry = stubEditorGeometry();
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before after</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        placeCursorAtTextEdge(editor, "Before", "after");
        expect(editor.commands.setFootnote({ id: "note-remove", text: "Remove me" })).toBe(true);
        editor.view.dispatch(closeHistory(editor.state.tr));
      });

      fireEvent.click(view.getByRole("button", { name: "Edit footnote" }));
      fireEvent.click(view.getByRole("button", { name: "Remove" }));
      expect(footnoteReferenceAttrs(editor)).toBeUndefined();
      const textAfterRemoval = editor.getText();

      act(() => {
        expect(editor.commands.insertContent("tail")).toBe(true);
      });
      expect(editor.getText()).toContain("tail");

      act(() => {
        expect(editor.commands.undo()).toBe(true);
      });
      expect(editor.getText()).toBe(textAfterRemoval);
      expect(footnoteReferenceAttrs(editor)).toBeUndefined();

      act(() => {
        expect(editor.commands.undo()).toBe(true);
      });
      expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteId: "note-remove", noteText: "Remove me" });
    } finally {
      view.unmount();
      editor.destroy();
      restoreEditorGeometry();
    }
  });

  it("uses only native Command shortcuts for footnote node-view history on macOS", () => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        expect(editor.commands.setFootnote({ id: "note-platform", text: "Initial note" })).toBe(true);
      });
      const marker = view.getByRole("button", { name: "Edit footnote" });
      fireEvent.click(marker);
      const footnoteText = view.getByLabelText("Footnote text");
      fireEvent.focus(footnoteText);
      fireEvent.change(footnoteText, { target: { value: "Updated note" } });

      marker.focus();
      const ctrlUndo = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        marker.dispatchEvent(ctrlUndo);
      });
      expect(ctrlUndo.defaultPrevented).toBe(false);
      expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteText: "Updated note" });

      fireEvent.keyDown(marker, { key: "z", metaKey: true });
      expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteText: "Initial note" });

      const commandY = new KeyboardEvent("keydown", { key: "y", metaKey: true, bubbles: true, cancelable: true });
      act(() => {
        marker.dispatchEvent(commandY);
      });
      expect(commandY.defaultPrevented).toBe(false);
      expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteText: "Initial note" });

      fireEvent.keyDown(marker, { key: "z", metaKey: true, shiftKey: true });
      expect(footnoteReferenceAttrs(editor)).toMatchObject({ noteText: "Updated note" });
    } finally {
      view.unmount();
      editor.destroy();
      platformSpy.mockRestore();
    }
  });

  it("edits text message node-view entries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        expect(editor.commands.setTextMessage()).toBe(true);
      });

      const sender = view.container.querySelector<HTMLInputElement>('input[aria-label="Message 1 sender"]');
      const text = view.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message 1 text"]');
      const direction = view.container.querySelector<HTMLButtonElement>('button[aria-label="Set message 1 outgoing"]');
      const add = view.container.querySelector<HTMLButtonElement>('button[aria-label="Add message"]');

      expect(sender).not.toBeNull();
      expect(text).not.toBeNull();
      expect(direction).not.toBeNull();
      expect(add).not.toBeNull();

      fireEvent.change(sender!, { target: { value: "Detective" } });
      fireEvent.change(text!, { target: { value: "Where are you?" } });
      fireEvent.click(direction!);
      fireEvent.click(add!);

      const attrs = editor.getJSON().content?.find((node) => node.type === "textMessage")?.attrs;
      expect(attrs?.entries[0]).toMatchObject({
        sender: "Detective",
        direction: "outgoing",
        text: "Where are you?"
      });
      expect(attrs?.entries).toHaveLength(3);
    } finally {
      view.unmount();
      editor.destroy();
    }
  });

  it("does not create history when the active text message direction is clicked again", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: blocksToEditorHtml([
        {
          id: "message-1",
          type: "text-message",
          entries: [{ id: "entry-1", sender: "A", direction: "incoming", text: "Hello" }]
        }
      ])
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      const incoming = view.container.querySelector<HTMLButtonElement>('button[aria-label="Set message 1 incoming"]');
      expect(incoming).not.toBeNull();
      expect(incoming).toHaveAttribute("aria-pressed", "true");
      expect(editor.can().undo()).toBe(false);

      fireEvent.click(incoming!);

      expect(textMessageEntries(editor)[0]).toMatchObject({ direction: "incoming" });
      expect(editor.can().undo()).toBe(false);
    } finally {
      view.unmount();
      editor.destroy();
    }
  });

  it("groups continuous text message typing into one history step", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        expect(editor.commands.setTextMessage()).toBe(true);
        editor.view.dispatch(closeHistory(editor.state.tr));
      });

      const sender = view.container.querySelector<HTMLInputElement>('input[aria-label="Message 1 sender"]');
      const text = view.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message 1 text"]');
      expect(sender).not.toBeNull();
      expect(text).not.toBeNull();
      fireEvent.focus(sender!);
      fireEvent.change(sender!, { target: { value: "Detect" } });
      fireEvent.change(sender!, { target: { value: "Detective" } });
      fireEvent.blur(sender!);
      fireEvent.focus(text!);
      fireEvent.change(text!, { target: { value: "First clue" } });
      fireEvent.change(text!, { target: { value: "Second clue" } });
      fireEvent.change(text!, { target: { value: "Final clue" } });
      fireEvent.blur(text!);

      expect(textMessageEntries(editor)[0]).toMatchObject({ sender: "Detective", text: "Final clue" });
      act(() => {
        expect(editor.commands.undo()).toBe(true);
      });
      expect(textMessageEntries(editor)[0]).toMatchObject({ sender: "Detective", text: "" });
      act(() => {
        expect(editor.commands.undo()).toBe(true);
      });
      expect(textMessageEntries(editor)[0]).toMatchObject({ sender: "A", text: "" });
      act(() => {
        expect(editor.commands.redo()).toBe(true);
      });
      expect(textMessageEntries(editor)[0]).toMatchObject({ sender: "Detective", text: "" });
      act(() => {
        expect(editor.commands.redo()).toBe(true);
      });
      expect(textMessageEntries(editor)[0]).toMatchObject({ sender: "Detective", text: "Final clue" });
    } finally {
      view.unmount();
      editor.destroy();
    }
  });

  it("uses only native Command shortcuts for text message node-view history on macOS", () => {
    const platformSpy = vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
    const editor = new Editor({
      extensions: editorExtensions,
      content: blocksToEditorHtml([
        {
          id: "message-platform",
          type: "text-message",
          entries: [{ id: "entry-platform", sender: "A", direction: "incoming", text: "Hello" }]
        }
      ])
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      const add = view.getByRole("button", { name: "Add message" });
      fireEvent.click(add);
      expect(textMessageEntries(editor)).toHaveLength(2);

      add.focus();
      const ctrlUndo = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
      act(() => {
        add.dispatchEvent(ctrlUndo);
      });
      expect(ctrlUndo.defaultPrevented).toBe(false);
      expect(textMessageEntries(editor)).toHaveLength(2);

      fireEvent.keyDown(add, { key: "z", metaKey: true });
      expect(textMessageEntries(editor)).toHaveLength(1);

      const commandY = new KeyboardEvent("keydown", { key: "y", metaKey: true, bubbles: true, cancelable: true });
      act(() => {
        add.dispatchEvent(commandY);
      });
      expect(commandY.defaultPrevented).toBe(false);
      expect(textMessageEntries(editor)).toHaveLength(1);

      fireEvent.keyDown(add, { key: "z", metaKey: true, shiftKey: true });
      expect(textMessageEntries(editor)).toHaveLength(2);
    } finally {
      view.unmount();
      editor.destroy();
      platformSpy.mockRestore();
    }
  });

  it("keeps text message row removal undoable without reverting prior row edits", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    const view = render(createElement(EditorContent, { editor }));

    try {
      act(() => {
        expect(editor.commands.setTextMessage()).toBe(true);
      });

      const senderOne = view.container.querySelector<HTMLInputElement>('input[aria-label="Message 1 sender"]');
      const textOne = view.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message 1 text"]');
      const senderTwo = view.container.querySelector<HTMLInputElement>('input[aria-label="Message 2 sender"]');
      const textTwo = view.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message 2 text"]');
      const add = view.container.querySelector<HTMLButtonElement>('button[aria-label="Add message"]');

      expect(senderOne).not.toBeNull();
      expect(textOne).not.toBeNull();
      expect(senderTwo).not.toBeNull();
      expect(textTwo).not.toBeNull();
      expect(add).not.toBeNull();

      fireEvent.change(senderOne!, { target: { value: "Detective" } });
      fireEvent.change(textOne!, { target: { value: "Where are you?" } });
      fireEvent.change(senderTwo!, { target: { value: "Witness" } });
      fireEvent.change(textTwo!, { target: { value: "Outside." } });
      fireEvent.click(add!);

      const senderThree = view.container.querySelector<HTMLInputElement>('input[aria-label="Message 3 sender"]');
      const textThree = view.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message 3 text"]');
      const outgoingThree = view.container.querySelector<HTMLButtonElement>('button[aria-label="Set message 3 outgoing"]');

      expect(senderThree).not.toBeNull();
      expect(textThree).not.toBeNull();
      expect(outgoingThree).not.toBeNull();

      fireEvent.change(senderThree!, { target: { value: "Captain" } });
      fireEvent.change(textThree!, { target: { value: "Meet me there." } });
      fireEvent.click(outgoingThree!);

      const removeTwo = view.container.querySelector<HTMLButtonElement>('button[aria-label="Remove message 2"]');
      expect(removeTwo).not.toBeNull();
      fireEvent.click(removeTwo!);

      expect(textMessageEntries(editor)).toEqual([
        { sender: "Detective", direction: "incoming", text: "Where are you?" },
        { sender: "Captain", direction: "outgoing", text: "Meet me there." }
      ]);

      act(() => {
        expect(editor.commands.undo()).toBe(true);
      });
      expect(textMessageEntries(editor)).toEqual([
        { sender: "Detective", direction: "incoming", text: "Where are you?" },
        { sender: "Witness", direction: "outgoing", text: "Outside." },
        { sender: "Captain", direction: "outgoing", text: "Meet me there." }
      ]);

      act(() => {
        expect(editor.commands.redo()).toBe(true);
      });
      expect(textMessageEntries(editor)).toEqual([
        { sender: "Detective", direction: "incoming", text: "Where are you?" },
        { sender: "Captain", direction: "outgoing", text: "Meet me there." }
      ]);
    } finally {
      view.unmount();
      editor.destroy();
    }
  });

  it("normalizes plain text paste into paragraphs and lists", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.selectAll();
      pastePlainText(editor, "Intro line\n\n- Alpha\n- Beta\n\n1. First\n2. Second\n\nTail line");

      const html = withoutBlockIds(editor.getHTML());
      expect(html).toContain("<p>Intro line</p>");
      expect(html).toContain("<ul>");
      expect(html).toContain("<li><p>Alpha</p></li>");
      expect(html).toContain("<li><p>Beta</p></li>");
      expect(html).toContain("<ol>");
      expect(html).toContain("<li><p>First</p></li>");
      expect(html).toContain("<li><p>Second</p></li>");
      expect(html).toContain("<p>Tail line</p>");

      expect(editor.commands.undo()).toBe(true);
      expect(withoutBlockIds(editor.getHTML())).toBe("<p>Before</p>");

      expect(editor.commands.redo()).toBe(true);
      expect(withoutBlockIds(editor.getHTML())).toContain("<li><p>Second</p></li>");
    } finally {
      editor.destroy();
    }
  });

  it("preserves a non-default ordered-list start when pasting plain text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.selectAll();
      pastePlainText(editor, "3. Third\n4. Fourth");

      expect(withoutBlockIds(editor.getHTML())).toContain('<ol start="3">');
      expect(withoutBlockIds(editor.getHTML())).toContain("<li><p>Third</p></li>");
      expect(withoutBlockIds(editor.getHTML())).toContain("<li><p>Fourth</p></li>");
      expect(editor.getJSON().content?.[0]).toMatchObject({ type: "orderedList", attrs: { start: 3 } });
      expect(undoDepth(editor.state)).toBe(1);

      expect(editor.commands.undo()).toBe(true);
      expect(withoutBlockIds(editor.getHTML())).toBe("<p>Before</p>");
      expect(editor.commands.redo()).toBe(true);
      expect(withoutBlockIds(editor.getHTML())).toContain('<ol start="3">');
    } finally {
      editor.destroy();
    }
  });

  it("handles color and font-size setting in empty selection and clearing formatting without affecting previous text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p></p>"
    });

    try {
      editor.commands.focus();
      expect(editor.state.selection.empty).toBe(true);

      expect(editor.commands.setFontSize("30pt")).toBe(true);
      expect(editor.commands.setTextColor("#c1121f")).toBe(true);

      editor.commands.insertContent("Styled");
      expect(editor.getHTML()).toContain("font-size: 30pt;");
      expect(editor.getHTML()).toContain("color: rgb(193, 18, 31);");
      expect(editor.getHTML()).toContain("Styled");

      expect(editor.state.selection.empty).toBe(true);

      editor.commands.unsetMark("textStyle");
      editor.commands.insertContent(" Ordinary");

      const html = editor.getHTML();
      expect(html).toContain("font-size: 30pt;");
      expect(html).toContain("color: rgb(193, 18, 31);");
      expect(html).toContain(">Styled</span>");
      expect(html).toContain(" Ordinary");
      expect(html).not.toMatch(/Ordinary[^<]*<\/span>/);
      expect(html).not.toContain(">Styled Ordinary</span>");
    } finally {
      editor.destroy();
    }
  });

  it("handles font-size setting back to default in empty selection to restore ordinary input", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p></p>"
    });

    try {
      editor.commands.focus();
      expect(editor.state.selection.empty).toBe(true);

      expect(editor.commands.setFontSize("30pt")).toBe(true);
      editor.commands.insertContent("Styled");
      expect(editor.getHTML()).toContain("font-size: 30pt;");

      expect(editor.commands.setFontSize("11pt")).toBe(true);
      editor.commands.insertContent(" Ordinary");

      const html = editor.getHTML();
      expect(html).toContain("font-size: 30pt;");
      expect(html).toContain(">Styled</span> Ordinary");
      expect(html).not.toContain("font-size: 11pt");
    } finally {
      editor.destroy();
    }
  });
});
