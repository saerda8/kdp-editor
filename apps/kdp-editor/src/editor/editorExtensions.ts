import { Extension, isMacOS, Mark, mergeAttributes, Node, type CommandProps } from "@tiptap/core";
import {
  DOMParser as ProseMirrorDOMParser,
  Fragment,
  Slice,
  type Node as ProseMirrorNode,
  type Schema
} from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Transaction } from "@tiptap/pm/state";
import { canSplit, dropPoint } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { ReactNodeViewRenderer } from "@tiptap/react";
import Code from "@tiptap/extension-code";
import Image from "@tiptap/extension-image";
import { Table } from "@tiptap/extension-table";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import TableRow from "@tiptap/extension-table-row";
import StarterKit from "@tiptap/starter-kit";
import type { ManuscriptNote, TextMessageEntry } from "../domain/types";
import { FootnoteReferenceNodeView } from "./FootnoteReferenceNodeView";
import { TextMessageNodeView } from "./TextMessageNodeView";
import { sanitizePastedEditorHtml } from "./htmlSanitizer";
import { looksLikeMarkdown, markdownToEditorHtml } from "./markdownPaste";
import { isSafeEditorUrl } from "./urlSafety";

const BLOCK_NODE_TYPES = new Set([
  "paragraph",
  "heading",
  "blockquote",
  "orderedList",
  "bulletList",
  "image",
  "table",
  "pageBreak",
  "horizontalRule",
  "sceneBreak",
  "ornamentalBreak",
  "verseBlock",
  "writtenNote",
  "textMessage"
]);

const blockIdPluginKey = new PluginKey("blockIdDom");
export const activeBookmarkPluginKey = new PluginKey<string | null>("activeBookmark");
export const activeProofPluginKey = new PluginKey<string | null>("activeProof");

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function defaultTextMessageEntries(): TextMessageEntry[] {
  return [
    { id: id("msg"), sender: "A", direction: "incoming", text: "" },
    { id: id("msg"), sender: "B", direction: "outgoing", text: "" }
  ];
}

function normalizeTextMessageEntries(value: unknown): TextMessageEntry[] {
  if (!Array.isArray(value)) return defaultTextMessageEntries();
  const seenIds = new Set<string>();
  const entries = value
    .filter((entry): entry is Partial<TextMessageEntry> => Boolean(entry && typeof entry === "object"))
    .map<TextMessageEntry>((record, index) => {
      let entryId = typeof record.id === "string" && record.id ? record.id : id("msg");
      while (seenIds.has(entryId)) entryId = id("msg");
      seenIds.add(entryId);
      return {
        id: entryId,
        sender: typeof record.sender === "string" ? record.sender : index === 0 ? "A" : "B",
        direction: record.direction === "outgoing" ? "outgoing" : "incoming",
        text: typeof record.text === "string" ? record.text : ""
      };
    });
  return entries.length ? entries : defaultTextMessageEntries();
}

function parseTextMessageEntries(value: string | null): TextMessageEntry[] {
  if (!value) return defaultTextMessageEntries();
  try {
    return normalizeTextMessageEntries(JSON.parse(value));
  } catch {
    return defaultTextMessageEntries();
  }
}

function renderPlainTextParagraph(lines: string[]): string {
  return lines.length ? `<p>${lines.map(escapeHtml).join("<br />")}</p>` : "";
}

function plainTextToEditorHtml(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const html: string[] = [];
  let paragraphLines: string[] = [];
  let listType: "ol" | "ul" | null = null;
  let listItems: string[] = [];
  let orderedListStart: number | null = null;

  const flushParagraph = () => {
    const paragraph = renderPlainTextParagraph(paragraphLines);
    if (paragraph) html.push(paragraph);
    paragraphLines = [];
  };

  const flushList = () => {
    if (listType && listItems.length) {
      const startAttribute = listType === "ol" && orderedListStart !== null && orderedListStart > 1 ? ` start="${orderedListStart}"` : "";
      html.push(`<${listType}${startAttribute}>${listItems.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</${listType}>`);
    }
    listType = null;
    listItems = [];
    orderedListStart = null;
  };

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      return;
    }

    const unordered = trimmed.match(/^[-*]\s+(.+)$/);
    if (unordered) {
      flushParagraph();
      if (listType !== "ul") flushList();
      listType = "ul";
      listItems.push(unordered[1]);
      return;
    }

    const ordered = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
    if (ordered) {
      flushParagraph();
      const startsOrderedList = listType !== "ol";
      if (startsOrderedList) flushList();
      if (startsOrderedList) orderedListStart = Number(ordered[1]);
      listType = "ol";
      listItems.push(ordered[2]);
      return;
    }

    flushList();
    paragraphLines.push(line);
  });

  flushParagraph();
  flushList();

  return html.join("");
}

function inheritPlainTextMarks(fragment: Fragment, marks: ProseMirrorNode["marks"]): Fragment {
  if (!marks.length) return fragment;

  const nodes: ProseMirrorNode[] = [];
  fragment.forEach((node) => {
    if (node.isText) {
      nodes.push(node.mark(marks));
      return;
    }
    nodes.push(node.content.size ? node.copy(inheritPlainTextMarks(node.content, marks)) : node);
  });
  return Fragment.fromArray(nodes);
}

const BlockId = Extension.create({
  name: "blockId",

  addGlobalAttributes() {
    return [
      {
        types: [...BLOCK_NODE_TYPES],
        attributes: {
          blockId: {
            default: null,
            parseHTML: (element) => element.getAttribute("data-block-id"),
            renderHTML: (attributes) =>
              attributes.blockId ? { "data-block-id": String(attributes.blockId) } : {},
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: blockIdPluginKey,
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((transaction) => transaction.docChanged)) return null;

          const seen = new Set<string>();
          let transaction = newState.tr;
          let changed = false;
          newState.doc.descendants((node, pos, parent) => {
            if (!BLOCK_NODE_TYPES.has(node.type.name)) return true;
            const blockId = typeof node.attrs.blockId === "string" ? node.attrs.blockId : "";
            if (blockId && !seen.has(blockId)) {
              seen.add(blockId);
              return true;
            }
            if (!blockId && parent !== newState.doc) return true;
            if (!blockId && node.type.name === "paragraph" && node.content.size === 0) return true;

            let nextId = id("block");
            while (seen.has(nextId)) nextId = id("block");
            seen.add(nextId);
            transaction = transaction.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: nextId });
            changed = true;
            return true;
          });

          return changed
            ? transaction.setStoredMarks(newState.storedMarks).setMeta("addToHistory", false)
            : null;
        },
        view: (editorView) => {
          const syncDomBlockIds = () => {
            editorView.state.doc.descendants((node, pos) => {
              if (!BLOCK_NODE_TYPES.has(node.type.name)) return;
              const id = node.attrs.blockId as string | null;
              const dom = editorView.nodeDOM(pos);
              if (!(dom instanceof HTMLElement)) return;
              if (id) {
                if (dom.getAttribute("data-block-id") !== id) {
                  dom.setAttribute("data-block-id", id);
                }
              } else {
                dom.removeAttribute("data-block-id");
              }
            });
          };

          // Initial sync after editor mounts
          syncDomBlockIds();

          return {
            update: syncDomBlockIds,
          };
        },
      }),
      activeBlockPlugin(activeBookmarkPluginKey, "data-active-bookmark"),
      activeBlockPlugin(activeProofPluginKey, "data-active-proof"),
    ];
  },
});

