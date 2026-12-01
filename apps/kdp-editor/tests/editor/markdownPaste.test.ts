import { Editor } from "@tiptap/core";
import { undoDepth } from "@tiptap/pm/history";
import { describe, expect, it } from "vitest";
import { editorExtensions } from "../../src/editor/editorExtensions";
import { looksLikeMarkdown, markdownToEditorHtml } from "../../src/editor/markdownPaste";

function withoutBlockIds(html: string): string {
  return html.replace(/\sdata-block-id="[^"]*"/g, "");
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

function pasteClipboard(editor: Editor, plainText: string, html: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      types: ["text/html", "text/plain"],
      getData: (type: string) => {
        if (type === "text/html") return html;
        if (type === "text/plain") return plainText;
        return "";
      }
    }
  });
  editor.view.dom.dispatchEvent(event);
}

function selectText(editor: Editor, target: string) {
  let foundFrom = -1;
  let foundTo = -1;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return true;
    const index = node.text.indexOf(target);
    if (index >= 0) {
      foundFrom = pos + index;
      foundTo = foundFrom + target.length;
      return false;
    }
    return true;
  });
  if (foundFrom < 0) throw new Error(`Could not find text "${target}"`);
  editor.commands.setTextSelection({ from: foundFrom, to: foundTo });
}

describe("markdownPaste helpers", () => {
  it("detects strong Markdown signals conservatively", () => {
    expect(looksLikeMarkdown("# Chapter One")).toBe(true);
    expect(looksLikeMarkdown("## Subheading")).toBe(true);
    expect(looksLikeMarkdown("A **bold** word")).toBe(true);
    expect(looksLikeMarkdown("An *italic* or _italic_ phrase")).toBe(true);
    expect(looksLikeMarkdown("Use `inlineCode()` here")).toBe(true);
    expect(looksLikeMarkdown("Visit [KDP](https://kdp.amazon.com)")).toBe(true);
    expect(looksLikeMarkdown("- First\n- Second")).toBe(true);
    expect(looksLikeMarkdown("1. First\n2. Second")).toBe(true);
    expect(looksLikeMarkdown("> Quoted line")).toBe(true);
    expect(looksLikeMarkdown("---")).toBe(true);
    expect(looksLikeMarkdown("***")).toBe(true);

    expect(looksLikeMarkdown("Just ordinary prose without any special syntax.")).toBe(false);
    expect(looksLikeMarkdown("First paragraph.\n\nSecond paragraph with 2 * 3 = 6 and file_name_v1.")).toBe(false);
    expect(looksLikeMarkdown("Price is $5 - $10 for 1. item on a single line.")).toBe(false);
  });

  it("converts Markdown constructs into sanitized editor HTML", () => {
    const markdown = [
      "# Main Heading",
      "",
      "## Sub Heading",
      "",
      "##### Deep Heading",
      "",
      "Paragraph with **bold**, *italic*, _also italic_, ~~struck~~, `code`, and [link](https://example.com).",
      "",
      "- Alpha",
      "- Beta",
      "",
      "3. Third",
      "4. Fourth",
      "",
      "> Blockquote text",
      "",
      "---",
      "",
      "***"
    ].join("\n");

    const html = markdownToEditorHtml(markdown);
    expect(html).toContain("<h1>Main Heading</h1>");
    expect(html).toContain("<h2>Sub Heading</h2>");
    expect(html).toContain("<h4>Deep Heading</h4>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<em>also italic</em>");
    expect(html).toContain("struck");
    expect(html).not.toContain("~~");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain('<a href="https://example.com">link</a>');
    expect(html).toContain("<ul><li><p>Alpha</p></li><li><p>Beta</p></li></ul>");
    expect(html).toContain('<ol start="3"><li><p>Third</p></li><li><p>Fourth</p></li></ol>');
    expect(html).toContain("<blockquote><p>Blockquote text</p></blockquote>");
    expect(html).toContain("<hr>");
    expect(html).toContain('<div data-type="scene-break" data-marker="***"></div>');
  });

  it("strips unsafe URLs in Markdown links", () => {
    const html = markdownToEditorHtml("Click [bad](javascript:alert(1)) or [good](https://example.com)");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("bad");
    expect(html).toContain('<a href="https://example.com">good</a>');
  });
});

