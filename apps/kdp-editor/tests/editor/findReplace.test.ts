import { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { editorExtensions } from "../../src/editor/editorExtensions";
import { findNextInEditor, findPreviousInEditor, replaceAllInEditor } from "../../src/editor/findReplace";

describe("findReplace", () => {
  function selectedText(editor: Editor): string {
    const { from, to } = editor.state.selection;
    return editor.state.doc.textBetween(from, to);
  }

  function firstNodeByType(editor: Editor, typeName: string): ProseMirrorNode | null {
    let found: ProseMirrorNode | null = null;
    editor.state.doc.descendants((node) => {
      if (node.type.name !== typeName) return true;
      found = node;
      return false;
    });
    return found;
  }

  function firstNodePositionByType(editor: Editor, typeName: string): number | null {
    let found: number | null = null;
    editor.state.doc.descendants((node, position) => {
      if (node.type.name !== typeName) return true;
      found = position;
      return false;
    });
    return found;
  }

  function insertImageWithMetadata(editor: Editor): void {
    editor.commands.insertContent({
      type: "image",
      attrs: {
        src: "data:image/png;base64,qa",
        alt: "Map of the archive",
        caption: "Archive entrance caption"
      }
    });
  }

  it("finds the next match after the current selection and wraps to the first match", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("Alpha");

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("alpha");

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("Alpha");

    editor.destroy();
  });

  it("keeps match positions aligned after Unicode case folding expands", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>İ Alpha</p>"
    });

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("Alpha");

    editor.destroy();
  });

  it("preserves contextual Unicode case folding while mapping positions", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>ΟΣ</p>"
    });

    expect(findNextInEditor(editor, "ος")).toBe(true);
    expect(selectedText(editor)).toBe("ΟΣ");

    editor.destroy();
  });

  it("finds the previous match before the current selection and wraps to the last match", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(findNextInEditor(editor, "alpha")).toBe(true);

    expect(findPreviousInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("Alpha");

    expect(findPreviousInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("alpha");

    editor.destroy();
  });

  it("finds the containing match when searching previous from inside a match", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(findNextInEditor(editor, "alpha")).toBe(true);
    const insideSecondMatch = editor.state.selection.from + 2;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, insideSecondMatch)));

    expect(findPreviousInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("alpha");

    editor.destroy();
  });

  it("finds the current match when searching previous from the end of a match", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(findNextInEditor(editor, "alpha")).toBe(true);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, editor.state.selection.to)));

    expect(findPreviousInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("alpha");

    editor.destroy();
  });

  it("finds the containing match when searching next from inside a match", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    const insideFirstMatch = editor.state.selection.from + 2;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, insideFirstMatch)));

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("Alpha");

    editor.destroy();
  });

  it("finds the containing match when searching next from a partial selection inside a match", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    try {
      expect(findNextInEditor(editor, "alpha")).toBe(true);
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, editor.state.selection.from + 1, editor.state.selection.to - 1)));

      expect(findNextInEditor(editor, "alpha")).toBe(true);
      expect(selectedText(editor)).toBe("Alpha");
    } finally {
      editor.destroy();
    }
  });

  it("finds the containing match when searching previous from a partial selection inside a match", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    try {
      expect(findNextInEditor(editor, "alpha")).toBe(true);
      expect(findNextInEditor(editor, "alpha")).toBe(true);
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, editor.state.selection.from + 1, editor.state.selection.to - 1)));

      expect(findPreviousInEditor(editor, "alpha")).toBe(true);
      expect(selectedText(editor)).toBe("alpha");
    } finally {
      editor.destroy();
    }
  });

  it("finds the following match when searching next from the end of a match", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, editor.state.selection.to)));

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("alpha");

    editor.destroy();
  });

  it("wraps to the first match when searching next from the final match end", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(findNextInEditor(editor, "alpha")).toBe(true);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, editor.state.selection.to)));

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("Alpha");

    editor.destroy();
  });

  it("wraps to the final match when searching previous from the first match start", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta alpha</p>"
    });

    expect(findNextInEditor(editor, "alpha")).toBe(true);
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, editor.state.selection.from)));

    expect(findPreviousInEditor(editor, "alpha")).toBe(true);
    expect(selectedText(editor)).toBe("alpha");

    editor.destroy();
  });

  it("finds text across inline formatting boundaries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Al<strong>pha</strong> beta</p>"
    });

    expect(findNextInEditor(editor, "Alpha")).toBe(true);
    expect(selectedText(editor)).toBe("Alpha");

    editor.destroy();
  });

  it("does not find text across inline footnote boundaries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>foo bar</p>"
    });

    editor.commands.setTextSelection(4);
    editor.commands.setFootnote({ id: "note-a", text: "Footnote body." });

    expect(findNextInEditor(editor, "foobar")).toBe(false);
    expect(firstNodeByType(editor, "footnoteReference")).not.toBeNull();

    editor.destroy();
  });

  it("does not find text across hard break boundaries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>foo<br>bar</p>"
    });

    expect(findNextInEditor(editor, "foobar")).toBe(false);
    expect(editor.getHTML()).toContain("<br");

    editor.destroy();
  });

  it("finds text stored inside text message entries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    editor.commands.setTextMessage([
      { id: "msg-a", sender: "A", direction: "incoming", text: "The hidden clue is here." }
    ]);

    expect(findNextInEditor(editor, "hidden clue")).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("textMessage");

    editor.destroy();
  });

  it("finds text message entries with dirty sender fields", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.insertContent({
        type: "textMessage",
        attrs: {
          entries: [{ id: "msg-a", sender: null, direction: "incoming", text: "The hidden clue is here." }]
        }
      });

      expect(findNextInEditor(editor, "hidden clue")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("textMessage");
    } finally {
      editor.destroy();
    }
  });

  it("finds text message entries after dirty empty entries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.insertContent({
        type: "textMessage",
        attrs: {
          entries: [null, { id: "msg-a", sender: "A", direction: "incoming", text: "The hidden clue is here." }]
        }
      });

      expect(findNextInEditor(editor, "hidden clue")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("textMessage");
    } finally {
      editor.destroy();
    }
  });

  it("finds previous text stored inside text message entries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p><p>After</p>"
    });

    try {
      editor.commands.setTextMessage([
        { id: "msg-a", sender: "A", direction: "incoming", text: "The hidden clue is here." }
      ]);
      editor.commands.insertContent("<p>After</p>");
      editor.commands.focus("end");

      expect(findPreviousInEditor(editor, "hidden clue")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("textMessage");
    } finally {
      editor.destroy();
    }
  });

  it("finds text stored inside footnote note bodies", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });
    editor.commands.setFootnote({ id: "note-a", text: "The footnote clue is here." });

    expect(findNextInEditor(editor, "footnote clue")).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("footnoteReference");

    editor.destroy();
  });

  it("finds text stored inside image alt text and captions", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    insertImageWithMetadata(editor);

    expect(findNextInEditor(editor, "entrance caption")).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");

    expect(findPreviousInEditor(editor, "map of")).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");

    editor.destroy();
  });

  it("finds a new query inside the currently selected attribute node before later text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>Before caption</p><img src="data:image/png;base64,qa" alt="Archive map" data-caption="Image caption" /><p>After caption</p>'
    });

    try {
      expect(findNextInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");

      expect(findNextInEditor(editor, "caption")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");
    } finally {
      editor.destroy();
    }
  });

  it("finds a new query inside the currently selected attribute node before earlier text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>Before caption</p><img src="data:image/png;base64,qa" alt="Archive map" data-caption="Image caption" /><p>After caption</p>'
    });

    try {
      expect(findNextInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");

      expect(findPreviousInEditor(editor, "caption")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");
    } finally {
      editor.destroy();
    }
  });

  it("continues through multiple attribute matches when the query casing changes before moving forward", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>Before</p><img src="data:image/png;base64,qa" alt="Archive map" data-caption="Archive caption" /><p>After archive</p>'
    });

    try {
      expect(findNextInEditor(editor, "ARCHIVE")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");

      expect(findNextInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");

      expect(findNextInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(TextSelection);
      expect(selectedText(editor)).toBe("archive");
    } finally {
      editor.destroy();
    }
  });

  it("continues backward through multiple attribute matches when the query casing changes before moving to earlier text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>Before archive</p><img src="data:image/png;base64,qa" alt="Archive map" data-caption="Archive caption" /><p>After</p>'
    });

    try {
      editor.commands.focus("end");

      expect(findPreviousInEditor(editor, "ARCHIVE")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");

      expect(findPreviousInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("image");

      expect(findPreviousInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(TextSelection);
      expect(selectedText(editor)).toBe("archive");
    } finally {
      editor.destroy();
    }
  });

  it("walks forward through repeated matches inside one text message before later text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.setTextMessage([
        { id: "msg-a", sender: "Archive sender", direction: "incoming", text: "Archive one archive two." }
      ]);
      editor.commands.insertContent("<p>Later archive</p>");
      editor.commands.focus("start");

      expect(findNextInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);

      expect(findNextInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);

      expect(findNextInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);

      expect(findNextInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(TextSelection);
      expect(selectedText(editor)).toBe("archive");
    } finally {
      editor.destroy();
    }
  });

  it("walks backward through repeated matches inside one text message before earlier text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Earlier archive" }] },
          {
            type: "textMessage",
            attrs: {
              entries: [{ id: "msg-a", sender: "Archive sender", direction: "incoming", text: "Archive one archive two." }]
            }
          },
          { type: "paragraph", content: [{ type: "text", text: "After" }] }
        ]
      }
    });

    try {
      editor.commands.focus("end");

      expect(findPreviousInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);

      expect(findPreviousInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);

      expect(findPreviousInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);

      expect(findPreviousInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(TextSelection);
      expect(selectedText(editor)).toBe("archive");
    } finally {
      editor.destroy();
    }
  });

  it("finds previous text stored inside footnote note bodies", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before </p>"
    });

    try {
      editor.commands.setFootnote({ id: "note-a", text: "The footnote clue is here." });
      editor.commands.insertContent("<p>After</p>");
      editor.commands.focus("end");

      expect(findPreviousInEditor(editor, "footnote clue")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("footnoteReference");
    } finally {
      editor.destroy();
    }
  });

  it("walks backward through repeated matches inside one footnote before earlier text", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>Earlier archive <sup data-type="footnote-ref" data-note-id="note-a" data-note-text="Archive one archive two"></sup> tail</p>'
    });

    try {
      const footnotePosition = firstNodePositionByType(editor, "footnoteReference");
      expect(footnotePosition).not.toBeNull();
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, footnotePosition! + 1)));

      expect(findPreviousInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);

      expect(findPreviousInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);

      expect(findPreviousInEditor(editor, "archive")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(TextSelection);
      expect(selectedText(editor)).toBe("archive");
    } finally {
      editor.destroy();
    }
  });

  it("finds the nearest next attribute match before later text matches", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content:
        '<p>First clue <sup data-type="footnote-ref" data-note-id="note-a" data-note-text="Footnote clue"></sup> last clue</p>'
    });

    try {
      const footnotePosition = firstNodePositionByType(editor, "footnoteReference");
      expect(footnotePosition).not.toBeNull();
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, footnotePosition!)));

      expect(findNextInEditor(editor, "clue")).toBe(true);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.$from.nodeAfter?.type.name).toBe("footnoteReference");
    } finally {
      editor.destroy();
    }
  });

  it("finds and replaces whitespace-only queries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p></p>"
    });
    editor.commands.insertContent("Alpha  beta   gamma");

    expect(findNextInEditor(editor, "  ")).toBe(true);
    expect(selectedText(editor)).toBe("  ");

    expect(replaceAllInEditor(editor, "  ", " ")).toBe(2);
    expect(editor.getText()).toBe("Alpha beta  gamma");

    editor.destroy();
  });

  it("does not move the selection for an empty search query", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta</p>"
    });
    const originalFrom = editor.state.selection.from;
    const originalTo = editor.state.selection.to;

    expect(findNextInEditor(editor, "")).toBe(false);
    expect(findPreviousInEditor(editor, "")).toBe(false);
    expect(editor.state.selection.from).toBe(originalFrom);
    expect(editor.state.selection.to).toBe(originalTo);

    editor.destroy();
  });

  it("replaces text in the active editor document", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>blue door, blue room</p>"
    });

    expect(replaceAllInEditor(editor, "blue", "green")).toBe(2);
    expect(editor.getText()).toBe("green door, green room");

    editor.destroy();
  });

  it("replaces repeated matches without shifting later match positions", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta Alpha</p>"
    });

    expect(replaceAllInEditor(editor, "Alpha", "Omega")).toBe(2);
    expect(editor.getText()).toBe("Omega beta Omega");

    editor.destroy();
  });

  it("keeps replace all as one undoable history step", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p></p>"
    });

    try {
      editor.commands.insertContent("Alpha beta Alpha");

      expect(replaceAllInEditor(editor, "Alpha", "Omega")).toBe(2);
      expect(editor.getText()).toBe("Omega beta Omega");

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("Alpha beta Alpha");

      expect(editor.commands.redo()).toBe(true);
      expect(editor.getText()).toBe("Omega beta Omega");
    } finally {
      editor.destroy();
    }
  });

  it("does not create history when replace all leaves the document unchanged", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha beta Alpha</p>"
    });

    try {
      expect(editor.can().undo()).toBe(false);
      expect(replaceAllInEditor(editor, "Alpha", "Alpha")).toBe(2);
      expect(editor.getText()).toBe("Alpha beta Alpha");
      expect(editor.can().undo()).toBe(false);
    } finally {
      editor.destroy();
    }
  });

  it("keeps typing after replace all in a separate history step", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p></p>"
    });

    try {
      editor.commands.insertContent("Prefix Alpha");

      expect(replaceAllInEditor(editor, "Alpha", "Omega")).toBe(1);
      expect(editor.commands.insertContent("!")).toBe(true);
      expect(editor.getText()).toBe("Prefix Omega!");

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("Prefix Omega");

      expect(editor.commands.undo()).toBe(true);
      expect(editor.getText()).toBe("Prefix Alpha");
    } finally {
      editor.destroy();
    }
  });

  it("replaces matches across inline formatting boundaries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Al<strong>pha</strong> beta</p>"
    });

    expect(replaceAllInEditor(editor, "Alpha", "Omega")).toBe(1);
    expect(editor.getText()).toBe("Omega beta");
    expect(editor.getHTML()).not.toContain("<strong>");

    editor.destroy();
  });

  it("keeps cursor stored marks out of replace-all matches", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Alpha <em>Alpha</em></p><p>Cursor</p>"
    });

    try {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      editor.commands.setMark("bold");
      expect(editor.state.storedMarks?.map((mark) => mark.type.name)).toEqual(["bold"]);

      expect(replaceAllInEditor(editor, "Alpha", "Omega")).toBe(2);

      expect(editor.getJSON().content?.[0]?.content).toEqual([
        { type: "text", text: "Omega " },
        { type: "text", marks: [{ type: "italic" }], text: "Omega" }
      ]);
      expect(editor.state.storedMarks?.map((mark) => mark.type.name)).toEqual(["bold"]);
    } finally {
      editor.destroy();
    }
  });

  it("does not replace text across inline footnote boundaries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>foo bar</p>"
    });

    try {
      editor.commands.setTextSelection(4);
      editor.commands.setFootnote({ id: "note-a", text: "Footnote body." });

      expect(replaceAllInEditor(editor, "foobar", "baz")).toBe(0);
      expect(editor.getText()).toContain("foo");
      expect(editor.getText()).toContain("bar");
      expect(firstNodeByType(editor, "footnoteReference")).not.toBeNull();
    } finally {
      editor.destroy();
    }
  });

  it("replaces text stored inside text message entries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.setTextMessage([
        { id: "msg-a", sender: "A", direction: "incoming", text: "The hidden clue is here." }
      ]);

      expect(replaceAllInEditor(editor, "hidden clue", "public note")).toBe(1);
      const textMessage = firstNodeByType(editor, "textMessage");
      expect(textMessage?.attrs.entries[0].text).toBe("The public note is here.");
    } finally {
      editor.destroy();
    }
  });

  it("replaces text message entries after dirty empty entries", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.insertContent({
        type: "textMessage",
        attrs: {
          entries: [null, { id: "msg-a", sender: "A", direction: "incoming", text: "The hidden clue is here." }]
        }
      });

      expect(replaceAllInEditor(editor, "hidden clue", "public note")).toBe(1);
      const textMessage = firstNodeByType(editor, "textMessage");
      expect(textMessage?.attrs.entries).toHaveLength(1);
      expect(textMessage?.attrs.entries[0].text).toBe("The public note is here.");
    } finally {
      editor.destroy();
    }
  });

  it("replaces text stored inside footnote note bodies", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      editor.commands.setFootnote({ id: "note-a", text: "The footnote clue is here." });

      expect(replaceAllInEditor(editor, "footnote clue", "margin note")).toBe(1);
      const footnote = firstNodeByType(editor, "footnoteReference");
      expect(footnote?.attrs.noteText).toBe("The margin note is here.");
    } finally {
      editor.destroy();
    }
  });

  it("replaces text stored inside image alt text and captions", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Before</p>"
    });

    try {
      insertImageWithMetadata(editor);

      expect(replaceAllInEditor(editor, "archive", "station")).toBe(2);
      const image = firstNodeByType(editor, "image");
      expect(image?.attrs.alt).toBe("Map of the station");
      expect(image?.attrs.caption).toBe("station entrance caption");
    } finally {
      editor.destroy();
    }
  });
});