function activeBlockPlugin(pluginKey: PluginKey<string | null>, attributeName: string) {
  return new Plugin<string | null>({
    key: pluginKey,
    state: {
      init: () => null,
      apply: (transaction, value) => {
        const nextValue = transaction.getMeta(pluginKey);
        return nextValue === undefined ? value : nextValue;
      },
    },
    props: {
      decorations: (state) => {
        const activeBlockId = pluginKey.getState(state);
        if (!activeBlockId) return null;

        const decorations: Decoration[] = [];
        state.doc.descendants((node, pos) => {
          if (!BLOCK_NODE_TYPES.has(node.type.name)) return;
          if (node.attrs.blockId !== activeBlockId) return;
          decorations.push(Decoration.node(pos, pos + node.nodeSize, { [attributeName]: "true" }));
        });

        return DecorationSet.create(state.doc, decorations);
      },
    },
  });
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    pageBreak: {
      setPageBreak: () => ReturnType;
    };
    sceneBreak: {
      setSceneBreak: (marker?: string) => ReturnType;
    };
    ornamentalBreak: {
      setOrnamentalBreak: (ornament?: string) => ReturnType;
    };
    verseBlock: {
      setVerseBlock: (text?: string) => ReturnType;
    };
    writtenNote: {
      setWrittenNote: (note?: { title?: string; text?: string }) => ReturnType;
    };
    textMessage: {
      setTextMessage: (entries?: TextMessageEntry[]) => ReturnType;
    };
    footnoteReference: {
      setFootnote: (note?: { id?: string; kind?: ManuscriptNote["kind"]; text?: string }) => ReturnType;
    };
    firstLineIndent: {
      increaseFirstLineIndent: () => ReturnType;
      decreaseFirstLineIndent: () => ReturnType;
    };
    richTextStyle: {
      setTextColor: (color: string) => ReturnType;
      setHighlightColor: (color: string) => ReturnType;
      setFontSize: (fontSize: string) => ReturnType;
      setTextAlign: (align: "left" | "center" | "right") => ReturnType;
      setLineHeight: (lineHeight: string) => ReturnType;
      clearTextStyle: () => ReturnType;
    };
  }
}

const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'div[data-type="page-break"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "page-break", class: "page-break-node" }),
      ["span", "Page break"]
    ];
  },

  addCommands() {
    return {
      setPageBreak:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name })
    };
  }
});

const SceneBreak = Node.create({
  name: "sceneBreak",
  group: "block",
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      marker: {
        default: "* * *",
        parseHTML: (element) => element.getAttribute("data-marker"),
        renderHTML: (attributes) => ({ "data-marker": attributes.marker })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="scene-break"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "scene-break", class: "scene-break-node" }),
      ["span", HTMLAttributes["data-marker"] || HTMLAttributes.marker || "* * *"]
    ];
  },

  addCommands() {
    return {
      setSceneBreak:
        (marker?: string) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { marker: marker || "* * *" } })
    };
  }
});

const OrnamentalBreak = Node.create({
  name: "ornamentalBreak",
  group: "block",
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      ornament: {
        default: "❦",
        parseHTML: (element) => element.getAttribute("data-ornament"),
        renderHTML: (attributes) => ({ "data-ornament": attributes.ornament })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="ornamental-break"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "ornamental-break", class: "ornamental-break-node" }),
      ["span", HTMLAttributes["data-ornament"] || HTMLAttributes.ornament || "❦"]
    ];
  },

  addCommands() {
    return {
      setOrnamentalBreak:
        (ornament?: string) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { ornament: ornament || "❦" } })
    };
  }
});

const VerseBlock = Node.create({
  name: "verseBlock",
  group: "block",
  content: "block+",

  parseHTML() {
    return [{ tag: 'div[data-type="verse"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "verse", class: "verse-node" }),
      0
    ];
  },

  addCommands() {
    return {
      setVerseBlock:
        (text?: string) =>
        ({ commands }) => {
          if (text) {
            return commands.insertContent({
              type: this.name,
              content: [{ type: "paragraph", content: [{ type: "text", text }] }]
            });
          }
          return commands.insertContent({
            type: this.name,
            content: [{ type: "paragraph" }]
          });
        }
    };
  }
});

const WrittenNote = Node.create({
  name: "writtenNote",
  group: "block",
  content: "block+",

  parseHTML() {
    return [{ tag: 'div[data-type="written-note"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "written-note", class: "written-note-node" }),
      0
    ];
  },

  addCommands() {
    return {
      setWrittenNote:
        (note?: { title?: string; text?: string }) =>
        ({ commands }) => {
          const content: any[] = [];
          if (note?.title) {
            content.push({
              type: "heading",
              attrs: { level: 3 },
              content: [{ type: "text", text: note.title }]
            });
          }
          if (note?.text) {
            content.push({
              type: "paragraph",
              content: [{ type: "text", text: note.text }]
            });
          }
          if (content.length === 0) {
            content.push({ type: "paragraph" });
          }
          return commands.insertContent({ type: this.name, content });
        }
    };
  }
});

const TextMessage = Node.create({
  name: "textMessage",
  group: "block",
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      entries: {
        default: null,
        parseHTML: (element) => parseTextMessageEntries(element.getAttribute("data-entries")),
        renderHTML: (attributes) => ({ "data-entries": JSON.stringify(normalizeTextMessageEntries(attributes.entries)) })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="text-message"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    const entries = normalizeTextMessageEntries(HTMLAttributes.entries);
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-type": "text-message",
        "data-entries": JSON.stringify(entries),
        class: "text-message-node"
      }),
      [
        "div",
        { class: "text-message-node-body" },
        ...entries.map((entry) => [
          "p",
          {
            "data-entry-id": entry.id,
            "data-direction": entry.direction,
            class: `text-message-node-row ${entry.direction}`
          },
          `${entry.sender || "?"}: ${entry.text || ""}`
        ])
      ]
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(TextMessageNodeView);
  },

  addCommands() {
    return {
      setTextMessage:
        (entries?: TextMessageEntry[]) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { entries: normalizeTextMessageEntries(entries) } })
    };
  }
});

const FootnoteReference = Node.create({
  name: "footnoteReference",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      noteId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-note-id"),
        renderHTML: (attributes) =>
          attributes.noteId ? { "data-note-id": String(attributes.noteId) } : {}
      },
      noteText: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-note-text") ?? "",
        renderHTML: (attributes) =>
          attributes.noteText ? { "data-note-text": String(attributes.noteText) } : {}
      },
      noteKind: {
        default: "footnote",
        parseHTML: (element) => (element.getAttribute("data-note-kind") === "endnote" ? "endnote" : "footnote"),
        renderHTML: (attributes) =>
          attributes.noteKind === "endnote" ? { "data-note-kind": "endnote" } : {}
      }
    };
  },

  parseHTML() {
    return [{ tag: 'sup[data-type="footnote-ref"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "sup",
      mergeAttributes(HTMLAttributes, {
        "data-type": "footnote-ref",
        class: "footnote-reference"
      }),
      "*"
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FootnoteReferenceNodeView);
  },

  addCommands() {
    return {
      setFootnote:
        (note) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: {
              noteId: note?.id ?? id("note"),
              noteKind: note?.kind === "endnote" ? "endnote" : "footnote",
              noteText: note?.text ?? ""
            }
          })
    };
  }
});

const TextStyle = Mark.create({
  name: "textStyle",

  addAttributes() {
    return {
      fontFamily: {
        default: null,
        parseHTML: (element) => element.style.fontFamily?.replaceAll('"', "") || null,
        renderHTML: (attributes) =>
          attributes.fontFamily ? { style: `font-family: ${String(attributes.fontFamily)}` } : {}
      },
      fontSize: {
        default: null,
        parseHTML: (element) => element.style.fontSize || null,
        renderHTML: (attributes) => (attributes.fontSize ? { style: `font-size: ${String(attributes.fontSize)}` } : {})
      },
      color: {
        default: null,
        parseHTML: (element) => element.style.color || null,
        renderHTML: (attributes) => (attributes.color ? { style: `color: ${String(attributes.color)}` } : {})
      },
      backgroundColor: {
        default: null,
        parseHTML: (element) => element.style.backgroundColor || (element.tagName === "MARK" ? "#fff2a8" : null),
        renderHTML: (attributes) =>
          attributes.backgroundColor ? { style: `background-color: ${String(attributes.backgroundColor)}` } : {}
      }
    };
  },

  parseHTML() {
    return [{ tag: "span[style]" }, { tag: "mark" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes), 0];
  }
});