describe("editor Markdown paste integration", () => {
  it("converts pasted plain-text Markdown into formatted blocks and marks", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Replace me</p>"
    });

    try {
      editor.commands.selectAll();
      pastePlainText(
        editor,
        "# Title\n\nParagraph with **bold**, *italic*, `code`, and [site](https://example.com).\n\n> Quoted\n\n---\n\n***"
      );

      const html = withoutBlockIds(editor.getHTML());
      expect(html).toContain("<h1>Title</h1>");
      expect(html).toContain("<strong>bold</strong>");
      expect(html).toContain("<em>italic</em>");
      expect(html).toContain("<code>code</code>");
      expect(html).toContain('href="https://example.com"');
      expect(html).toContain("<blockquote><p>Quoted</p></blockquote>");
      expect(html).toContain("<hr>");
      expect(html).toContain('data-type="scene-break"');
      expect(undoDepth(editor.state)).toBe(1);

      expect(editor.commands.undo()).toBe(true);
      expect(withoutBlockIds(editor.getHTML())).toBe("<p>Replace me</p>");
    } finally {
      editor.destroy();
    }
  });

  it("converts Markdown when clipboard HTML is a trivial plain-text wrapper", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Replace me</p>"
    });

    try {
      editor.commands.selectAll();
      const md = "## Section\n\nSome **bold** and *italic* text\n\n- One\n- Two";
      const trivialHtml = '<div style="font-family: Consolas, monospace"><div>## Section</div><div><br></div><div>Some **bold** and *italic* text</div><div><br></div><div>- One</div><div>- Two</div></div>';
      pasteClipboard(editor, md, trivialHtml);

      const html = withoutBlockIds(editor.getHTML());
      expect(html).toContain("<h2>Section</h2>");
      expect(html).toContain("<strong>bold</strong>");
      expect(html).toContain("<em>italic</em>");
      expect(html).toContain("<ul><li><p>One</p></li><li><p>Two</p></li></ul>");
      expect(undoDepth(editor.state)).toBe(1);
    } finally {
      editor.destroy();
    }
  });

  it("keeps plain prose paste behavior unchanged", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p><strong>Bold remove</strong> tail</p>"
    });

    try {
      selectText(editor, "remove");
      pastePlainText(editor, "replacement");

      expect(editor.getJSON().content?.[0]?.content).toEqual([
        { type: "text", marks: [{ type: "bold" }], text: "Bold replacement" },
        { type: "text", text: " tail" }
      ]);
    } finally {
      editor.destroy();
    }
  });

  it("keeps plain-text behavior when pasting inside protected blocks", () => {
    const verseEditor = new Editor({
      extensions: editorExtensions,
      content: '<div data-type="verse"><p>Verse target</p></div>'
    });

    try {
      selectText(verseEditor, "target");
      pastePlainText(verseEditor, "# Heading\n> Quote\n---");

      const json = verseEditor.getJSON();
      expect(json.content?.[0]?.type).toBe("verseBlock");
      expect(verseEditor.getText()).toContain("# Heading");
      expect(verseEditor.getText()).toContain("> Quote");
      expect(verseEditor.getHTML()).not.toContain("<h1>");
      expect(verseEditor.getHTML()).not.toContain("<blockquote>");
      expect(verseEditor.getHTML()).not.toContain("<hr>");
    } finally {
      verseEditor.destroy();
    }

    const tableEditor = new Editor({
      extensions: editorExtensions,
      content: "<table><tbody><tr><td><p>Cell target</p></td></tr></tbody></table>"
    });

    try {
      selectText(tableEditor, "target");
      pastePlainText(tableEditor, "# Heading in cell");

      expect(tableEditor.getHTML()).not.toContain("<h1>");
      expect(tableEditor.getText()).toContain("# Heading in cell");
    } finally {
      tableEditor.destroy();
    }
  });

  it("detects and converts GFM pipe tables on paste", () => {
    const gfmTable = "| Name | Role |\n| --- | --- |\n| Ada | Author |";
    expect(looksLikeMarkdown(gfmTable)).toBe(true);

    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Replace me</p>"
    });

    try {
      editor.commands.selectAll();
      pastePlainText(editor, gfmTable);

      const html = withoutBlockIds(editor.getHTML());
      expect(html).toContain("<table");
      expect(html).toContain("<th");
      expect(html).toContain("Name");
      expect(html).toContain("Ada");
    } finally {
      editor.destroy();
    }
  });

  it("treats clipboard HTML with code, pre, or styled spans as non-trivial so rich styling is preserved", () => {
    const editor = new Editor({
      extensions: editorExtensions,
      content: "<p>Replace me</p>"
    });

    try {
      editor.commands.selectAll();
      const plainText = "A `styled` word";
      const styledHtml = '<p>A <span style="color: #ff0000; font-size: 16pt">`styled`</span> word</p>';
      pasteClipboard(editor, plainText, styledHtml);

      const html = withoutBlockIds(editor.getHTML());
      expect(html).toContain("color: rgb(255, 0, 0)");
      expect(html).toContain("font-size: 16pt");
      expect(html).not.toContain("<code>styled</code>");
    } finally {
      editor.destroy();
    }
  });
});