const InlineCode = Code.extend({
  excludes: ""
});

function blockTextAlign(element: HTMLElement): "left" | "center" | "right" | null {
  const align = element.style.textAlign;
  return align === "left" || align === "center" || align === "right" ? align : null;
}

function blockLineHeight(element: HTMLElement): string | null {
  return element.style.lineHeight || null;
}

const BlockFormat = Extension.create({
  name: "blockFormat",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: blockTextAlign,
            renderHTML: (attributes) =>
              attributes.textAlign === "left" || attributes.textAlign === "center" || attributes.textAlign === "right"
                ? { style: `text-align: ${attributes.textAlign}` }
                : {}
          },
          lineHeight: {
            default: null,
            parseHTML: blockLineHeight,
            renderHTML: (attributes) => (attributes.lineHeight ? { style: `line-height: ${String(attributes.lineHeight)}` } : {})
          }
        }
      }
    ];
  }
});

const RichTextStyleCommands = Extension.create({
  name: "richTextStyle",

  addCommands() {
    const updateSelectedBlocks =
      (attrs: Record<string, string | null>) =>
      ({ state, dispatch }: CommandProps) => {
        const { selection } = state;
        const positions = new Set<number>();

        if (selection.empty) {
          const node = selection.$from.parent;
          if (node.type.name === "paragraph" || node.type.name === "heading") {
            positions.add(selection.$from.before(selection.$from.depth));
          }
        } else {
          state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
            if (node.type.name === "paragraph" || node.type.name === "heading") positions.add(pos);
          });
        }

        if (!positions.size) return false;

        let tr = state.tr;
        let changed = false;
        positions.forEach((pos) => {
          const node = tr.doc.nodeAt(pos);
          if (!node || (node.type.name !== "paragraph" && node.type.name !== "heading")) return;
          if (Object.entries(attrs).every(([name, value]) => node.attrs[name] === value)) return;
          changed = true;
          tr = tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
        });

        if (!changed) return false;
        if (dispatch) dispatch(tr.scrollIntoView());
        return true;
      };
    const cleanedTextStyleAttrs = (attrs: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(attrs).filter(([, value]) => value !== null && value !== undefined && value !== ""));
    const updateTextStyleAttr =
      (attrName: "color" | "backgroundColor" | "fontSize", value: string, isDefault: boolean) =>
      ({ state, dispatch, editor }: CommandProps) => {
        const markType = state.schema.marks.textStyle;
        if (!markType) return false;

        if (!state.selection.empty) {
          const { from, to } = state.selection;
          let transaction = state.tr;
          let changed = false;

          state.doc.nodesBetween(from, to, (node, pos) => {
            if (!node.isText) return true;
            const segmentFrom = Math.max(from, pos);
            const segmentTo = Math.min(to, pos + node.nodeSize);
            if (segmentFrom >= segmentTo) return false;

            const currentMark = node.marks.find((mark) => mark.type === markType);
            const nextAttrs = { ...(currentMark?.attrs ?? {}), [attrName]: value };
            if (isDefault) delete nextAttrs[attrName];
            const cleanedAttrs = cleanedTextStyleAttrs(nextAttrs);
            const nextMark = Object.keys(cleanedAttrs).length > 0 ? markType.create(cleanedAttrs) : null;
            if ((!currentMark && !nextMark) || (currentMark && nextMark && currentMark.eq(nextMark))) return false;

            if (currentMark) transaction = transaction.removeMark(segmentFrom, segmentTo, markType);
            if (nextMark) transaction = transaction.addMark(segmentFrom, segmentTo, nextMark);
            changed = true;
            return false;
          });

          if (!changed) return false;
          if (dispatch) dispatch(transaction);
          return true;
        }

        let currentAttrs: Record<string, unknown> = {};
        if (state.storedMarks !== null && state.storedMarks !== undefined) {
          const textStyleMark = state.storedMarks.find((m) => m.type.name === "textStyle");
          currentAttrs = textStyleMark ? textStyleMark.attrs : {};
        } else {
          currentAttrs = editor.getAttributes("textStyle");
        }
        const nextAttrs = { ...currentAttrs, [attrName]: value };
        if (isDefault) delete nextAttrs[attrName];
        const cleanedAttrs = cleanedTextStyleAttrs(nextAttrs);

        const activeMarks = state.storedMarks ?? state.selection.$from.marks();
        const currentMark = activeMarks.find((mark) => mark.type === markType);
        const nextMark = Object.keys(cleanedAttrs).length > 0 ? markType.create(cleanedAttrs) : null;
        if ((!currentMark && !nextMark) || (currentMark && nextMark && currentMark.eq(nextMark))) return false;
        const nextMarks = activeMarks.filter((mark) => mark.type !== markType);
        if (nextMark) nextMarks.push(nextMark);
        if (dispatch) dispatch(state.tr.setStoredMarks(nextMarks));
        return true;
      };

    return {
      setTextColor:
        (color) =>
        (props) =>
          updateTextStyleAttr("color", color, !color || color === "#111111" || color === "default" || color === "var(--color-text)")(props),
      setHighlightColor:
        (backgroundColor) =>
        (props) =>
          updateTextStyleAttr(
            "backgroundColor",
            backgroundColor,
            !backgroundColor || backgroundColor === "default" || backgroundColor === "transparent"
          )(props),
      setFontSize:
        (fontSize) =>
        (props) => updateTextStyleAttr("fontSize", fontSize, !fontSize || fontSize === "11pt" || fontSize === "default" || fontSize === "11")(props),
      setTextAlign: (textAlign) => updateSelectedBlocks({ textAlign }),
      setLineHeight: (lineHeight) => updateSelectedBlocks({ lineHeight }),
      clearTextStyle:
        () =>
        ({ commands }) =>
          commands.unsetMark("textStyle")
    };
  }
});

const FirstLineIndent = Extension.create({
  name: "firstLineIndent",

  addGlobalAttributes() {
    return [
      {
        types: ["paragraph"],
        attributes: {
          firstLineIndent: {
            default: null,
            parseHTML: (element) => {
              const raw = element.style.textIndent;
              const match = raw.match(/^(\d+(?:\.\d+)?)em$/);
              return match ? Number(match[1]) : null;
            },
            renderHTML: (attributes) =>
              typeof attributes.firstLineIndent === "number" && attributes.firstLineIndent > 0
                ? { style: `text-indent: ${attributes.firstLineIndent}em` }
                : {}
          }
        }
      }
    ];
  },

  addCommands() {
    const updateSelectedParagraphs =
      (delta: number) =>
      ({ state, dispatch }: CommandProps) => {
        const { selection } = state;
        const positions = new Set<number>();

        if (selection.empty) {
          const node = selection.$from.parent;
          const insideListItem = Array.from({ length: selection.$from.depth + 1 }, (_, depth) => selection.$from.node(depth)).some(
            (ancestor) => ancestor.type.name === "listItem"
          );
          if (node.type.name === "paragraph" && !insideListItem) {
            positions.add(selection.$from.before(selection.$from.depth));
          }
        } else {
          state.doc.nodesBetween(selection.from, selection.to, (node, pos, parent) => {
            if (node.type.name === "paragraph" && parent?.type.name !== "listItem") positions.add(pos);
          });
        }

        if (!positions.size) return false;

        let tr = state.tr;
        let changed = false;
        positions.forEach((pos) => {
          const node = tr.doc.nodeAt(pos);
          if (!node || node.type.name !== "paragraph") return;
          const current = typeof node.attrs.firstLineIndent === "number" ? node.attrs.firstLineIndent : 0;
          const next = Math.max(0, Math.min(8, current + delta));
          if (next === current) return;
          changed = true;
          tr = tr.setNodeMarkup(pos, undefined, {
            ...node.attrs,
            firstLineIndent: next > 0 ? next : null
          });
        });

        if (!changed) return false;
        if (dispatch) dispatch(tr.scrollIntoView());
        return true;
      };

    return {
      increaseFirstLineIndent: () => updateSelectedParagraphs(2),
      decreaseFirstLineIndent: () => updateSelectedParagraphs(-2)
    };
  }
});

const HorizontalRuleSelection = Extension.create({
  name: "horizontalRuleSelection",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mousedown: (view, event) => {
              const target = event.target;
              if (!(target instanceof HTMLElement)) return false;
              if (target.closest("button, input, textarea, select")) return false;
              const selectableObject = target.closest(
                'img, hr, div[data-type="page-break"], div[data-type="scene-break"], div[data-type="ornamental-break"], div[data-type="text-message"]'
              );
              if (!selectableObject) return false;

              let objectPos: number | null = null;
              view.state.doc.descendants((node, pos) => {
                if (
                  node.type.name !== "image" &&
                  node.type.name !== "horizontalRule" &&
                  node.type.name !== "pageBreak" &&
                  node.type.name !== "sceneBreak" &&
                  node.type.name !== "ornamentalBreak" &&
                  node.type.name !== "textMessage"
                ) {
                  return true;
                }
                const nodeDom = view.nodeDOM(pos);
                if (
                  nodeDom === selectableObject ||
                  (nodeDom instanceof HTMLElement && nodeDom.contains(selectableObject)) ||
                  (selectableObject instanceof HTMLElement && nodeDom instanceof Node && selectableObject.contains(nodeDom))
                ) {
                  objectPos = pos;
                  return false;
                }
                return true;
              });

              if (objectPos === null) return false;

              event.preventDefault();
              view.focus();
              view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, objectPos)).scrollIntoView());
              return true;
            }
          }
        }
      })
    ];
  }
});

const adjacentDeletableBlockTypes = new Set(["horizontalRule", "pageBreak", "sceneBreak", "ornamentalBreak", "image"]);
const editableSmartBlockTypes = new Set(["verseBlock", "writtenNote"]);
const protectedEditableContainerTypes = new Set([
  ...editableSmartBlockTypes,
  "orderedList",
  "bulletList",
  "blockquote",
  "table"
]);

function getSelectedImageNode(selection: Selection): ProseMirrorNode | null {
  if ("node" in selection) {
    const node = (selection as { node: ProseMirrorNode }).node;
    return node.type.name === "image" ? node : null;
  }
  return null;
}

function protectedContainerDeletionTransaction(view: EditorView) {
  const { selection, doc } = view.state;
  if (selection.empty || selection instanceof NodeSelection) return null;

  let deletionRanges = [{ from: selection.from, to: selection.to }];
  let protectsContainerBoundary = false;
  doc.descendants((node, pos) => {
    if (!protectedEditableContainerTypes.has(node.type.name)) return true;
    const nodeFrom = pos;
    const nodeTo = pos + node.nodeSize;
    if (selection.to <= nodeFrom || selection.from >= nodeTo) return false;

    const contentFrom = pos + 1;
    const contentTo = pos + node.nodeSize - 1;
    const editableFrom = Selection.near(doc.resolve(contentFrom), 1).from;
    const editableTo = Selection.near(doc.resolve(contentTo), -1).from;
    const fullySelected =
      (selection.from <= contentFrom && selection.to >= contentTo) ||
      (selection.from <= editableFrom && selection.to >= editableTo);
    const crossesBoundary = selection.from < contentFrom || selection.to > contentTo;
    if (!fullySelected && !crossesBoundary) return true;

    protectsContainerBoundary = true;
    deletionRanges = deletionRanges.flatMap((range) => {
      if (range.to <= nodeFrom || range.from >= nodeTo) return [range];

      const splitRanges: Array<{ from: number; to: number }> = [];
      if (range.from < nodeFrom) splitRanges.push({ from: range.from, to: Math.min(range.to, nodeFrom) });
      if (fullySelected) {
        splitRanges.push({ from: nodeFrom, to: nodeTo });
      } else {
        splitRanges.push({
          from: Math.max(range.from, editableFrom),
          to: Math.min(range.to, editableTo)
        });
      }
      if (range.to > nodeTo) splitRanges.push({ from: Math.max(range.from, nodeTo), to: range.to });
      return splitRanges.filter((splitRange) => splitRange.from < splitRange.to);
    });
    return !fullySelected;
  });

  if (!protectsContainerBoundary || !deletionRanges.length) return null;
  deletionRanges.sort((a, b) => b.from - a.from);
  let transaction = view.state.tr;
  deletionRanges.forEach((range) => {
    transaction = transaction.delete(range.from, range.to);
  });
  return transaction.scrollIntoView();
}

function selectInsertedSlice(
  transaction: Transaction,
  originalInsertionAt: number,
  insertionAt: number,
  slice: Slice
) {
  const $insertedFrom = transaction.doc.resolve(insertionAt);
  const singleNode = slice.openStart === 0 && slice.openEnd === 0 && slice.content.childCount === 1;
  if (
    singleNode &&
    NodeSelection.isSelectable(slice.content.firstChild!) &&
    $insertedFrom.nodeAfter?.sameMarkup(slice.content.firstChild!)
  ) {
    transaction.setSelection(new NodeSelection($insertedFrom));
    return;
  }

  let insertedTo = transaction.mapping.map(originalInsertionAt);
  transaction.mapping.maps.at(-1)?.forEach((_from, _to, _newFrom, newTo) => {
    insertedTo = newTo;
  });
  transaction.setSelection(TextSelection.between($insertedFrom, transaction.doc.resolve(insertedTo)));
}

type DeletionKey = "Backspace" | "Delete";

function normalizedDeletionKey(event: KeyboardEvent): DeletionKey | null {
  if (
    event.key === "Backspace" &&
    isMacOS() &&
    event.ctrlKey &&
    event.altKey &&
    !event.metaKey &&
    !event.shiftKey
  ) {
    return "Delete";
  }
  if (event.key === "Backspace" || event.key === "Delete") return event.key;
  if (!isMacOS() || event.metaKey || event.shiftKey) return null;

  const key = event.key.toLowerCase();
  if (key === "h" && event.ctrlKey && !event.altKey) return "Backspace";
  if (key === "d" && event.ctrlKey !== event.altKey) return "Delete";
  return null;
}

const AdjacentObjectDeletion = Extension.create({
  name: "adjacentObjectDeletion",
  priority: 1000,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleKeyDown: (view, event) => {
            const deletionKey = normalizedDeletionKey(event);
            if (!deletionKey) return false;
            const { selection, doc } = view.state;
            if (!selection.empty || selection instanceof NodeSelection) return false;

            const { $from } = selection;
            if ($from.depth === 0) return false;

            if (deletionKey === "Backspace" && $from.parentOffset === 0) {
              const blockStart = $from.before($from.depth);
              const before = doc.resolve(blockStart).nodeBefore;
              if (before && editableSmartBlockTypes.has(before.type.name) && before.textContent.trim()) {
                event.preventDefault();
                return true;
              }
              if (!before || !adjacentDeletableBlockTypes.has(before.type.name)) return false;
              event.preventDefault();
              view.dispatch(view.state.tr.delete(blockStart - before.nodeSize, blockStart).scrollIntoView());
              return true;
            }

            if (deletionKey === "Delete" && $from.parentOffset === $from.parent.content.size) {
              const blockEnd = $from.after($from.depth);
              const after = doc.resolve(blockEnd).nodeAfter;
              if (after && editableSmartBlockTypes.has(after.type.name) && after.textContent.trim()) {
                event.preventDefault();
                return true;
              }
              if (!after || !adjacentDeletableBlockTypes.has(after.type.name)) return false;
              event.preventDefault();
              view.dispatch(view.state.tr.delete(blockEnd, blockEnd + after.nodeSize).scrollIntoView());
              return true;
            }

            return false;
          }
        }
      })
    ];
  }
});

const UnsupportedNestedStructureInput = Extension.create({
  name: "unsupportedNestedStructureInput",
  priority: 1100,

  addProseMirrorPlugins() {
    const { splittableMarks } = this.editor.extensionManager;
    const selectionContext = (view: EditorView) => {
      const names = new Set<string>();
      const { selection } = view.state;
      const { $from } = selection;
      for (let depth = 0; depth <= $from.depth; depth += 1) names.add($from.node(depth).type.name);
      if (!selection.empty) {
        view.state.doc.nodesBetween(selection.from, selection.to, (node) => {
          names.add(node.type.name);
        });
      }
      return names;
    };
    const selectionContainedByOne = (view: EditorView, nodeNames: string[]) => {
      const names = new Set(nodeNames);
      const { $from, $to } = view.state.selection;
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        const node = $from.node(depth);
        if (!names.has(node.type.name)) continue;
        for (let toDepth = $to.depth; toDepth > 0; toDepth -= 1) {
          if ($to.node(toDepth) === node) return true;
        }
      }
      return false;
    };

    const headingBlocked = (context: Set<string>) =>
      ["orderedList", "bulletList", "verseBlock", "writtenNote"].some((name) => context.has(name));
    const listBlocked = (context: Set<string>) =>
      ["table", "blockquote", "verseBlock", "writtenNote"].some((name) => context.has(name));
    const blockquoteBlocked = (context: Set<string>) =>
      ["table", "orderedList", "bulletList", "verseBlock", "writtenNote", "blockquote"].some((name) => context.has(name));
    const horizontalRuleBlocked = (context: Set<string>) =>
      ["table", "orderedList", "bulletList", "blockquote", "verseBlock", "writtenNote"].some((name) => context.has(name));

    return [
      new Plugin({
        props: {
          handleKeyDown: (view, event) => {
            const { selection } = view.state;
            const { $from, $to } = selection;
            const directWrittenNoteHeading =
              $from.parent === $to.parent &&
              $from.parent.type.name === "heading" &&
              $from.depth > 0 &&
              $from.node($from.depth - 1).type.name === "writtenNote";
            const startsInWrittenNoteTitle =
              $from.parent.type.name === "heading" &&
              $from.depth > 0 &&
              $from.node($from.depth - 1).type.name === "writtenNote" &&
              $from.index($from.depth - 1) === 0;
            let selectionTouchesWrittenNoteTitle = startsInWrittenNoteTitle;
            if (!selectionTouchesWrittenNoteTitle && !$from.sameParent($to)) {
              view.state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
                if (node.type.name !== "writtenNote") return true;
                const title = node.firstChild;
                if (title?.type.name !== "heading") return false;

                const titleFrom = pos + 1;
                const titleTo = titleFrom + title.nodeSize;
                if (selection.from < titleTo && selection.to > titleFrom) {
                  selectionTouchesWrittenNoteTitle = true;
                }
                return false;
              });
            }
            if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && directWrittenNoteHeading) {
              const paragraph = view.state.schema.nodes.paragraph;
              if (!paragraph) return false;

              const insertionMarks =
                view.state.storedMarks ?? (selection.$to.parentOffset ? selection.$from.marks() : []);
              const tr = view.state.tr.deleteSelection();
              const splitPosition = tr.selection.from;
              if (!canSplit(tr.doc, splitPosition, 1, [{ type: paragraph }])) return false;

              event.preventDefault();
              view.dispatch(
                tr
                  .split(splitPosition, 1, [{ type: paragraph }])
                  .setStoredMarks(insertionMarks.filter((mark) => splittableMarks.includes(mark.type.name)))
                  .scrollIntoView()
              );
              return true;
            }

            const modifier = isMacOS()
              ? event.metaKey && !event.ctrlKey
              : event.ctrlKey && !event.metaKey;
            if (!modifier) return false;

            const key = event.key.toLowerCase();
            const context = selectionContext(view);
            const headingShortcut = event.altKey && !event.shiftKey && /^[1-4]$/.test(key);
            const paragraphShortcut = event.altKey && !event.shiftKey && key === "0";
            const listShortcut = event.shiftKey && !event.altKey && (key === "7" || key === "8");
            const blockquoteShortcut = event.shiftKey && !event.altKey && key === "b";
            const activeList = context.has("orderedList") || context.has("bulletList");
            const activeBlockquote = context.has("blockquote");
            const removesContainedList = activeList && selectionContainedByOne(view, ["orderedList", "bulletList"]);
            const removesContainedBlockquote = activeBlockquote && selectionContainedByOne(view, ["blockquote"]);

            const blocked =
              (paragraphShortcut && selectionTouchesWrittenNoteTitle) ||
              (headingShortcut && headingBlocked(context)) ||
              (listShortcut && listBlocked(context) && !removesContainedList) ||
              (blockquoteShortcut && blockquoteBlocked(context) && !removesContainedBlockquote);
            if (!blocked) return false;

            event.preventDefault();
            return true;
          },
          handleTextInput: (view, from, to, text) => {
            if (text !== " " && text !== "-") return false;

            const context = selectionContext(view);
            const $from = view.state.doc.resolve(from);
            const textBefore = `${$from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc")}${text}`;
            const headingInput = /^#{1,4}\s$/.test(textBefore);
            const orderedListInput = textBefore.match(/^(\d+)\.\s$/);
            const listInput = /^\s*([-+*])\s$/.test(textBefore) || Boolean(orderedListInput);
            const invalidOrderedListInput = orderedListInput ? Number(orderedListInput[1]) <= 0 : false;
            const blockquoteInput = /^\s*>\s$/.test(textBefore);
            const horizontalRuleInput = /^(?:---|—-|___\s|\*\*\*\s)$/.test(textBefore);
            const blocked =
              invalidOrderedListInput ||
              (headingInput && headingBlocked(context)) ||
              (listInput && listBlocked(context)) ||
              (blockquoteInput && blockquoteBlocked(context)) ||
              (horizontalRuleInput && horizontalRuleBlocked(context));
            if (!blocked) return false;

            view.dispatch(view.state.tr.insertText(text, from, to));
            return true;
          }
        }
      })
    ];
  }
});

const ProtectedContainerDeletion = Extension.create({
  name: "protectedContainerDeletion",

  addProseMirrorPlugins() {
    const { splittableMarks } = this.editor.extensionManager;

    return [
      new Plugin({
        props: {
          handleKeyDown: (view, event) => {
            const { selection, doc } = view.state;
            const platformModEnter = isMacOS()
              ? event.metaKey && !event.ctrlKey
              : event.ctrlKey && !event.metaKey;
            const plainEnter =
              event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
            const hardBreakEnter =
              event.key === "Enter" && !event.altKey &&
              ((!event.ctrlKey && !event.metaKey && event.shiftKey) || (!event.shiftKey && platformModEnter));
            if ((plainEnter || hardBreakEnter) && !selection.empty) {
              const transaction = protectedContainerDeletionTransaction(view);
              if (!transaction) return false;

              const insertionMarks =
                view.state.storedMarks ?? selection.$from.marksAcross(selection.$to) ?? selection.$from.marks();
              const splittableInsertionMarks = insertionMarks.filter((mark) => splittableMarks.includes(mark.type.name));
              const insertionAt = transaction.mapping.map(selection.from, -1);
              transaction.setSelection(Selection.near(transaction.doc.resolve(insertionAt)));

              if (hardBreakEnter) {
                const hardBreak = view.state.schema.nodes.hardBreak;
                if (!hardBreak) return false;

                event.preventDefault();
                view.dispatch(
                  transaction
                    .replaceSelectionWith(hardBreak.create())
                    .setStoredMarks(splittableInsertionMarks)
                    .scrollIntoView()
                );
                return true;
              }

              const { $from } = transaction.selection;
              let splitDepth = 1;
              for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
                if ($from.node(depth).type.name !== "listItem") continue;
                splitDepth = 2;
                break;
              }

              const directWrittenNoteHeading =
                $from.parent.type.name === "heading" && $from.depth > 1 && $from.node($from.depth - 1).type.name === "writtenNote";
              const headingEndsAtInsertion =
                $from.parent.type.name === "heading" && $from.parentOffset === $from.parent.content.size;
              const paragraph =
                directWrittenNoteHeading || headingEndsAtInsertion ? view.state.schema.nodes.paragraph : null;
              const typesAfter = paragraph ? [{ type: paragraph }] : undefined;
              if (!canSplit(transaction.doc, $from.pos, splitDepth, typesAfter)) return false;

              event.preventDefault();
              view.dispatch(
                transaction
                  .split($from.pos, splitDepth, typesAfter)
                  .setStoredMarks(splittableInsertionMarks)
                  .scrollIntoView()
              );
              return true;
            }

            const nativeCutShortcut =
              !isMacOS() &&
              !selection.empty &&
              event.key === "Delete" &&
              event.shiftKey &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey;
            if (nativeCutShortcut) return false;

            const deletionKey = normalizedDeletionKey(event);
            if (!deletionKey) return false;

            const selectedImage = getSelectedImageNode(selection);
            if (selectedImage) {
              event.preventDefault();
              const transaction =
                selection instanceof NodeSelection
                  ? view.state.tr.deleteSelection().scrollIntoView()
                  : view.state.tr.deleteRange(selection.from, selection.to).scrollIntoView();
              if (!transaction.docChanged) return false;
              view.dispatch(transaction);
              return true;
            }

            if (selection.empty) {
              const { $from } = selection;
              for (let depth = $from.depth; depth > 0; depth -= 1) {
                const node = $from.node(depth);
                if (!editableSmartBlockTypes.has(node.type.name)) continue;
                if (node.textContent.trim()) {
                  break;
                }

                const from = $from.before(depth);
                event.preventDefault();
                view.dispatch(view.state.tr.delete(from, from + node.nodeSize).scrollIntoView());
                return true;
              }

              for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
                const node = $from.node(depth);
                if (node.type.name === "verseBlock") {
                  const childIndex = $from.index(depth);
                  const currentChild = childIndex < node.childCount ? node.child(childIndex) : null;

                  if (deletionKey === "Backspace" && $from.parentOffset === 0 && childIndex > 0) {
                    const previousChild = node.child(childIndex - 1);
                    if (previousChild.textContent.trim() && currentChild?.textContent.trim()) {
                      event.preventDefault();
                      return true;
                    }
                  }

                  if (deletionKey === "Delete" && $from.parentOffset === $from.parent.content.size && childIndex + 1 < node.childCount) {
                    const nextChild = node.child(childIndex + 1);
                    if (currentChild?.textContent.trim() && nextChild.textContent.trim()) {
                      event.preventDefault();
                      return true;
                    }
                  }
                }

                if (node.type.name !== "writtenNote") continue;
                const childIndex = $from.index(depth);
                const currentChild = childIndex < node.childCount ? node.child(childIndex) : null;

                if (deletionKey === "Backspace" && $from.parentOffset === 0 && childIndex > 0) {
                  const previousChild = node.child(childIndex - 1);
                  if (previousChild.type.name === "heading" && currentChild?.type.name === "paragraph") {
                    event.preventDefault();
                    return true;
                  }
                }

                if (deletionKey === "Delete" && $from.parentOffset === $from.parent.content.size && childIndex + 1 < node.childCount) {
                  const nextChild = node.child(childIndex + 1);
                  if (currentChild?.type.name === "heading" && nextChild.type.name === "paragraph") {
                    event.preventDefault();
                    return true;
                  }
                }
              }

              const atTextblockBoundary =
                (deletionKey === "Backspace" && $from.parentOffset === 0) ||
                (deletionKey === "Delete" && $from.parentOffset === $from.parent.content.size);
              if (atTextblockBoundary) {
                for (let depth = $from.depth - 1; depth > 0; depth -= 1) {
                  const node = $from.node(depth);
                  if (!editableSmartBlockTypes.has(node.type.name)) continue;
                  if (!node.textContent.trim()) return false;

                  const boundaryPosition =
                    deletionKey === "Backspace"
                      ? Selection.near(doc.resolve($from.start(depth)), 1).from
                      : Selection.near(doc.resolve($from.end(depth)), -1).from;
                  if ($from.pos !== boundaryPosition) return false;

                  event.preventDefault();
                  return true;
                }
              }

              return false;
            }

            const transaction = protectedContainerDeletionTransaction(view);
            if (!transaction) return false;
            event.preventDefault();
            view.dispatch(transaction);
            return true;
          },
          handleTextInput: (view, _from, _to, text) => {
            const transaction = protectedContainerDeletionTransaction(view);
            if (!transaction) return false;

            const { selection, storedMarks } = view.state;
            const insertionMarks = storedMarks ?? selection.$from.marksAcross(selection.$to) ?? selection.$from.marks();
            const insertionAt = transaction.mapping.map(view.state.selection.from, -1);
            view.dispatch(transaction.setStoredMarks(insertionMarks).insertText(text, insertionAt).scrollIntoView());
            return true;
          },
          handlePaste: (view, event, slice) => {
            if (!slice.size) return false;
            if (selectionPasteStructureBoundary(view)) return false;

            const transaction = protectedContainerDeletionTransaction(view);
            if (!transaction) return false;

            const insertionAt = transaction.mapping.map(view.state.selection.from, -1);
            event.preventDefault();
            closeContentTransferHistory(view, event);
            view.dispatch(
              transaction
                .setSelection(Selection.near(transaction.doc.resolve(insertionAt)))
                .replaceSelection(slice)
                .setMeta("paste", true)
                .setMeta("uiEvent", "paste")
                .scrollIntoView()
            );
            return true;
          },
          handleDrop: (view, event, slice, moved) => {
            if (!moved) return false;

            const transaction = protectedContainerDeletionTransaction(view);
            const eventPosition = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (!transaction || !eventPosition) return false;

            const originalInsertionAt = dropPoint(view.state.doc, eventPosition.pos, slice) ?? eventPosition.pos;
            const insertionAt = transaction.mapping.map(originalInsertionAt);
            const beforeInsert = transaction.doc;
            const singleNode = slice.openStart === 0 && slice.openEnd === 0 && slice.content.childCount === 1;
            if (singleNode) {
              transaction.replaceRangeWith(insertionAt, insertionAt, slice.content.firstChild!);
            } else {
              transaction.replaceRange(insertionAt, insertionAt, slice);
            }

            event.preventDefault();
            if (transaction.doc.eq(beforeInsert)) return true;

            closeContentTransferHistory(view, event);
            selectInsertedSlice(transaction, originalInsertionAt, insertionAt, slice);
            view.focus();
            view.dispatch(transaction.setMeta("uiEvent", "drop").scrollIntoView());
            return true;
          },
          handleDOMEvents: {
            cut: (view, event) => {
              if (view.state.selection.empty) return false;
              closeContentTransferHistory(view, event);
              const transaction = protectedContainerDeletionTransaction(view);
              const clipboardData = (event as ClipboardEvent).clipboardData;
              if (!transaction || !clipboardData) return false;

              const { dom, text } = view.serializeForClipboard(view.state.selection.content());
              event.preventDefault();
              clipboardData.clearData();
              clipboardData.setData("text/html", dom.innerHTML);
              clipboardData.setData("text/plain", text);
              view.dispatch(transaction.setMeta("uiEvent", "cut"));
              return true;
            }
          }
        }
      })
    ];
  }
});

const LinkBoundaryTyping = Extension.create({
  name: "linkBoundaryTyping",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleTextInput: (view) => {
            const { selection, storedMarks, schema } = view.state;
            const linkType = schema.marks.link;
            if (!selection.empty || !linkType) return false;

            const activeLink = storedMarks?.find((mark) => mark.type === linkType) ?? selection.$from.marks().find((mark) => mark.type === linkType);
            if (!activeLink) return false;

            const beforeLink = selection.$from.nodeBefore?.marks.find((mark) => mark.type === linkType);
            if (!beforeLink?.eq(activeLink)) return false;

            const afterLink = selection.$from.nodeAfter?.marks.find((mark) => mark.type === linkType);
            if (afterLink?.eq(activeLink)) return false;

            view.dispatch(view.state.tr.removeStoredMark(linkType));
            return false;
          }
        }
      })
    ];
  }
});

type PasteStructureBoundary = "smart" | "rich-container" | "list-item";

const richPasteContainerTypes = new Set(["tableCell", "tableHeader", "blockquote"]);
const closedContentTransferHistoryEvents = new WeakSet<Event>();

function closeContentTransferHistory(view: EditorView, event: Event) {
  if (closedContentTransferHistoryEvents.has(event)) return;
  closedContentTransferHistoryEvents.add(event);
  view.dispatch(closeHistory(view.state.tr));
}

function pasteStructureBoundaryBetween(view: EditorView, from: number, to: number): PasteStructureBoundary | null {
  const $from = view.state.doc.resolve(from);
  const $to = view.state.doc.resolve(to);
  let richContainer = false;
  let listItem = false;

  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (
      !editableSmartBlockTypes.has(node.type.name) &&
      !richPasteContainerTypes.has(node.type.name) &&
      node.type.name !== "listItem"
    ) {
      continue;
    }

    for (let toDepth = $to.depth; toDepth > 0; toDepth -= 1) {
      if ($to.node(toDepth) !== node) continue;
      if (editableSmartBlockTypes.has(node.type.name)) return "smart";
      if (node.type.name === "listItem") listItem = true;
      else richContainer = true;
      break;
    }
  }

  if (listItem) return "list-item";
  return richContainer ? "rich-container" : null;
}

function selectionPasteStructureBoundary(view: EditorView): PasteStructureBoundary | null {
  const { from, to } = view.state.selection;
  return pasteStructureBoundaryBetween(view, from, to);
}

function containsUnsupportedPasteContent(slice: Slice, boundary: PasteStructureBoundary): boolean {
  let unsupported = false;
  slice.content.descendants((node) => {
    const supportedBlock =
      node.type.name === "paragraph" ||
      (boundary === "rich-container" && node.type.name === "heading") ||
      (boundary === "list-item" && ["orderedList", "bulletList", "listItem"].includes(node.type.name));
    const unsupportedFootnote = boundary !== "rich-container" && node.type.name === "footnoteReference";
    if ((node.isBlock && !supportedBlock) || unsupportedFootnote) {
      unsupported = true;
      return false;
    }
    return !unsupported;
  });
  return unsupported;
}

function flattenedProtectedPasteSlice(slice: Slice, schema: Schema, fallbackText: string): Slice | null {
  const paragraphType = schema.nodes.paragraph;
  if (!paragraphType) return null;

  const paragraphs: ProseMirrorNode[] = [];
  const collectParagraphs = (node: ProseMirrorNode) => {
    if (node.isTextblock) {
      const inlineNodes: ProseMirrorNode[] = [];
      node.content.forEach((child) => {
        if (child.isText || child.type.name === "hardBreak") inlineNodes.push(child);
      });
      paragraphs.push(
        paragraphType.create(node.type.name === "paragraph" ? node.attrs : undefined, Fragment.fromArray(inlineNodes))
      );
      return;
    }
    node.content.forEach(collectParagraphs);
  };
  slice.content.forEach(collectParagraphs);

  if (paragraphs.length) return new Slice(Fragment.fromArray(paragraphs), 1, 1);

  const normalizedText = fallbackText.replace(/\r\n?/g, "\n");
  if (!normalizedText) return null;
  return new Slice(
    Fragment.fromArray(
      normalizedText.split("\n").map((line) => paragraphType.create(null, line ? schema.text(line) : undefined))
    ),
    1,
    1
  );
}

function isTrivialHtmlTextWrapper(html: string, plainText: string): boolean {
  if (!html || !plainText) return false;
  const template = document.createElement("template");
  template.innerHTML = html;

  if (
    template.content.querySelector(
      "h1, h2, h3, h4, h5, h6, strong, b, em, i, u, a, ul, ol, li, blockquote, table, img, hr, sup, mark, code, pre, [data-type], [data-pm-slice]"
    )
  ) {
    return false;
  }

  const styledElements = Array.from(template.content.querySelectorAll<HTMLElement>("[style]"));
  const topElements = Array.from(template.content.children);
  const isSinglePlainRootContainer =
    topElements.length === 1 &&
    topElements[0].tagName === "DIV" &&
    topElements[0].children.length > 0;
  for (const el of styledElements) {
    if (isSinglePlainRootContainer && el === topElements[0]) {
      const s = el.style;
      if (!s.color && !s.backgroundColor && !s.fontSize && !s.fontWeight && !s.fontStyle && !s.textDecoration && !s.textAlign && !s.lineHeight && !s.textIndent) {
        continue;
      }
    }
    return false;
  }

  const normalizeText = (value: string) =>
    value
      .replace(/\r\n?/g, "\n")
      .replaceAll("\u00a0", " ")
      .replace(/[ \t]+\n/g, "\n")
      .trim();

  const extractHtmlLines = (root: ParentNode): string => {
    const children = Array.from(root.children);
    if (children.length === 1 && ["DIV", "PRE"].includes(children[0].tagName) && children[0].children.length > 1) {
      return extractHtmlLines(children[0]);
    }
    if (children.length > 1 && children.every((el) => ["DIV", "P", "PRE"].includes(el.tagName))) {
      return children
        .map((el) => {
          const clone = el.cloneNode(true) as Element;
          clone.querySelectorAll("br").forEach((br) => br.replaceWith(""));
          return clone.textContent ?? "";
        })
        .join("\n");
    }
    const clone = root.cloneNode(true) as DocumentFragment;
    clone.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    return clone.textContent ?? "";
  };

  return normalizeText(extractHtmlLines(template.content)) === normalizeText(plainText);
}

function parseMarkdownPasteSlice(text: string, schema: Schema): Slice | null {
  const html = markdownToEditorHtml(text);
  if (!html) return null;
  const container = document.createElement("div");
  container.innerHTML = html;
  return ProseMirrorDOMParser.fromSchema(schema).parseSlice(container);
}

const PasteCleanup = Extension.create({
  name: "pasteCleanup",
  priority: 1000,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handlePaste: (view, event, slice) => {
            const boundary = selectionPasteStructureBoundary(view);
            const plainText = event.clipboardData?.getData("text/plain") ?? "";
            const htmlText = event.clipboardData?.getData("text/html") ?? "";

            if (!boundary && plainText && looksLikeMarkdown(plainText)) {
              const shouldConvertMarkdown = !htmlText || isTrivialHtmlTextWrapper(htmlText, plainText);
              if (shouldConvertMarkdown) {
                const markdownSlice = parseMarkdownPasteSlice(plainText, view.state.schema);
                if (markdownSlice && markdownSlice.size) {
                  event.preventDefault();
                  closeContentTransferHistory(view, event);
                  const protectedTr = protectedContainerDeletionTransaction(view);
                  if (protectedTr) {
                    const insertionAt = protectedTr.mapping.map(view.state.selection.from, -1);
                    view.dispatch(
                      protectedTr
                        .setSelection(Selection.near(protectedTr.doc.resolve(insertionAt)))
                        .replaceSelection(markdownSlice)
                        .setMeta("paste", true)
                        .setMeta("uiEvent", "paste")
                        .scrollIntoView()
                    );
                    return true;
                  }
                  const tr = view.state.tr.replaceSelection(markdownSlice);
                  view.dispatch(tr.setMeta("paste", true).setMeta("uiEvent", "paste").scrollIntoView());
                  return true;
                }
              }
            }

            if (!slice.size) return false;
            if (!boundary || !containsUnsupportedPasteContent(slice, boundary)) {
              closeContentTransferHistory(view, event);
              return false;
            }

            const flattened = flattenedProtectedPasteSlice(
              slice,
              view.state.schema,
              plainText
            );
            event.preventDefault();
            if (!flattened) return true;

            closeContentTransferHistory(view, event);
            const { selection } = view.state;
            const replacesWholeParagraph =
              selection.$from.parent === selection.$to.parent &&
              selection.$from.parent.type.name === "paragraph" &&
              selection.$from.parentOffset === 0 &&
              selection.$to.parentOffset === selection.$to.parent.content.size;
            const paragraphPos = replacesWholeParagraph ? selection.$from.before(selection.$from.depth) : null;
            const sourceParagraph = flattened.content.firstChild;
            const tr = view.state.tr.replaceSelection(flattened);

            if (paragraphPos !== null && sourceParagraph?.type.name === "paragraph") {
              const mappedParagraphPos = tr.mapping.map(paragraphPos, -1);
              const targetParagraph = tr.doc.nodeAt(mappedParagraphPos);
              if (targetParagraph?.type.name === "paragraph") {
                tr.setNodeMarkup(mappedParagraphPos, undefined, {
                  ...targetParagraph.attrs,
                  textAlign: sourceParagraph.attrs.textAlign,
                  lineHeight: sourceParagraph.attrs.lineHeight,
                  firstLineIndent: sourceParagraph.attrs.firstLineIndent
                });
              }
            }

            view.dispatch(tr.setMeta("paste", true).setMeta("uiEvent", "paste").scrollIntoView());
            return true;
          },
          handleDrop: (view, event, slice, moved) => {
            const eventPosition = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (!eventPosition || !slice.size) return false;

            const boundary = pasteStructureBoundaryBetween(view, eventPosition.pos, eventPosition.pos);
            if (!boundary || !containsUnsupportedPasteContent(slice, boundary)) {
              if (!moved) closeContentTransferHistory(view, event);
              return false;
            }
            if (moved) return true;

            const flattened = flattenedProtectedPasteSlice(
              slice,
              view.state.schema,
              event.dataTransfer?.getData("text/plain") ?? ""
            );
            if (!flattened) return true;

            const tr = view.state.tr.replaceRange(eventPosition.pos, eventPosition.pos, flattened);
            if (!tr.docChanged) return true;
            closeContentTransferHistory(view, event);
            selectInsertedSlice(tr, eventPosition.pos, eventPosition.pos, flattened);
            view.focus();
            view.dispatch(tr.setMeta("uiEvent", "drop").scrollIntoView());
            return true;
          },
          transformPastedHTML: (html) => sanitizePastedEditorHtml(html),
          clipboardTextParser: (text, context, plain, view) => {
            const boundary = selectionPasteStructureBoundary(view);
            if (!plain && !boundary && looksLikeMarkdown(text)) {
              const markdownSlice = parseMarkdownPasteSlice(text, view.state.schema);
              if (markdownSlice) return markdownSlice;
            }

            const container = document.createElement("div");
            container.innerHTML = plainTextToEditorHtml(text);
            const slice = ProseMirrorDOMParser.fromSchema(view.state.schema).parseSlice(container, { preserveWhitespace: true });
            const { selection } = view.state;
            const marks = selection.empty
              ? view.state.storedMarks ?? context.marks()
              : selection.$from.marksAcross(selection.$to) ?? context.marks();
            return new Slice(inheritPlainTextMarks(slice.content, marks), slice.openStart, slice.openEnd);
          }
        }
      })
    ];
  }
});

const ContentTransferHistoryBoundary = Extension.create({
  name: "contentTransferHistoryBoundary",
  priority: 10,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        filterTransaction: (transaction, state) => {
          if (transaction.getMeta("uiEvent") === "drop" && transaction.doc.eq(state.doc)) return false;
          return true;
        },
        appendTransaction: (transactions, oldState, newState) => {
          if (!transactions.some((transaction) => ["cut", "drop", "paste"].includes(transaction.getMeta("uiEvent")))) return null;
          if (oldState.doc.eq(newState.doc)) return null;
          return closeHistory(newState.tr).setMeta("addToHistory", false);
        }
      })
    ];
  }
});

const AssetImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      assetId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-asset-id"),
        renderHTML: (attributes) =>
          attributes.assetId ? { "data-asset-id": String(attributes.assetId) } : {}
      },
      assetName: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-asset-name"),
        renderHTML: (attributes) =>
          attributes.assetName ? { "data-asset-name": String(attributes.assetName) } : {}
      },
      assetMime: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-asset-mime"),
        renderHTML: (attributes) =>
          attributes.assetMime ? { "data-asset-mime": String(attributes.assetMime) } : {}
      },
      assetWidth: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-asset-width"),
        renderHTML: (attributes) =>
          attributes.assetWidth ? { "data-asset-width": String(attributes.assetWidth) } : {}
      },
      assetHeight: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-asset-height"),
        renderHTML: (attributes) =>
          attributes.assetHeight ? { "data-asset-height": String(attributes.assetHeight) } : {}
      },
      caption: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-caption"),
        renderHTML: (attributes) =>
          attributes.caption ? { "data-caption": String(attributes.caption) } : {}
      },
      displayWidth: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-display-width"),
        renderHTML: (attributes) =>
          attributes.displayWidth ? { "data-display-width": String(attributes.displayWidth) } : {}
      }
    };
  }
});

export const editorExtensions = [
  StarterKit.configure({
    code: false,
    codeBlock: false,
    strike: false,
    heading: { levels: [1, 2, 3, 4] },
    link: {
      openOnClick: false,
      autolink: true,
      defaultProtocol: "https",
      isAllowedUri: (url) => (typeof url === "string" ? isSafeEditorUrl(url) : false),
      shouldAutoLink: (url) => isSafeEditorUrl(url)
    }
  }),
  InlineCode,
  AssetImage.configure({
    allowBase64: true,
    HTMLAttributes: { class: "editor-image" }
  }),
  Table.configure({
    resizable: true
  }),
  TableRow,
  TableHeader,
  TableCell,
  TextStyle,
  BlockFormat,
  RichTextStyleCommands,
  FirstLineIndent,
  PageBreak,
  SceneBreak,
  OrnamentalBreak,
  VerseBlock,
  WrittenNote,
  FootnoteReference,
  TextMessage,
  HorizontalRuleSelection,
  UnsupportedNestedStructureInput,
  AdjacentObjectDeletion,
  ProtectedContainerDeletion,
  LinkBoundaryTyping,
  PasteCleanup,
  BlockId,
  ContentTransferHistoryBoundary
];
