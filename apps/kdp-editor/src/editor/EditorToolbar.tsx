import { useEffect, useRef, useState } from "react";
import { isMacOS } from "@tiptap/core";
import { useEditorState, type Editor } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import type { Mark, Node as ProseMirrorNode } from "@tiptap/pm/model";
import { liftListItem as liftListItemCommand, sinkListItem as sinkListItemCommand } from "@tiptap/pm/schema-list";
import { AllSelection, NodeSelection, TextSelection, type Selection, type Transaction } from "@tiptap/pm/state";
import { selectedRect } from "@tiptap/pm/tables";
import { canJoin, liftTarget } from "@tiptap/pm/transform";
import type { ImageAsset, ImageDisplayWidth } from "../domain/types";
import { useBook } from "../state/BookProvider";
import { useEditorBridge } from "./EditorBridge";
import { findNextInEditor, findPreviousInEditor, replaceAllInEditor } from "./findReplace";
import { isSafeImageSrc } from "./htmlSanitizer";
import { isSafeEditorUrl, normalizeUrlForSafety } from "./urlSafety";
import { ornamentPresets } from "./ornamentPresets";

type ToolbarIcon =
  | "undo"
  | "redo"
  | "search"
  | "findNext"
  | "findPrevious"
  | "replaceAll"
  | "formatPainter"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "orderedList"
  | "bulletList"
  | "quote"
  | "outdent"
  | "indent"
  | "image"
  | "table"
  | "pageBreak"
  | "footnote"
  | "link"
  | "rule"
  | "clear"
  | "sceneBreak"
  | "ornamentalBreak"
  | "poem"
  | "note"
  | "textMessage";

function Icon({ name }: { name: ToolbarIcon }) {
  const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, strokeWidth: 1.8 };

  switch (name) {
    case "undo":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M9 7H5v4" />
          <path {...common} d="M5 11c2.4-3.1 5.3-4.4 8.4-3.7 3.2.7 5.3 3.2 5.6 6.7" />
        </svg>
      );
    case "redo":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M15 7h4v4" />
          <path {...common} d="M19 11c-2.4-3.1-5.3-4.4-8.4-3.7C7.4 8 5.3 10.5 5 14" />
        </svg>
      );
    case "search":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle {...common} cx="11" cy="11" r="8" />
          <line {...common} x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      );
    case "findNext":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle {...common} cx="10.5" cy="10.5" r="5.5" />
          <path {...common} d="m15 15 4 4M19 9v6m0 0 2-2m-2 2-2-2" />
        </svg>
      );
    case "findPrevious":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle {...common} cx="10.5" cy="10.5" r="5.5" />
          <path {...common} d="m15 15 4 4M19 15V9m0 0 2 2m-2-2-2 2" />
        </svg>
      );
    case "replaceAll":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M7 7h10l-2-2m2 2-2 2M17 17H7l2 2m-2-2 2-2" />
          <path {...common} d="M8 11h8M8 13.8h5" />
        </svg>
      );
    case "formatPainter":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M5 4h9a3 3 0 0 1 0 6H5zM7 10v4M11 10v4M7 20h4v-6H7zM16 7h3v9" />
        </svg>
      );
    case "alignLeft":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M5 7h14M5 12h10M5 17h14" />
        </svg>
      );
    case "alignCenter":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M5 7h14M8 12h8M5 17h14" />
        </svg>
      );
    case "alignRight":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M5 7h14M9 12h10M5 17h14" />
        </svg>
      );
    case "orderedList":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M10 7h9M10 12h9M10 17h9" />
          <path {...common} d="M4.5 6.2h1.4v3M4.5 14.8h2.2c0-1.7-2.1-1.3-2.1-2.9 0-.9.7-1.4 1.5-1.4" />
        </svg>
      );
    case "bulletList":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M9 7h10M9 12h10M9 17h10" />
          <path {...common} d="M5 7h.1M5 12h.1M5 17h.1" />
        </svg>
      );
    case "quote":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M8 8h4v4c0 2.8-1.3 4.6-4 5M16 8h4v4c0 2.8-1.3 4.6-4 5" />
        </svg>
      );
    case "outdent":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M12 7h7M12 12h7M12 17h7M5 12h5M5 12l3-3M5 12l3 3" />
        </svg>
      );
    case "indent":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M12 7h7M12 12h7M12 17h7M5 12h5M10 12l-3-3M10 12l-3 3" />
        </svg>
      );
    case "image":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect {...common} x="4" y="5" width="16" height="14" rx="2" />
          <path {...common} d="m7 16 3.2-3.2 2.4 2.4 2.2-2.2L18 16M8.5 9.5h.1" />
        </svg>
      );
    case "table":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect {...common} x="4" y="5" width="16" height="14" rx="2" />
          <path {...common} d="M4 10h16M4 15h16M10 5v14M15 5v14" />
        </svg>
      );
    case "pageBreak":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M7 4h10v5M7 20h10v-5M5 12h3M11 12h2M16 12h3" />
        </svg>
      );
    case "footnote":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M6 18h8M10 18V7l-3 2M15 7h4M17 5v4" />
        </svg>
      );
    case "link":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M9.5 14.5 14.5 9.5M10.5 7.5l1-1a4 4 0 0 1 5.7 5.7l-1 1M13.5 16.5l-1 1a4 4 0 0 1-5.7-5.7l1-1" />
        </svg>
      );
    case "rule":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M3 12h7M14 12h7" />
          <path {...common} d="m12 9.5 2.5 2.5-2.5 2.5-2.5-2.5z" />
        </svg>
      );
    case "clear":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M6 5h11M11.5 5 8 19" />
          <path {...common} d="m15 14 5 5M20 14l-5 5" />
        </svg>
      );
    case "sceneBreak":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M4 12h16" strokeDasharray="4 4" />
        </svg>
      );
    case "ornamentalBreak":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M12 8c-2-2-4-2-4 0 0 2 4 4 4 4s4-2 4-4c0-2-2-2-4 0zM12 16c-2 2-4 2-4 0 0-2 4-4 4-4s4 2 4 4c0 2-2 2-4 0z" />
        </svg>
      );
    case "poem":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M6 6h12M6 10h8M6 14h10M6 18h6" />
          <path {...common} d="M3 6v12" />
        </svg>
      );
    case "note":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M4 4h16v16H4zM4 8h16M8 4v16" />
        </svg>
      );
    case "textMessage":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M5 6h14v9H9l-4 4z" />
          <path {...common} d="M8 9h8M8 12h5" />
        </svg>
      );
  }
}

const fontFamilyOptions = [
  "Noto Serif",
  "Noto Sans",
  "Times New Roman",
  "Arial",
  "Georgia",
  "Courier New",
  "Verdana",
  "Source Han Serif",
  "Yu Mincho"
];
const fontSizeOptions = ["8pt", "9pt", "10pt", "11pt", "12pt", "14pt", "16pt", "18pt", "20pt", "24pt", "30pt", "36pt", "48pt", "60pt", "72pt"];
const fontSizeNumber = (fontSize: string) => {
  const match = fontSize.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)(pt|px|em|rem|%|pc|in|cm|mm)?$/);
  if (!match) return Number.NaN;
  const value = Number(match[1]);
  switch (match[2] ?? "pt") {
    case "px":
      return value * 0.75;
    case "em":
      return value * 11;
    case "rem":
      return value * 12;
    case "%":
      return value * 0.11;
    case "pc":
      return value * 12;
    case "in":
      return value * 72;
    case "cm":
      return (value * 72) / 2.54;
    case "mm":
      return (value * 72) / 25.4;
    default:
      return value;
  }
};
const nextFontSizeOption = (fontSize: string, direction: "increase" | "decrease") => {
  const current = fontSizeNumber(fontSize);
  if (!Number.isFinite(current)) return null;
  const options = fontSizeOptions.map((option) => ({ option, value: fontSizeNumber(option) }));
  if (direction === "increase") return options.find(({ value }) => value > current)?.option ?? null;
  return options
    .slice()
    .reverse()
    .find(({ value }) => value < current)?.option ?? null;
};
const lineSpacingOptions = [
  { label: "1.0", value: "1" },
  { label: "1.15", value: "1.15" },
  { label: "1.5", value: "1.5" },
  { label: "1.75", value: "1.75" },
  { label: "2.0", value: "2" }
];

interface FormatSnapshot {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  headingLevel: 1 | 2 | 3 | 4 | null;
  textStyle: Record<string, unknown>;
  blockAttrs: Record<string, unknown>;
}

interface SelectionRange {
  from: number;
  to: number;
  anchor?: number;
  head?: number;
}

interface SavedSelectionRange extends SelectionRange {
  selection: Selection;
  doc: Editor["state"]["doc"];
  contextKey: string | null;
}

interface ImageSelectionContext {
  from: number;
  to: number;
  doc: Editor["state"]["doc"];
  contextKey: string | null;
}

function copyableBlockAttrs(attrs: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(attrs).filter(
      ([key, value]) =>
        (key === "textAlign" || key === "lineHeight" || key === "firstLineIndent") &&
        value !== null &&
        value !== undefined &&
        value !== ""
    )
  );
}

interface ToolbarEditorState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  link: boolean;
  orderedList: boolean;
  bulletList: boolean;
  blockquote: boolean;
  image: boolean;
  table: boolean;
  pageBreak: boolean;
  horizontalRule: boolean;
  canAddRowBefore: boolean;
  canAddRowAfter: boolean;
  canDeleteRow: boolean;
  canAddColumnBefore: boolean;
  canAddColumnAfter: boolean;
  canDeleteColumn: boolean;
  canToggleHeaderRow: boolean;
  canDeleteTable: boolean;
  canIndent: boolean;
  canOutdent: boolean;
  sceneBreak: boolean;
  ornamentalBreak: boolean;
  verse: boolean;
  writtenNote: boolean;
  textMessage: boolean;
  footnoteReference: boolean;
  paragraphStyleBlocked: boolean;
  listToggleBlocked: boolean;
  blockquoteToggleBlocked: boolean;
  footnoteInsertBlocked: boolean;
  smartBoundaryCrossed: boolean;
  listHeadingFormatBlocked: boolean;
  blockInsertBlocked: boolean;
  canUndoEditor: boolean;
  canRedoEditor: boolean;
  canClearFormatting: boolean;
  headingLevel: 1 | 2 | 3 | 4 | null;
  textAlign: string | null;
  fontFamily: string | null;
  fontSize: string | null;
  lineHeight: string | null;
  textColor: string | null;
  highlightColor: string | null;
  imageAlt: string | null;
  imageCaption: string | null;
  imageDisplayWidth: ImageDisplayWidth | null;
}

const emptyToolbarState: ToolbarEditorState = {
  bold: false,
  italic: false,
  underline: false,
  link: false,
  orderedList: false,
  bulletList: false,
  blockquote: false,
  image: false,
  table: false,
  pageBreak: false,
  horizontalRule: false,
  canAddRowBefore: false,
  canAddRowAfter: false,
  canDeleteRow: false,
  canAddColumnBefore: false,
  canAddColumnAfter: false,
  canDeleteColumn: false,
  canToggleHeaderRow: false,
  canDeleteTable: false,
  canIndent: false,
  canOutdent: false,
  sceneBreak: false,
  ornamentalBreak: false,
  verse: false,
  writtenNote: false,
  textMessage: false,
  footnoteReference: false,
  paragraphStyleBlocked: false,
  listToggleBlocked: false,
  blockquoteToggleBlocked: false,
  footnoteInsertBlocked: false,
  smartBoundaryCrossed: false,
  listHeadingFormatBlocked: false,
  blockInsertBlocked: false,
  canUndoEditor: false,
  canRedoEditor: false,
  canClearFormatting: false,
  headingLevel: null,
  textAlign: null,
  fontFamily: null,
  fontSize: null,
  lineHeight: null,
  textColor: null,
  highlightColor: null,
  imageAlt: null,
  imageCaption: null,
  imageDisplayWidth: null
};

function normalizeColorInputValue(value: string | null, fallback: string) {
  if (!value) return fallback;
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) return `#${hex[1].toLowerCase()}`;

  const normalized =
    typeof document === "undefined"
      ? value
      : (() => {
          const probe = document.createElement("span");
          probe.style.color = "";
          probe.style.color = value;
          if (!probe.style.color) return value;
          document.body?.appendChild(probe);
          const computed = window.getComputedStyle?.(probe).color || probe.style.color;
          probe.remove();
          return computed;
        })();

  const rgb = normalized.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
  if (!rgb) return fallback;
  const channels = rgb.slice(1).map((channel) => Number(channel));
  if (channels.some((channel) => Number.isNaN(channel) || channel < 0 || channel > 255)) return fallback;
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

function firstTextMarks(node: ProseMirrorNode | null): readonly Mark[] | null {
  if (!node) return null;
  if (node.isText) return node.marks;
  for (let index = 0; index < node.childCount; index += 1) {
    const marks = firstTextMarks(node.child(index));
    if (marks) return marks;
  }
  return null;
}

function firstTextMarksInRange(doc: ProseMirrorNode, from: number, to: number): readonly Mark[] | null {
  let marks: readonly Mark[] | null = null;
  doc.nodesBetween(from, to, (node) => {
    if (marks) return false;
    if (!node.isText) return true;
    marks = node.marks;
    return false;
  });
  return marks;
}

function markSetsEqual(left: readonly Mark[] | null | undefined, right: readonly Mark[] | null | undefined) {
  const leftMarks = left ?? [];
  const rightMarks = right ?? [];
  return leftMarks.length === rightMarks.length && leftMarks.every((mark, index) => mark.eq(rightMarks[index]));
}

function marksAtSelectionStart(editor: Editor, range?: SelectionRange | null) {
  const { doc, selection, storedMarks } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const rangeStart = Math.min(from, to);
  const rangeEnd = Math.max(from, to);
  const $from = doc.resolve(rangeStart);
  if (from === to) return storedMarks ?? firstTextMarks($from.nodeAfter) ?? $from.marks();

  const marks = firstTextMarks($from.nodeAfter) ?? firstTextMarksInRange(doc, rangeStart, rangeEnd);
  if (marks) return marks;
  return $from.marks();
}

function selectionAnchorRange(range: SelectionRange | null, docSize?: number) {
  if (!range || range.anchor === undefined || range.head === undefined || range.anchor === range.head) return range;
  if (docSize !== undefined && Math.min(range.from, range.to) === 0 && Math.max(range.from, range.to) === docSize) return range;
  return range.anchor < range.head
    ? { from: range.anchor, to: range.anchor + 1 }
    : { from: range.anchor - 1, to: range.anchor };
}

function isMarkActiveAtSelectionStart(editor: Editor, markName: "bold" | "italic" | "underline" | "link", range?: SelectionRange | null) {
  const markType = editor.state.schema.marks[markName];
  if (!markType) return false;
  if (markType.isInSet(marksAtSelectionStart(editor, range))) return true;

  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  if (from !== to) return false;
  if (editor.state.storedMarks !== null) return false;

  return Boolean(markType.isInSet(firstTextMarks(doc.resolve(from).nodeBefore) ?? []));
}

function textStyleAttrsAtSelectionStart(editor: Editor, range?: SelectionRange | null) {
  const textStyleMark = marksAtSelectionStart(editor, range).find((mark) => mark.type.name === "textStyle");
  if (textStyleMark) return textStyleMark.attrs;

  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  if (from !== to) return {};
  if (editor.state.storedMarks !== null) return {};

  return firstTextMarks(doc.resolve(from).nodeBefore)?.find((mark) => mark.type.name === "textStyle")?.attrs ?? {};
}

function linkMarkAtSelectionStart(editor: Editor, range?: SelectionRange | null) {
  const { doc } = editor.state;
  const linkMark = marksAtSelectionStart(editor, range).find((mark) => mark.type.name === "link");
  if (linkMark) return linkMark;

  const from = Math.max(0, Math.min(range?.from ?? editor.state.selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? editor.state.selection.to, doc.content.size));
  if (from !== to) return null;
  if (editor.state.storedMarks !== null) return null;

  return firstTextMarks(doc.resolve(from).nodeBefore)?.find((mark) => mark.type.name === "link") ?? null;
}

function linkAttrsAtSelectionStart(editor: Editor, range?: SelectionRange | null) {
  return linkMarkAtSelectionStart(editor, range)?.attrs ?? {};
}

function linkRangeAtSelectionStart(editor: Editor, range?: SelectionRange | null): SelectionRange | null {
  const { doc } = editor.state;
  const linkMark = linkMarkAtSelectionStart(editor, range);
  if (!linkMark) return null;

  const from = Math.max(0, Math.min(range?.from ?? editor.state.selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? editor.state.selection.to, doc.content.size));
  const $from = doc.resolve(from);
  let scanFrom = Math.min(from, to);
  let scanTo = Math.max(from, to);
  if (from === to) {
    if (firstTextMarks($from.nodeAfter)?.some((mark) => mark.eq(linkMark))) {
      scanTo = from + ($from.nodeAfter?.nodeSize ?? 0);
    } else if (firstTextMarks($from.nodeBefore)?.some((mark) => mark.eq(linkMark))) {
      scanFrom = Math.max(0, from - ($from.nodeBefore?.nodeSize ?? 0));
    }
  }
  let result: SelectionRange | null = null;

  doc.nodesBetween(scanFrom, scanTo, (node, pos) => {
    if (result) return false;
    if (!node.isText || !node.marks.some((mark) => mark.eq(linkMark))) return true;

    const resolved = doc.resolve(pos);
    const parent = resolved.parent;
    let start = resolved.start();
    for (let index = 0; index < resolved.index(); index += 1) start += parent.child(index).nodeSize;

    let linkFrom = start;
    let linkTo = start + node.nodeSize;

    for (let index = resolved.index() - 1, position = start; index >= 0; index -= 1) {
      const sibling = parent.child(index);
      if (!sibling.isText || !sibling.marks.some((mark) => mark.eq(linkMark))) break;
      position -= sibling.nodeSize;
      linkFrom = position;
    }

    for (let index = resolved.index() + 1, position = linkTo; index < parent.childCount; index += 1) {
      const sibling = parent.child(index);
      if (!sibling.isText || !sibling.marks.some((mark) => mark.eq(linkMark))) break;
      position += sibling.nodeSize;
      linkTo = position;
    }

    result = { from: linkFrom, to: linkTo, anchor: linkFrom, head: linkTo };
    return false;
  });

  return result;
}

function textStyleAttrsHaveClearableFormatting(attrs: Record<string, unknown> | null | undefined) {
  return ["fontFamily", "fontSize", "color", "backgroundColor"].some((key) => typeof attrs?.[key] === "string" && attrs[key] !== "");
}

function markHasClearableFormatting(mark: Mark) {
  return mark.type.name === "textStyle" ? textStyleAttrsHaveClearableFormatting(mark.attrs) : ["bold", "italic", "underline", "link"].includes(mark.type.name);
}

function clearableInlineRangeAfterCursor(editor: Editor): { from: number; to: number } | null {
  const { doc, selection } = editor.state;
  if (!selection.empty) return null;

  const $from = doc.resolve(selection.from);
  const nodeAfter = $from.nodeAfter;
  if (!nodeAfter?.isText) return null;

  const clearableMarks = nodeAfter.marks.filter(markHasClearableFormatting);
  if (!clearableMarks.length) return null;

  let to = selection.from + nodeAfter.nodeSize;
  let position = to;
  const parent = $from.parent;
  for (let index = $from.index() + 1; index < parent.childCount; index += 1) {
    const sibling = parent.child(index);
    if (!sibling.isText || !clearableMarks.some((mark) => sibling.marks.some((siblingMark) => siblingMark.eq(mark)))) break;
    position += sibling.nodeSize;
    to = position;
  }

  return { from: selection.from, to };
}

function clearableInlineRangeBeforeCursor(editor: Editor): { from: number; to: number } | null {
  const { doc, selection } = editor.state;
  if (!selection.empty) return null;

  const $from = doc.resolve(selection.from);
  const nodeBefore = $from.nodeBefore;
  if (!nodeBefore?.isText) return null;

  const clearableMarks = nodeBefore.marks.filter(markHasClearableFormatting);
  if (!clearableMarks.length) return null;

  let from = selection.from - nodeBefore.nodeSize;
  let position = from;
  const parent = $from.parent;
  for (let index = $from.index() - 2; index >= 0; index -= 1) {
    const sibling = parent.child(index);
    if (!sibling.isText || !clearableMarks.some((mark) => sibling.marks.some((siblingMark) => siblingMark.eq(mark)))) break;
    position -= sibling.nodeSize;
    from = position;
  }

  return { from, to: selection.from };
}

function nodeHasClearableFormatting(node: ProseMirrorNode, countHeadingType = true) {
  if (countHeadingType && node.type.name === "heading") return true;
  const textAlign = node.attrs.textAlign;
  const lineHeight = node.attrs.lineHeight;
  const firstLineIndent = node.attrs.firstLineIndent;
  return Boolean(
    (typeof textAlign === "string" && textAlign !== "") ||
      (typeof lineHeight === "string" && lineHeight !== "") ||
      (typeof firstLineIndent === "number" && firstLineIndent > 0)
  );
}

function selectionHasClearableFormatting(editor: Editor) {
  const { selection, doc } = editor.state;

  if (selection.empty) {
    const marks = marksAtSelectionStart(editor);
    if (marks.some(markHasClearableFormatting)) return true;
    if (firstTextMarks(selection.$from.nodeBefore)?.some(markHasClearableFormatting)) return true;
    for (let depth = selection.$from.depth; depth > 0; depth -= 1) {
      const node = selection.$from.node(depth);
      const countHeadingType = node.type.name !== "heading" || selection.$from.node(depth - 1).type.name !== "writtenNote";
      if (nodeHasClearableFormatting(node, countHeadingType)) return true;
    }
    return false;
  }

  let hasClearableFormatting = false;
  doc.nodesBetween(selection.from, selection.to, (node, _position, parent) => {
    if (hasClearableFormatting) return false;
    const countHeadingType = node.type.name !== "heading" || parent?.type.name !== "writtenNote";
    if (nodeHasClearableFormatting(node, countHeadingType) || node.marks.some(markHasClearableFormatting)) {
      hasClearableFormatting = true;
      return false;
    }
    return true;
  });
  return hasClearableFormatting;
}

function selectedNodeTypeName(editor: Editor) {
  const selection = editor.state.selection as Editor["state"]["selection"] & { node?: ProseMirrorNode };
  return selection.node?.type.name ?? null;
}

function assetId(prefix = "asset") {
  return `${prefix}-${crypto.randomUUID()}`;
}

function imageDisplayWidth(value: unknown): ImageDisplayWidth | null {
  return value === "small" || value === "medium" || value === "full" ? value : null;
}

const supportedImageMimeTypes = new Set(["image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp"]);
const supportedImageAccept = [...supportedImageMimeTypes].join(",");
const unsupportedImageMessage = "Use a PNG, JPEG, GIF, or WebP image.";

function imageDimensions(src: string): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    const image = new Image();
    let resolved = false;
    const finish = (dimensions: { width?: number; height?: number }) => {
      if (resolved) return;
      resolved = true;
      resolve(dimensions);
    };
    image.onload = () => finish({ width: image.naturalWidth || undefined, height: image.naturalHeight || undefined });
    image.onerror = () => finish({});
    window.setTimeout(() => finish({}), 250);
    image.src = src;
  });
}

function tableDeleteState(editor: Editor) {
  const can = editor.can();
  const canDeleteRow = can.deleteRow();
  const canDeleteColumn = can.deleteColumn();
  if (!editor.isActive("table")) return { canDeleteRow, canDeleteColumn };

  try {
    const rect = selectedRect(editor.state);
    const selectedRowCount = rect.bottom - rect.top;
    const selectedColumnCount = rect.right - rect.left;
    return {
      canDeleteRow: canDeleteRow && selectedRowCount < rect.map.height,
      canDeleteColumn: canDeleteColumn && selectedColumnCount < rect.map.width
    };
  } catch {
    return { canDeleteRow, canDeleteColumn };
  }
}

function selectedParagraphIndents(editor: Editor, range?: SelectionRange | null) {
  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const selectionStart = Math.min(from, to);
  const selectionEnd = Math.max(from, to);
  const selectsWholeDocument = selectionStart === 0 && selectionEnd === doc.content.size;
  if (selectionStart !== selectionEnd) {
    const indents: number[] = [];
    doc.nodesBetween(selectionStart, selectionEnd, (node, _pos, parent) => {
      if (node.type.name === "paragraph") {
        if (parent?.type.name !== "listItem") {
          indents.push(typeof node.attrs.firstLineIndent === "number" ? node.attrs.firstLineIndent : 0);
        }
        return false;
      }
      return true;
    });
    if (indents.length) return indents;
  }
  const position =
    selectionStart === selectionEnd || selectsWholeDocument
      ? selectionStart
      : selectionAnchorPosition(editor, range);
  const resolved = doc.resolve(position);
  const nodeAfter = resolved.nodeAfter;

  if (nodeAfter?.type.name === "paragraph" && resolved.parent.type.name !== "listItem") {
    return [typeof nodeAfter.attrs.firstLineIndent === "number" ? nodeAfter.attrs.firstLineIndent : 0];
  }
  if (nodeAfter && nodeAfter.type.name !== "text") return [];

  for (let depth = resolved.depth; depth > 0; depth -= 1) {
    const node = resolved.node(depth);
    if (node.type.name === "listItem") return [];
    if (node.type.name === "paragraph") {
      return [typeof node.attrs.firstLineIndent === "number" ? node.attrs.firstLineIndent : 0];
    }
    if (node.type.name === "heading") return [];
  }
  return [];
}

function selectionBlocksAllHaveAttribute(
  editor: Editor,
  attribute: "textAlign" | "lineHeight",
  value: string,
  range?: SelectionRange | null
) {
  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const selectionStart = Math.min(from, to);
  const selectionEnd = Math.max(from, to);
  const matches = (currentValue: unknown) =>
    currentValue === value ||
    (attribute === "textAlign" && value === "left" && (currentValue === null || currentValue === undefined || currentValue === ""));

  if (selectionStart === selectionEnd) {
    const $position = doc.resolve(selectionStart);
    for (let depth = $position.depth; depth > 0; depth -= 1) {
      const node = $position.node(depth);
      if (node.type.name === "paragraph" || node.type.name === "heading") return matches(node.attrs[attribute]);
    }
    return false;
  }

  let foundBlock = false;
  let allMatch = true;
  doc.nodesBetween(selectionStart, selectionEnd, (node) => {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return true;
    foundBlock = true;
    if (!matches(node.attrs[attribute])) allMatch = false;
    return false;
  });
  return foundBlock && allMatch;
}

type ParagraphStyle = "body" | "h1" | "h2" | "h3" | "h4";

function selectionBlocksAllHaveParagraphStyle(
  editor: Editor,
  style: ParagraphStyle,
  range?: SelectionRange | null
) {
  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const selectionStart = Math.min(from, to);
  const selectionEnd = Math.max(from, to);
  const matchesStyle = (node: ProseMirrorNode) =>
    style === "body"
      ? node.type.name === "paragraph"
      : node.type.name === "heading" && node.attrs.level === Number(style.slice(1));

  if (selectionStart === selectionEnd) {
    const $position = doc.resolve(selectionStart);
    for (let depth = $position.depth; depth > 0; depth -= 1) {
      const node = $position.node(depth);
      if (node.type.name === "paragraph" || node.type.name === "heading") return matchesStyle(node);
    }
    return false;
  }

  let foundBlock = false;
  let allMatch = true;
  doc.nodesBetween(selectionStart, selectionEnd, (node) => {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return true;
    foundBlock = true;
    if (!matchesStyle(node)) allMatch = false;
    return false;
  });
  return foundBlock && allMatch;
}

function activeHeadingLevel(editor: Editor): 1 | 2 | 3 | 4 | null {
  if (editor.isActive("heading", { level: 1 })) return 1;
  if (editor.isActive("heading", { level: 2 })) return 2;
  if (editor.isActive("heading", { level: 3 })) return 3;
  if (editor.isActive("heading", { level: 4 })) return 4;
  return null;
}

function blockFormatAtSelection(editor: Editor, range?: { from: number; to: number } | null) {
  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  let scannedBlock: { headingLevel: 1 | 2 | 3 | 4 | null; blockAttrs: Record<string, unknown> } | null = null;

  if (to > from) {
    doc.nodesBetween(from, to, (node) => {
      if (scannedBlock) return false;
      if (node.type.name === "heading") {
        const level = node.attrs.level;
        scannedBlock = {
          headingLevel: level === 1 || level === 2 || level === 3 || level === 4 ? level : null,
          blockAttrs: copyableBlockAttrs(node.attrs)
        };
        return false;
      }
      if (node.type.name === "paragraph") {
        scannedBlock = {
          headingLevel: null,
          blockAttrs: copyableBlockAttrs(node.attrs)
        };
        return false;
      }
      return true;
    });
  }
  if (scannedBlock) return scannedBlock;

  const rawPosition = from;
  const position = Math.max(0, Math.min(rawPosition, doc.content.size));
  const resolved = doc.resolve(position);

  for (let depth = resolved.depth; depth > 0; depth -= 1) {
    const node = resolved.node(depth);
    if (node.type.name === "heading") {
      const level = node.attrs.level;
      return {
        headingLevel: level === 1 || level === 2 || level === 3 || level === 4 ? level : null,
        blockAttrs: copyableBlockAttrs(node.attrs)
      };
    }
    if (node.type.name === "paragraph") {
      return {
        headingLevel: null,
        blockAttrs: copyableBlockAttrs(node.attrs)
      };
    }
  }

  const headingLevel = activeHeadingLevel(editor);
  return {
    headingLevel,
    blockAttrs: copyableBlockAttrs(headingLevel ? editor.getAttributes("heading") : editor.getAttributes("paragraph"))
  };
}

function selectionAnchorPosition(editor: Editor, range?: SelectionRange | null) {
  const { doc, selection } = editor.state;
  const anchor = range?.anchor ?? selection.anchor;
  const head = range?.head ?? selection.head;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const position = anchor !== undefined && head !== undefined && anchor !== head ? anchor : Math.min(from, to);
  return Math.max(0, Math.min(position, doc.content.size));
}

function selectionListCommandPosition(editor: Editor, range?: SelectionRange | null) {
  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  if (Math.min(from, to) === 0 && Math.max(from, to) === doc.content.size) return Math.min(from, to);
  return selectionAnchorPosition(editor, range);
}

function selectionStartsInsideNode(editor: Editor, nodeNames: string[], range?: SelectionRange | null) {
  const { doc } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? editor.state.selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? editor.state.selection.to, doc.content.size));
  const selectionStart = Math.min(from, to);
  const selectionEnd = Math.max(from, to);
  const startsAtDocumentBoundary = selectionStart === 0 && selectionEnd === doc.content.size;
  const position = startsAtDocumentBoundary ? selectionStart : selectionAnchorPosition(editor, range);
  const positionResolved = doc.resolve(position);
  const resolved = TextSelection.near(positionResolved, 1).$from;
  const names = new Set(nodeNames);

  if (positionResolved.nodeAfter && names.has(positionResolved.nodeAfter.type.name)) return true;
  if (resolved.nodeAfter && names.has(resolved.nodeAfter.type.name)) return true;

  for (let depth = resolved.depth; depth > 0; depth -= 1) {
    if (names.has(resolved.node(depth).type.name)) return true;
  }
  return false;
}

function selectionTouchesNode(editor: Editor, nodeNames: string[], range?: SelectionRange | null) {
  if (selectionStartsInsideNode(editor, nodeNames, range)) return true;

  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  if (from === to) return false;

  const names = new Set(nodeNames);
  let touches = false;
  doc.nodesBetween(Math.min(from, to), Math.max(from, to), (node) => {
    if (!names.has(node.type.name)) return true;
    touches = true;
    return false;
  });
  return touches;
}

function selectionContainedByOneNode(editor: Editor, nodeNames: string[], range?: SelectionRange | null) {
  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const selectionStart = Math.min(from, to);
  const selectionEnd = Math.max(from, to);
  const names = new Set(nodeNames);
  let contained = false;

  doc.descendants((node, position) => {
    if (!names.has(node.type.name)) return true;
    if (selectionStart >= position && selectionEnd <= position + node.nodeSize) contained = true;
    return false;
  });
  return contained;
}

function selectionCrossesNodeBoundary(editor: Editor, nodeNames: string[], range?: SelectionRange | null) {
  return selectionTouchesNode(editor, nodeNames, range) && !selectionContainedByOneNode(editor, nodeNames, range);
}

const blockInsertUnsupportedNodeNames = [
  "orderedList",
  "bulletList",
  "blockquote",
  "table",
  "verseBlock",
  "writtenNote"
];

function nodeSelectionAtStart(editor: Editor, nodeNames: string[], range?: SelectionRange | null): Selection | null {
  const { doc } = editor.state;
  const names = new Set(nodeNames);
  const from = Math.max(0, Math.min(range?.from ?? editor.state.selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? editor.state.selection.to, doc.content.size));
  const selectionStart = Math.min(from, to);
  const selectionEnd = Math.max(from, to);
  const position = selectionStart === 0 && selectionEnd === doc.content.size ? selectionStart : selectionAnchorPosition(editor, range);
  const positionResolved = doc.resolve(position);
  const resolved = TextSelection.near(positionResolved, 1).$from;

  if (positionResolved.nodeAfter && names.has(positionResolved.nodeAfter.type.name)) return NodeSelection.create(doc, position);
  if (resolved.nodeAfter && names.has(resolved.nodeAfter.type.name)) return NodeSelection.create(doc, resolved.pos);

  for (let depth = resolved.depth; depth > 0; depth -= 1) {
    if (names.has(resolved.node(depth).type.name)) return NodeSelection.create(doc, resolved.before(depth));
  }
  return null;
}

function tableNodeAtStart(editor: Editor, range?: SelectionRange | null): ProseMirrorNode | null {
  const { doc } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? editor.state.selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? editor.state.selection.to, doc.content.size));
  const selectionStart = Math.min(from, to);
  const selectionEnd = Math.max(from, to);
  const position = selectionStart === 0 && selectionEnd === doc.content.size ? selectionStart : selectionAnchorPosition(editor, range);
  const positionResolved = doc.resolve(position);
  const resolved = TextSelection.near(positionResolved, 1).$from;

  if (positionResolved.nodeAfter?.type.name === "table") return positionResolved.nodeAfter;
  if (resolved.nodeAfter?.type.name === "table") return resolved.nodeAfter;

  for (let depth = resolved.depth; depth > 0; depth -= 1) {
    const node = resolved.node(depth);
    if (node.type.name === "table") return node;
  }
  return null;
}

function tableActionStateAtStart(editor: Editor, range?: SelectionRange | null) {
  const table = tableNodeAtStart(editor, range);
  if (!table) return null;
  const rowCount = table.childCount;
  const columnCount = table.firstChild?.childCount ?? 0;
  return {
    canAddRowBefore: true,
    canAddRowAfter: true,
    canDeleteRow: rowCount > 1,
    canAddColumnBefore: true,
    canAddColumnAfter: true,
    canDeleteColumn: columnCount > 1,
    canToggleHeaderRow: true,
    canDeleteTable: true
  };
}

function selectionInsideTableAtStart(editor: Editor, range?: SelectionRange | null): Selection | null {
  const { doc } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? editor.state.selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? editor.state.selection.to, doc.content.size));
  const selectionStart = Math.min(from, to);
  const selectionEnd = Math.max(from, to);
  const position = selectionStart === 0 && selectionEnd === doc.content.size ? selectionStart : selectionAnchorPosition(editor, range);
  const positionResolved = doc.resolve(position);
  const resolved = TextSelection.near(positionResolved, 1).$from;
  let tablePosition: number | null = null;

  if (positionResolved.nodeAfter?.type.name === "table") {
    tablePosition = position;
  } else if (resolved.nodeAfter?.type.name === "table") {
    tablePosition = resolved.pos;
  } else {
    for (let depth = resolved.depth; depth > 0; depth -= 1) {
      if (resolved.node(depth).type.name !== "table") continue;
      tablePosition = resolved.before(depth);
      break;
    }
  }

  if (tablePosition === null) return null;
  return TextSelection.near(doc.resolve(Math.min(tablePosition + 1, doc.content.size)), 1);
}

function removeSelectedBlockquotes(editor: Editor, range?: SelectionRange | null) {
  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const positions: number[] = [];

  doc.nodesBetween(Math.min(from, to), Math.max(from, to), (node, pos) => {
    if (node.type.name !== "blockquote") return true;
    positions.push(pos);
    return true;
  });

  let transaction = editor.state.tr;
  positions
    .sort((left, right) => right - left)
    .forEach((pos) => {
      const node = transaction.doc.nodeAt(pos);
      if (!node || node.type.name !== "blockquote") return;
      const blockRange = transaction.doc.resolve(pos + 1).blockRange(transaction.doc.resolve(pos + node.nodeSize - 1));
      if (!blockRange) return;
      const target = liftTarget(blockRange);
      if (target !== null) transaction = transaction.lift(blockRange, target);
    });

  if (!transaction.steps.length) return false;
  editor.view.dispatch(transaction.scrollIntoView());
  editor.view.focus();
  return true;
}

function transformListItemsAtPositions(
  editor: Editor,
  listName: "orderedList" | "bulletList",
  positions: number[],
  action: "lift" | "sink",
  range?: SelectionRange | null
) {
  const { doc, selection } = editor.state;
  let mappedFrom = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  let mappedTo = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const listItemType = editor.schema.nodes.listItem;
  if (!listItemType) return false;
  const command = action === "lift" ? liftListItemCommand(listItemType) : sinkListItemCommand(listItemType);
  let changed = false;

  positions
    .sort((left, right) => right - left)
    .forEach((pos) => {
      const list = editor.state.doc.nodeAt(pos);
      if (!list || list.type.name !== listName) return;
      let firstTextPosition: number | null = null;
      let lastTextPosition: number | null = null;
      list.descendants((node, relativePos) => {
        if (!node.isTextblock) return true;
        const textStart = pos + relativePos + 2;
        if (firstTextPosition === null) firstTextPosition = textStart;
        lastTextPosition = textStart + node.content.size;
        return false;
      });
      if (firstTextPosition === null || lastTextPosition === null) return;

      const from = Math.max(firstTextPosition, Math.min(mappedFrom, lastTextPosition));
      const to = Math.max(from, Math.min(mappedTo, lastTextPosition));
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
      command(editor.state, (transaction) => {
        mappedFrom = transaction.mapping.map(mappedFrom, 1);
        mappedTo = transaction.mapping.map(mappedTo, -1);
        editor.view.dispatch(transaction);
        changed = true;
      });
    });

  if (!changed) return false;
  const finalFrom = Math.max(0, Math.min(mappedFrom, editor.state.doc.content.size));
  const finalTo = Math.max(0, Math.min(mappedTo, editor.state.doc.content.size));
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.between(editor.state.doc.resolve(finalFrom), editor.state.doc.resolve(finalTo)))
  );
  editor.view.focus();
  return true;
}

function transformSelectedListItems(
  editor: Editor,
  listName: "orderedList" | "bulletList",
  action: "lift" | "sink",
  range?: SelectionRange | null
) {
  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const commandPosition = selectionListCommandPosition(editor, range);
  const selectionStart = TextSelection.near(doc.resolve(commandPosition), 1).$from;
  let startListPosition: number | null = null;
  for (let depth = selectionStart.depth; depth > 0; depth -= 1) {
    if (selectionStart.node(depth).type.name !== listName) continue;
    startListPosition = selectionStart.before(depth);
    break;
  }
  if (startListPosition === null) return false;
  const startList = doc.nodeAt(startListPosition);
  if (!startList || startList.type.name !== listName) return false;
  const startListEnd = startListPosition + startList.nodeSize;
  const positions = [startListPosition];
  const commandRange =
    Math.min(from, to) < startListPosition && commandPosition >= startListPosition && commandPosition <= startListEnd
      ? { from: commandPosition, to: commandPosition }
      : { from, to };

  if (Math.max(from, to) > startListEnd) {
    doc.nodesBetween(startListEnd, Math.max(from, to), (node, pos) => {
      if (node.type.name !== listName || pos < startListEnd) return true;
      positions.push(pos);
      return false;
    });
  }

  return transformListItemsAtPositions(editor, listName, positions, action, commandRange);
}

function listItemActionStateAtSelectionStart(editor: Editor, range?: SelectionRange | null) {
  const listItemType = editor.schema.nodes.listItem;
  if (!listItemType) return { canIndent: false, canOutdent: false };
  const position = selectionAnchorPosition(editor, range);
  const cursorSelection = TextSelection.near(editor.state.doc.resolve(position));
  const cursorState = editor.state.apply(editor.state.tr.setSelection(cursorSelection));
  return {
    canIndent: sinkListItemCommand(listItemType)(cursorState),
    canOutdent: liftListItemCommand(listItemType)(cursorState)
  };
}

function joinAdjacentLists(editor: Editor, listName: "orderedList" | "bulletList", range?: SelectionRange | null) {
  const { doc, selection } = editor.state;
  const from = Math.max(0, Math.min(range?.from ?? selection.from, doc.content.size));
  const to = Math.max(0, Math.min(range?.to ?? selection.to, doc.content.size));
  const positions: number[] = [];
  doc.nodesBetween(Math.min(from, to), Math.max(from, to), (node, pos, parent, index) => {
    if (node.type.name !== listName || !parent || index === 0) return true;
    if (parent.child(index - 1).type.name === listName) positions.push(pos);
    return true;
  });

  let transaction = editor.state.tr;
  positions
    .sort((left, right) => right - left)
    .forEach((pos) => {
      if (canJoin(transaction.doc, pos)) transaction = transaction.join(pos);
    });
  if (!transaction.steps.length) return false;
  editor.view.dispatch(transaction);
  return true;
}

function normalizeAppliedLists(editor: Editor, listName: "orderedList" | "bulletList") {
  const selection = { from: editor.state.selection.from, to: editor.state.selection.to };
  const nestedPositions: number[] = [];
  editor.state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.type.name !== listName) return true;
    const resolved = editor.state.doc.resolve(pos);
    for (let depth = resolved.depth; depth > 0; depth -= 1) {
      if (resolved.node(depth).type.name !== listName) continue;
      nestedPositions.push(pos);
      break;
    }
    return true;
  });

  const lifted = nestedPositions.length
    ? transformListItemsAtPositions(editor, listName, nestedPositions, "lift", selection)
    : false;
  return joinAdjacentLists(editor, listName, editor.state.selection) || lifted;
}

export function EditorToolbar() {
  const { editor } = useEditorBridge();
  const { canUndoBook, canRedoBook, undoBook, redoBook, mode, selectedContent } = useBook();
  const toolbarState = useEditorState<ToolbarEditorState>({
    editor,
    selector: ({ editor: currentEditor }) => {
      if (!currentEditor) return emptyToolbarState;
      const { selection } = currentEditor.state;
      const selectionRange = { from: selection.from, to: selection.to, anchor: selection.anchor, head: selection.head };
      const anchorRange = selectionAnchorRange(selectionRange, currentEditor.state.doc.content.size);
      const textStyle = textStyleAttrsAtSelectionStart(currentEditor, anchorRange);
      const imageAttrs = currentEditor.getAttributes("image");
      const can = currentEditor.can();
      const paragraphIndents = selectedParagraphIndents(currentEditor, selectionRange);
      const blockFormat = blockFormatAtSelection(currentEditor, anchorRange);
      const textAlign = blockFormat.blockAttrs.textAlign;
      const lineHeight = blockFormat.blockAttrs.lineHeight;
      const startsInBlockquote = selectionStartsInsideNode(currentEditor, ["blockquote"]);
      const startsInOrderedList = selectionStartsInsideNode(currentEditor, ["orderedList"]);
      const startsInBulletList = selectionStartsInsideNode(currentEditor, ["bulletList"]);
      const startsInImage = selectionStartsInsideNode(currentEditor, ["image"], anchorRange);
      const startsInTable = selectionStartsInsideNode(currentEditor, ["table"], anchorRange);
      const startsInPageBreak = selectionStartsInsideNode(currentEditor, ["pageBreak"], anchorRange);
      const startsInHorizontalRule = selectionStartsInsideNode(currentEditor, ["horizontalRule"], anchorRange);
      const startsInSceneBreak = selectionStartsInsideNode(currentEditor, ["sceneBreak"], anchorRange);
      const startsInOrnamentalBreak = selectionStartsInsideNode(currentEditor, ["ornamentalBreak"], anchorRange);
      const startsInVerseBlock = selectionStartsInsideNode(currentEditor, ["verseBlock"], anchorRange);
      const startsInWrittenNote = selectionStartsInsideNode(currentEditor, ["writtenNote"], anchorRange);
      const startsInTextMessage = selectionStartsInsideNode(currentEditor, ["textMessage"], anchorRange);
      const startsInFootnoteReference = selectionStartsInsideNode(currentEditor, ["footnoteReference"], anchorRange);
      const touchesBlockquote = selectionTouchesNode(currentEditor, ["blockquote"], selectionRange);
      const touchesOrderedList = selectionTouchesNode(currentEditor, ["orderedList"], selectionRange);
      const touchesBulletList = selectionTouchesNode(currentEditor, ["bulletList"], selectionRange);
      const selectionInsideOneList = selectionContainedByOneNode(
        currentEditor,
        ["orderedList", "bulletList"],
        selectionRange
      );
      const touchesTable = selectionTouchesNode(currentEditor, ["table"], selectionRange);
      const touchesVerseBlock = selectionTouchesNode(currentEditor, ["verseBlock"], selectionRange);
      const touchesWrittenNote = selectionTouchesNode(currentEditor, ["writtenNote"], selectionRange);
      const selectionEndRange = {
        from: selection.to,
        to: selection.to,
        anchor: selection.to,
        head: selection.to
      };
      const tableSelectionFromStart = startsInTable ? selectionInsideTableAtStart(currentEditor, anchorRange) : null;
      const tableCanUseStartSelection = Boolean(startsInTable && tableSelectionFromStart && !currentEditor.isActive("table"));
      const tableStartActions = tableCanUseStartSelection ? tableActionStateAtStart(currentEditor, anchorRange) : null;
      const tableDeletes = tableDeleteState(currentEditor);
      const inList = startsInOrderedList || startsInBulletList;
      const listItemActions = inList ? listItemActionStateAtSelectionStart(currentEditor) : null;
      const selectedNodeName = selectedNodeTypeName(currentEditor);

      return {
        bold: isMarkActiveAtSelectionStart(currentEditor, "bold", anchorRange),
        italic: isMarkActiveAtSelectionStart(currentEditor, "italic", anchorRange),
        underline: isMarkActiveAtSelectionStart(currentEditor, "underline", anchorRange),
        link: isMarkActiveAtSelectionStart(currentEditor, "link", anchorRange),
        orderedList: startsInOrderedList,
        bulletList: startsInBulletList,
        blockquote: startsInBlockquote,
        image: startsInImage || selectedNodeName === "image",
        table: startsInTable,
        pageBreak: startsInPageBreak || selectedNodeName === "pageBreak",
        horizontalRule: startsInHorizontalRule || selectedNodeName === "horizontalRule",
        canAddRowBefore: tableStartActions?.canAddRowBefore ?? can.addRowBefore(),
        canAddRowAfter: tableStartActions?.canAddRowAfter ?? can.addRowAfter(),
        canDeleteRow: tableStartActions?.canDeleteRow ?? tableDeletes.canDeleteRow,
        canAddColumnBefore: tableStartActions?.canAddColumnBefore ?? can.addColumnBefore(),
        canAddColumnAfter: tableStartActions?.canAddColumnAfter ?? can.addColumnAfter(),
        canDeleteColumn: tableStartActions?.canDeleteColumn ?? tableDeletes.canDeleteColumn,
        canToggleHeaderRow: tableStartActions?.canToggleHeaderRow ?? can.toggleHeaderRow(),
        canDeleteTable: tableStartActions?.canDeleteTable ?? can.deleteTable(),
        canIndent: inList ? (listItemActions?.canIndent ?? false) : paragraphIndents.some((indent) => indent < 8),
        canOutdent: inList ? (listItemActions?.canOutdent ?? false) : paragraphIndents.some((indent) => indent > 0),
        sceneBreak: startsInSceneBreak,
        ornamentalBreak: startsInOrnamentalBreak,
        verse: startsInVerseBlock,
        writtenNote: startsInWrittenNote,
        textMessage: startsInTextMessage,
        footnoteReference: startsInFootnoteReference || currentEditor.isActive("footnoteReference"),
        paragraphStyleBlocked: touchesOrderedList || touchesBulletList || touchesVerseBlock || touchesWrittenNote,
        listToggleBlocked: touchesTable || touchesBlockquote || touchesVerseBlock || touchesWrittenNote,
        blockquoteToggleBlocked:
          touchesTable || touchesOrderedList || touchesBulletList || touchesVerseBlock || touchesWrittenNote,
        footnoteInsertBlocked: selectionStartsInsideNode(
          currentEditor,
          ["orderedList", "bulletList", "verseBlock", "writtenNote"],
          selectionEndRange
        ),
        smartBoundaryCrossed: selectionCrossesNodeBoundary(
          currentEditor,
          ["verseBlock", "writtenNote"],
          selectionRange
        ),
        listHeadingFormatBlocked:
          (touchesOrderedList || touchesBulletList) && !selectionInsideOneList,
        blockInsertBlocked:
          touchesOrderedList ||
          touchesBulletList ||
          touchesBlockquote ||
          touchesTable ||
          touchesVerseBlock ||
          touchesWrittenNote,
        canUndoEditor: currentEditor.can().undo(),
        canRedoEditor: currentEditor.can().redo(),
        canClearFormatting: selectionHasClearableFormatting(currentEditor),
        headingLevel: blockFormat.headingLevel,
        textAlign: typeof textAlign === "string" ? textAlign : null,
        fontFamily: typeof textStyle.fontFamily === "string" ? textStyle.fontFamily : null,
        fontSize: typeof textStyle.fontSize === "string" ? textStyle.fontSize : null,
        lineHeight: typeof lineHeight === "string" ? lineHeight : null,
        textColor: typeof textStyle.color === "string" ? textStyle.color : null,
        highlightColor: typeof textStyle.backgroundColor === "string" ? textStyle.backgroundColor : null,
        imageAlt: typeof imageAttrs.alt === "string" ? imageAttrs.alt : null,
        imageCaption: typeof imageAttrs.caption === "string" ? imageAttrs.caption : null,
        imageDisplayWidth: imageDisplayWidth(imageAttrs.displayWidth)
      };
    }
  });
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [findStatus, setFindStatus] = useState("");
  const [imageStatus, setImageStatus] = useState("");
  const [formatStatus, setFormatStatus] = useState("");
  const [copiedFormat, setCopiedFormat] = useState<FormatSnapshot | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImageSelectionRef = useRef(false);
  const imageFileSelectedRef = useRef(false);
  const imageCancelFocusCleanupRef = useRef<(() => void) | null>(null);
  const imageReaderRef = useRef<FileReader | null>(null);
  const imageTaskMountedRef = useRef(true);
  const imageTaskIdRef = useRef(0);
  const imageInsertActionRef = useRef(false);
  const disabled = !editor;
  const objectSelection =
    toolbarState?.image ||
    toolbarState?.pageBreak ||
    toolbarState?.horizontalRule ||
    toolbarState?.sceneBreak ||
    toolbarState?.ornamentalBreak ||
    toolbarState?.textMessage ||
    toolbarState?.footnoteReference ||
    false;
  const textToolsDisabled = disabled || objectSelection;
  const blockInsertDisabled = disabled || objectSelection || Boolean(toolbarState?.blockInsertBlocked);
  const footnoteInsertDisabled = textToolsDisabled || Boolean(toolbarState?.footnoteInsertBlocked);
  const listToggleDisabled = textToolsDisabled || Boolean(toolbarState?.listToggleBlocked);
  const blockquoteToggleDisabled = textToolsDisabled || Boolean(toolbarState?.blockquoteToggleBlocked);
  const paragraphStyleDisabled = textToolsDisabled || Boolean(toolbarState?.paragraphStyleBlocked);
  const formatPainterDisabled =
    textToolsDisabled ||
    Boolean(
      copiedFormat &&
        (toolbarState?.smartBoundaryCrossed ||
          (copiedFormat.headingLevel && toolbarState?.listHeadingFormatBlocked))
    );
  const clearFormattingDisabled =
    textToolsDisabled || !toolbarState?.canClearFormatting || Boolean(toolbarState?.smartBoundaryCrossed);

  const [showFindReplace, setShowFindReplace] = useState(false);
  const findContextRef = useRef<string | null>(null);
  const findReplaceActionRef = useRef(false);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const [showLinkEditor, setShowLinkEditor] = useState(false);
  const [showOrnamentPicker, setShowOrnamentPicker] = useState(false);
  const [lastOrnament, setLastOrnament] = useState(ornamentPresets[0].ornament);
  const ornamentPickerRef = useRef<HTMLDivElement | null>(null);
  const [showImageProperties, setShowImageProperties] = useState(true);
  const [linkHref, setLinkHref] = useState("");
  const [linkCanApply, setLinkCanApply] = useState(false);
  const [linkCanRemove, setLinkCanRemove] = useState(false);
  const [linkError, setLinkError] = useState("");
  const linkInputRef = useRef<HTMLInputElement | null>(null);
  const linkEditorRef = useRef<HTMLDivElement | null>(null);
  const activeEditorContextKey = editor && mode === "chapter" && selectedContent ? `${selectedContent.type}:${selectedContent.id}` : null;
  const linkSelectionRef = useRef<{ from: number; to: number; doc: Editor["state"]["doc"]; contextKey: string | null } | null>(null);
  const imageSelectionRef = useRef<ImageSelectionContext | null>(null);
  const editorRef = useRef<Editor | null>(editor ?? null);
  const activeEditorContextKeyRef = useRef<string | null>(activeEditorContextKey);
  const lastSelectionRef = useRef<SavedSelectionRange | null>(null);

  const cancelImageTask = () => {
    const hadTask = pendingImageSelectionRef.current || imageSelectionRef.current !== null || imageReaderRef.current !== null;
    imageTaskIdRef.current += 1;
    imageCancelFocusCleanupRef.current?.();
    imageCancelFocusCleanupRef.current = null;
    pendingImageSelectionRef.current = false;
    imageFileSelectedRef.current = false;
    imageSelectionRef.current = null;
    const reader = imageReaderRef.current;
    if (reader && reader.readyState === FileReader.LOADING) reader.abort();
    imageReaderRef.current = null;
    return hadTask;
  };

  const selectionForActiveEditor = () => {
    if (!editor) return null;
    const savedSelection = lastSelectionRef.current;
    if (savedSelection?.doc === editor.state.doc && savedSelection.contextKey === activeEditorContextKey) return savedSelection;
    const selection = editor.state.selection;
    const { from, to, anchor, head } = selection;
    return { from, to, anchor, head, selection, doc: editor.state.doc, contextKey: activeEditorContextKey };
  };

  const restoreSelectionForActiveEditor = (savedSelection: SavedSelectionRange | null) => {
    if (!editor || !savedSelection) return;
    if (savedSelection.selection instanceof AllSelection && editor.isEmpty) {
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atStart(editor.state.doc)));
      return;
    }
    if (savedSelection.selection.eq(editor.state.selection)) return;
    editor.view.dispatch(editor.state.tr.setSelection(savedSelection.selection));
  };

  const closeLinkEditor = () => {
    setShowLinkEditor(false);
    setLinkError("");
    setLinkCanApply(false);
    setLinkCanRemove(false);
    linkSelectionRef.current = null;
  };

  const closeImageProperties = () => {
    setShowImageProperties(false);
    editor?.commands.focus(undefined, { scrollIntoView: false });
  };

  const closeFindReplace = () => {
    setShowFindReplace(false);
    setFindStatus("");
    findContextRef.current = null;
  };

  const closeLinkEditorAndFocusEditor = () => {
    closeLinkEditor();
    editor?.commands.focus(undefined, { scrollIntoView: false });
  };

  const closeFindReplaceAndFocusEditor = () => {
    closeFindReplace();
    editor?.commands.focus(undefined, { scrollIntoView: false });
  };

  useEffect(() => {
    editorRef.current = editor ?? null;
  }, [editor]);

  useEffect(() => {
    if (activeEditorContextKeyRef.current === activeEditorContextKey) return;
    if (cancelImageTask()) setImageStatus("Image insertion canceled because the editing target changed.");
    else setImageStatus((status) => (status === "Image inserted." ? "" : status));
    setFormatStatus("");
    activeEditorContextKeyRef.current = activeEditorContextKey;
  }, [activeEditorContextKey]);

  // Handle document-level toolbar shortcuts while focus is in toolbar popovers.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const macOS = isMacOS();
      const platformMod = macOS ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (platformMod && !e.altKey && !e.shiftKey && key === "f") {
        const findInput = findInputRef.current;
        if (!editor || !activeEditorContextKey) {
          closeFindReplace();
          return;
        }
        e.preventDefault();
        closeLinkEditor();
        if (showFindReplace) {
          findContextRef.current = activeEditorContextKey;
          findInput?.focus();
          findInput?.select();
          return;
        }
        findContextRef.current = activeEditorContextKey;
        setShowFindReplace(true);
        return;
      }

      if (!platformMod || e.altKey || e.defaultPrevented) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      const inputTarget = target?.closest("input, textarea");
      const isTextEditingTarget =
        inputTarget instanceof HTMLTextAreaElement ||
        (inputTarget instanceof HTMLInputElement && ["text", "search", "url", "tel", "email", "password", "number"].includes(inputTarget.type));
      if (isTextEditingTarget) return;
      const shouldUndo = key === "z" && !e.shiftKey;
      const shouldRedo = (key === "z" && e.shiftKey) || (!macOS && key === "y" && !e.shiftKey);
      if (shouldUndo) {
        if (editor?.can().undo()) {
          e.preventDefault();
          editor.commands.undo();
          clearStoredLinkAtCursor();
          editor.view.focus();
          return;
        }
        if (canUndoBook) {
          e.preventDefault();
          undoBook();
        }
        return;
      }
      if (shouldRedo) {
        if (editor?.can().redo()) {
          e.preventDefault();
          editor.commands.redo();
          clearStoredLinkAtCursor();
          editor.view.focus();
          return;
        }
        if (canRedoBook) {
          e.preventDefault();
          redoBook();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeEditorContextKey, canRedoBook, canUndoBook, editor, redoBook, showFindReplace, undoBook]);

  // Auto-focus Find input on open
  useEffect(() => {
    if (!showFindReplace || !findInputRef.current) return;
    const focusTimer = window.setTimeout(() => {
      const activeElement = document.activeElement;
      const popover = findInputRef.current?.closest(".find-replace-popover");
      if (activeElement instanceof HTMLElement && popover?.contains(activeElement)) return;
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }, 50);
    return () => window.clearTimeout(focusTimer);
  }, [showFindReplace]);

  useEffect(() => {
    if (showLinkEditor && linkInputRef.current) {
      const focusTimer = window.setTimeout(() => {
        const activeElement = document.activeElement;
        if (activeElement instanceof HTMLElement && linkEditorRef.current?.contains(activeElement)) return;
        linkInputRef.current?.focus();
        linkInputRef.current?.select();
      }, 50);
      return () => window.clearTimeout(focusTimer);
    }
  }, [showLinkEditor]);

  useEffect(() => {
    if (!editor) {
      closeLinkEditor();
      closeFindReplace();
    }
  }, [editor]);

  useEffect(() => {
    if (showLinkEditor && linkSelectionRef.current?.contextKey !== activeEditorContextKey) closeLinkEditor();
  }, [activeEditorContextKey, showLinkEditor]);

  useEffect(() => {
    if (showFindReplace && findContextRef.current !== activeEditorContextKey) closeFindReplace();
  }, [activeEditorContextKey, showFindReplace]);

  useEffect(() => {
    imageTaskMountedRef.current = true;
    return () => {
      imageTaskMountedRef.current = false;
      cancelImageTask();
    };
  }, []);

  useEffect(() => {
    if (!editor) return;
    const syncSelection = () => {
      const selection = editor.state.selection;
      const { from, to, anchor, head } = selection;
      const changedContext =
        lastSelectionRef.current?.doc !== editor.state.doc || lastSelectionRef.current.contextKey !== activeEditorContextKey;
      if (!editor.view.hasFocus() && from === to && !changedContext) return;
      lastSelectionRef.current = { from, to, anchor, head, selection, doc: editor.state.doc, contextKey: activeEditorContextKey };
    };
    syncSelection();
    editor.on("selectionUpdate", syncSelection);
    editor.on("transaction", syncSelection);
    return () => {
      editor.off("selectionUpdate", syncSelection);
      editor.off("transaction", syncSelection);
    };
  }, [activeEditorContextKey, editor]);

  useEffect(() => {
    if (!showOrnamentPicker) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && ornamentPickerRef.current?.contains(event.target)) return;
      setShowOrnamentPicker(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowOrnamentPicker(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [showOrnamentPicker]);

  useEffect(() => {
    if (blockInsertDisabled && !toolbarState?.ornamentalBreak) setShowOrnamentPicker(false);
  }, [blockInsertDisabled, toolbarState?.ornamentalBreak]);

  useEffect(() => {
    if (!editor || !showLinkEditor) return;
    const closeIfDocumentChanges = () => {
      if (linkSelectionRef.current?.doc !== editor.state.doc) closeLinkEditor();
    };
    editor.on("transaction", closeIfDocumentChanges);
    return () => {
      editor.off("transaction", closeIfDocumentChanges);
    };
  }, [editor, showLinkEditor]);

  useEffect(() => {
    if (!editor || !showFindReplace) return;
    const clearStaleFindStatus = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged && !findReplaceActionRef.current) setFindStatus("");
    };
    editor.on("transaction", clearStaleFindStatus);
    return () => {
      editor.off("transaction", clearStaleFindStatus);
    };
  }, [editor, showFindReplace]);

  useEffect(() => {
    if (!editor) return;
    const clearStaleDocumentStatuses = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      setFormatStatus("");
      if (!imageInsertActionRef.current && cancelImageTask()) {
        setImageStatus("Image insertion canceled because the manuscript changed.");
      } else {
        setImageStatus((status) =>
          status === "Image insertion canceled because the editing target changed." &&
          transaction.getMeta("addToHistory") === false
            ? status
            : ""
        );
      }
    };
    editor.on("transaction", clearStaleDocumentStatuses);
    return () => {
      editor.off("transaction", clearStaleDocumentStatuses);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor || !showLinkEditor) return;
    const closeIfEditorSelectionChanges = () => {
      if (!editor.view.hasFocus()) return;
      const savedSelection = linkSelectionRef.current;
      if (!savedSelection) return;
      const { from, to } = editor.state.selection;
      if (from !== savedSelection.from || to !== savedSelection.to) closeLinkEditor();
    };
    editor.on("selectionUpdate", closeIfEditorSelectionChanges);
    editor.on("transaction", closeIfEditorSelectionChanges);
    return () => {
      editor.off("selectionUpdate", closeIfEditorSelectionChanges);
      editor.off("transaction", closeIfEditorSelectionChanges);
    };
  }, [editor, showLinkEditor]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (editor && findQuery) {
        if (e.shiftKey) findPrevious();
        else findNext();
        findInputRef.current?.focus();
      }
    }
  };

  const handleFindReplaceKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    closeFindReplaceAndFocusEditor();
  };

  const updateFindQuery = (query: string) => {
    setFindQuery(query);
    setFindStatus("");
  };

  const updateReplaceQuery = (query: string) => {
    setReplaceQuery(query);
    setFindStatus("");
  };

  const findNext = () => {
    if (!editor || !findQuery) return;
    if (findContextRef.current !== activeEditorContextKey) {
      closeFindReplace();
      return;
    }
    restoreSelectionForActiveEditor(selectionForActiveEditor());
    const found = findNextInEditor(editor, findQuery);
    setFindStatus(found ? "Match selected." : "No matches found.");
  };

  const findPrevious = () => {
    if (!editor || !findQuery) return;
    if (findContextRef.current !== activeEditorContextKey) {
      closeFindReplace();
      return;
    }
    restoreSelectionForActiveEditor(selectionForActiveEditor());
    const found = findPreviousInEditor(editor, findQuery);
    setFindStatus(found ? "Match selected." : "No matches found.");
  };

  const replaceAll = () => {
    if (!editor || !findQuery) return;
    if (findContextRef.current !== activeEditorContextKey) {
      closeFindReplace();
      return;
    }
    let count = 0;
    findReplaceActionRef.current = true;
    try {
      count = replaceAllInEditor(editor, findQuery, replaceQuery);
    } finally {
      findReplaceActionRef.current = false;
    }
    setFindStatus(count === 1 ? "Replaced 1 match." : `Replaced ${count} matches.`);
  };

  const toggleFindReplace = () => {
    if (!editor || !activeEditorContextKey || showFindReplace) {
      closeFindReplace();
      return;
    }
    closeLinkEditor();
    findContextRef.current = activeEditorContextKey;
    setShowFindReplace(true);
  };

  const buttonClass = (active: boolean) => (active ? "active" : "");
  const chain = () => editor?.chain().focus(undefined, { scrollIntoView: false });
  const canUndoEditor = Boolean(toolbarState?.canUndoEditor);
  const canRedoEditor = Boolean(toolbarState?.canRedoEditor);
  const currentTextAlign = editor ? toolbarState?.textAlign ?? "left" : null;
  const currentFontFamily = toolbarState?.fontFamily ?? "Noto Serif";
  const currentFontSize = toolbarState?.fontSize ?? "11pt";
  const visibleFontFamilyOptions = fontFamilyOptions.includes(currentFontFamily) ? fontFamilyOptions : [currentFontFamily, ...fontFamilyOptions];
  const visibleFontSizeOptions = fontSizeOptions.includes(currentFontSize) ? fontSizeOptions : [currentFontSize, ...fontSizeOptions];
  const smallerFontSize = nextFontSizeOption(currentFontSize, "decrease");
  const largerFontSize = nextFontSizeOption(currentFontSize, "increase");
  const currentLineSpacing = toolbarState?.lineHeight ?? "1.5";
  const visibleLineSpacingOptions = lineSpacingOptions.some((option) => option.value === currentLineSpacing)
    ? lineSpacingOptions
    : [{ label: currentLineSpacing, value: currentLineSpacing }, ...lineSpacingOptions];
  const currentTextColor = normalizeColorInputValue(toolbarState?.textColor ?? null, "#111111");
  const currentHighlightColor = normalizeColorInputValue(toolbarState?.highlightColor ?? null, "#fff2a8");
  const trimmedLinkHref = normalizeUrlForSafety(linkHref);
  const isUnsafeLinkHref = Boolean(linkHref.trim()) && !isSafeEditorUrl(linkHref);
  const linkValidationMessage = isUnsafeLinkHref ? "Use http, https, mailto, tel, or an anchor link." : linkError;
  const showObjectProperties = !showFindReplace && !showLinkEditor;

  useEffect(() => {
    if (showObjectProperties && toolbarState?.image) {
      setShowImageProperties(true);
      return;
    }
    setShowImageProperties(false);
  }, [showObjectProperties, toolbarState?.image]);

  const imageSelectionEditor = (selectionContext: ImageSelectionContext | null) => {
    const currentEditor = editorRef.current;
    if (!currentEditor || !selectionContext) return null;
    const { from, to, doc, contextKey } = selectionContext;
    if (contextKey !== activeEditorContextKeyRef.current || doc !== currentEditor.state.doc) return null;
    if (from < 0 || to < from || to > currentEditor.state.doc.content.size) return null;
    return currentEditor;
  };

  const startImageTask = () => {
    const taskId = imageTaskIdRef.current + 1;
    imageTaskIdRef.current = taskId;
    const previousReader = imageReaderRef.current;
    if (previousReader && previousReader.readyState === FileReader.LOADING) previousReader.abort();
    imageReaderRef.current = null;
    return taskId;
  };

  const insertImage = (file: File) => {
    const selectionContext = imageSelectionRef.current;
    if (!selectionContext) {
      setImageStatus((status) =>
        status === "Image insertion canceled because the editing target changed."
          ? status
          : "Open a chapter before inserting images."
      );
      return;
    }
    const taskId = startImageTask();
    if (!supportedImageMimeTypes.has(file.type.trim().toLowerCase())) {
      setImageStatus(unsupportedImageMessage);
      imageSelectionRef.current = null;
      return;
    }
    const reader = new FileReader();
    imageReaderRef.current = reader;
    const imageTaskIsCurrent = () => imageTaskMountedRef.current && imageTaskIdRef.current === taskId;
    reader.addEventListener("load", async () => {
      if (imageReaderRef.current === reader) imageReaderRef.current = null;
      if (!imageTaskIsCurrent()) return;
      const dataUrl = String(reader.result ?? "");
      if (!dataUrl) {
        setImageStatus("Could not read image.");
        imageSelectionRef.current = null;
        return;
      }
      if (!isSafeImageSrc(dataUrl)) {
        setImageStatus(unsupportedImageMessage);
        imageSelectionRef.current = null;
        return;
      }
      let currentEditor = imageSelectionEditor(selectionContext);
      if (!currentEditor) {
        setImageStatus("Image insertion canceled because the editing target changed.");
        imageSelectionRef.current = null;
        return;
      }
      const id = assetId("asset");
      const dimensions = await imageDimensions(dataUrl);
      if (!imageTaskIsCurrent()) return;
      currentEditor = imageSelectionEditor(selectionContext);
      if (!currentEditor) {
        setImageStatus("Image insertion canceled because the editing target changed.");
        imageSelectionRef.current = null;
        return;
      }
      const asset: ImageAsset = {
        id,
        name: file.name || "image",
        mimeType: file.type || "application/octet-stream",
        dataUrl,
        ...dimensions
      };
      currentEditor.view.dispatch(closeHistory(currentEditor.state.tr));
      let inserted = false;
      imageInsertActionRef.current = true;
      try {
        inserted = currentEditor
          .chain()
          .focus(undefined, { scrollIntoView: false })
          .setTextSelection({ from: selectionContext.from, to: selectionContext.to })
          .setImage({
            src: dataUrl,
            alt: file.name,
            assetId: id,
            assetName: asset.name,
            assetMime: asset.mimeType,
            assetWidth: asset.width,
            assetHeight: asset.height
          } as {
            src: string;
            alt?: string;
            assetId?: string;
            assetName?: string;
            assetMime?: string;
            assetWidth?: number;
            assetHeight?: number;
          })
          .run();
      } finally {
        imageInsertActionRef.current = false;
      }
      if (inserted) currentEditor.view.dispatch(closeHistory(currentEditor.state.tr));
      imageSelectionRef.current = null;
      setImageStatus(inserted ? "Image inserted." : "Could not insert image.");
    });
    reader.addEventListener("error", () => {
      if (imageReaderRef.current === reader) imageReaderRef.current = null;
      if (!imageTaskIsCurrent()) return;
      setImageStatus("Could not read image.");
      imageSelectionRef.current = null;
    });
    setImageStatus("Adding image...");
    reader.readAsDataURL(file);
  };

  const clearImageCancelFocusListener = () => {
    imageCancelFocusCleanupRef.current?.();
    imageCancelFocusCleanupRef.current = null;
  };

  const finishCanceledImageSelection = () => {
    if (!pendingImageSelectionRef.current) return;
    if (imageFileSelectedRef.current) return;
    pendingImageSelectionRef.current = false;
    imageSelectionRef.current = null;
    clearImageCancelFocusListener();
    setImageStatus("No image selected.");
  };

  const beginImageSelection = () => {
    if (!editor || !activeEditorContextKey) {
      setImageStatus("Open a chapter before inserting images.");
      imageSelectionRef.current = null;
      return;
    }
    const savedSelection = selectionForActiveEditor();
    if (selectionTouchesNode(editor, blockInsertUnsupportedNodeNames, savedSelection)) {
      imageSelectionRef.current = null;
      return;
    }
    startImageTask();
    const { from, to } = savedSelection ?? editor.state.selection;
    imageSelectionRef.current = { from, to, doc: editor.state.doc, contextKey: activeEditorContextKey };
    pendingImageSelectionRef.current = true;
    imageFileSelectedRef.current = false;
    clearImageCancelFocusListener();
    setImageStatus("Choose an image file to insert.");
    let cancelTimer: number | null = null;
    const handleWindowFocus = () => {
      if (cancelTimer !== null) window.clearTimeout(cancelTimer);
      cancelTimer = window.setTimeout(() => {
        cancelTimer = null;
        finishCanceledImageSelection();
      }, 0);
    };
    window.addEventListener("focus", handleWindowFocus);
    imageCancelFocusCleanupRef.current = () => {
      window.removeEventListener("focus", handleWindowFocus);
      if (cancelTimer !== null) window.clearTimeout(cancelTimer);
      cancelTimer = null;
    };
    fileInputRef.current?.click();
  };

  const runChainCommand = (command: string, ...args: unknown[]) => {
    if (!editor) return false;
    const savedSelection = selectionForActiveEditor();
    restoreSelectionForActiveEditor(savedSelection);
    const commandChain = editor.chain().focus(undefined, { scrollIntoView: false }) as Record<string, unknown>;
    const runner = commandChain?.[command];
    if (typeof runner !== "function") return false;
    const result = (runner as (...commandArgs: unknown[]) => { run?: () => boolean })(...args);
    return typeof result?.run === "function" ? result.run() : false;
  };

  const runChainCommandAndCloseHistory = (command: string, ...args: unknown[]) => {
    if (editor) editor.view.dispatch(closeHistory(editor.state.tr));
    const ran = runChainCommand(command, ...args);
    if (ran && editor) editor.view.dispatch(closeHistory(editor.state.tr));
    return ran;
  };

  const runBlockInsertCommandAndCloseHistory = (command: string, ...args: unknown[]) => {
    if (!editor) return false;
    const savedSelection = selectionForActiveEditor();
    if (selectionTouchesNode(editor, blockInsertUnsupportedNodeNames, savedSelection)) return false;
    return runChainCommandAndCloseHistory(command, ...args);
  };

  const setTextAlign = (textAlign: "left" | "center" | "right") => {
    if (!editor) return false;
    if (selectionBlocksAllHaveAttribute(editor, "textAlign", textAlign, selectionForActiveEditor())) return false;
    return runChainCommandAndCloseHistory("setTextAlign", textAlign);
  };

  const setLineHeight = (lineHeight: string) => {
    if (!editor) return false;
    if (selectionBlocksAllHaveAttribute(editor, "lineHeight", lineHeight, selectionForActiveEditor())) return false;
    return runChainCommandAndCloseHistory("setLineHeight", lineHeight);
  };

  const setParagraphStyle = (style: ParagraphStyle) => {
    if (!editor) return false;
    if (selectionBlocksAllHaveParagraphStyle(editor, style, selectionForActiveEditor())) return false;
    if (style === "body") return runChainCommandAndCloseHistory("setParagraph");
    return runChainCommandAndCloseHistory("setHeading", { level: Number(style.slice(1)) });
  };

  const runTableCommandAndCloseHistory = (command: string) => {
    if (!editor) return false;
    editor.view.dispatch(closeHistory(editor.state.tr));
    const savedSelection = selectionForActiveEditor();
    restoreSelectionForActiveEditor(savedSelection);
    if (!editor.isActive("table")) {
      const tableSelection = selectionInsideTableAtStart(editor, savedSelection);
      if (tableSelection) editor.view.dispatch(editor.state.tr.setSelection(tableSelection));
    }
    const commandChain = editor.chain().focus(undefined, { scrollIntoView: false }) as Record<string, unknown>;
    const runner = commandChain[command];
    if (typeof runner !== "function") return false;
    const result = (runner as () => { run?: () => boolean })();
    const ran = typeof result?.run === "function" ? result.run() : false;
    if (ran) editor.view.dispatch(closeHistory(editor.state.tr));
    return ran;
  };

  const toggleInlineMark = (mark: "bold" | "italic" | "underline", active: boolean) =>
    runChainCommandAndCloseHistory(active ? "unsetMark" : "setMark", mark);

  const toggleList = (listName: "orderedList" | "bulletList", toggleCommand: "toggleOrderedList" | "toggleBulletList", active: boolean) => {
    if (!editor) return false;
    editor.view.dispatch(closeHistory(editor.state.tr));
    const changed = active
      ? transformSelectedListItems(editor, listName, "lift", selectionForActiveEditor())
      : runChainCommand(toggleCommand);
    if (changed && !active) normalizeAppliedLists(editor, listName);
    if (changed) editor.view.dispatch(closeHistory(editor.state.tr));
    return changed;
  };

  const toggleBlockquote = (active: boolean) => {
    if (!editor) return false;
    editor.view.dispatch(closeHistory(editor.state.tr));
    const changed = active ? removeSelectedBlockquotes(editor, selectionForActiveEditor()) : runSelectionCommand("setBlockquote");
    if (changed) editor.view.dispatch(closeHistory(editor.state.tr));
    return changed;
  };

  const changeIndent = (action: "indent" | "outdent") => {
    const listName = toolbarState?.orderedList ? "orderedList" : toolbarState?.bulletList ? "bulletList" : null;
    if (!listName) {
      return runChainCommandAndCloseHistory(action === "indent" ? "increaseFirstLineIndent" : "decreaseFirstLineIndent");
    }
    if (!editor) return false;
    editor.view.dispatch(closeHistory(editor.state.tr));
    const changed = transformSelectedListItems(editor, listName, action === "indent" ? "sink" : "lift", selectionForActiveEditor());
    if (changed) editor.view.dispatch(closeHistory(editor.state.tr));
    return changed;
  };

  const insertFootnoteAtSelectionEnd = () => {
    if (!editor) return false;
    const insertAt = selectionForActiveEditor()?.to ?? editor.state.selection.to;
    editor.view.dispatch(closeHistory(editor.state.tr));
    const inserted = editor
      .chain()
      .focus(undefined, { scrollIntoView: false })
      .setTextSelection(insertAt)
      .setFootnote()
      .run();
    if (inserted) editor.view.dispatch(closeHistory(editor.state.tr));
    return inserted;
  };

  const clearStoredLinkAtCursor = () => {
    if (!editor?.state.selection.empty) return;
    const linkMark = editor.schema.marks.link;
    if (!linkMark) return;
    editor.view.dispatch(editor.state.tr.removeStoredMark(linkMark));
  };

  const updateSelectedImage = (
    attrs: Partial<Record<"alt" | "caption" | "displayWidth", string | null>>,
    closeHistoryBefore = false
  ) => {
    if (!editor) return false;
    const savedSelection = selectionForActiveEditor();
    restoreSelectionForActiveEditor(savedSelection);
    if (selectedNodeTypeName(editor) !== "image") {
      const imageSelection = nodeSelectionAtStart(editor, ["image"], savedSelection);
      if (imageSelection) editor.view.dispatch(editor.state.tr.setSelection(imageSelection));
    }
    const selectedImage = editor.state.selection instanceof NodeSelection ? editor.state.selection.node : null;
    if (
      selectedImage?.type.name === "image" &&
      Object.entries(attrs).every(([name, value]) => {
        const currentValue = selectedImage.attrs[name];
        const normalizedCurrent = currentValue === "" || currentValue == null ? null : currentValue;
        const normalizedNext = value === "" || value == null ? null : value;
        return normalizedCurrent === normalizedNext;
      })
    ) {
      return false;
    }
    if (closeHistoryBefore) closeEditorHistory();
    const commandChain = editor.chain() as Record<string, unknown>;
    const runner = commandChain?.updateAttributes;
    if (typeof runner !== "function") return false;
    const result = (runner as (type: string, attrs: Record<string, unknown>) => { run?: () => boolean })("image", attrs);
    return typeof result?.run === "function" ? result.run() : false;
  };

  const closeEditorHistory = () => {
    if (editor) editor.view.dispatch(closeHistory(editor.state.tr));
  };

  const updateSelectedImageAndCloseHistory = (attrs: Partial<Record<"alt" | "caption" | "displayWidth", string | null>>) => {
    const updated = updateSelectedImage(attrs, true);
    if (updated) closeEditorHistory();
    return updated;
  };

  const handleImageTextInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (!editor) return;
    if ((event.key === "Backspace" || event.key === "Delete") && selectedNodeTypeName(editor) === "image") {
      const inputMatchesOriginalValue = event.currentTarget.value === (toolbarState?.imageAlt ?? "");
      const isAltInput = event.currentTarget.getAttribute("aria-label") === "Image alt text";
      if (isAltInput && inputMatchesOriginalValue) {
        event.preventDefault();
        event.stopPropagation();
        deleteSelectedImageAndCloseHistory();
      }
      if (isAltInput) {
        return;
      }
    }

    const macOS = isMacOS();
    const platformMod = macOS ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!platformMod || event.altKey || event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    const shouldUndo = key === "z" && !event.shiftKey;
    const shouldRedo = (key === "z" && event.shiftKey) || (!macOS && key === "y" && !event.shiftKey);
    if (shouldUndo && editor?.can().undo()) {
      event.preventDefault();
      editor.commands.undo();
      return;
    }
    if (shouldRedo && editor?.can().redo()) {
      event.preventDefault();
      editor.commands.redo();
    }
  };

  const handleImagePropertiesKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeImageProperties();
  };

  const deleteSelectedImageAndCloseHistory = () => {
    if (!editor) return false;
    editor.view.dispatch(closeHistory(editor.state.tr));
    const savedSelection = selectionForActiveEditor();
    restoreSelectionForActiveEditor(savedSelection);
    if (selectedNodeTypeName(editor) !== "image") {
      const imageSelection = nodeSelectionAtStart(editor, ["image"], savedSelection);
      if (imageSelection) editor.view.dispatch(editor.state.tr.setSelection(imageSelection));
    }
    const deleted = editor.chain().focus(undefined, { scrollIntoView: false }).deleteSelection().run();
    if (deleted) editor.view.dispatch(closeHistory(editor.state.tr));
    return deleted;
  };

  const runSelectionCommand = (command: string, ...args: unknown[]) => {
    if (!editor) return false;
    const savedSelection = selectionForActiveEditor();
    restoreSelectionForActiveEditor(savedSelection);
    const commandChain = editor.chain().focus(undefined, { scrollIntoView: false }) as Record<string, unknown>;
    const runner = commandChain[command];
    if (typeof runner !== "function") return false;
    const result = (runner as (...commandArgs: unknown[]) => { run?: () => boolean })(...args);
    return typeof result?.run === "function" ? result.run() : false;
  };

  const clearFormatting = () => {
    if (!editor) return false;
    const savedSelection = selectionForActiveEditor();
    if (selectionCrossesNodeBoundary(editor, ["verseBlock", "writtenNote"], savedSelection)) return false;
    const emptySelection = savedSelection ? savedSelection.from === savedSelection.to : editor.state.selection.empty;
    const preserveBlockType = selectionTouchesNode(
      editor,
      ["orderedList", "bulletList", "blockquote", "table", "verseBlock", "writtenNote"],
      savedSelection
    );
    restoreSelectionForActiveEditor(savedSelection);
    editor.view.dispatch(closeHistory(editor.state.tr));
    if (emptySelection) {
      const clearableInlineRange = clearableInlineRangeAfterCursor(editor) ?? clearableInlineRangeBeforeCursor(editor);
      let transaction = editor.state.tr.setStoredMarks([]);
      if (clearableInlineRange) {
        ["bold", "italic", "underline", "link", "textStyle"].forEach((markName) => {
          const markType = editor.state.schema.marks[markName];
          if (markType) transaction = transaction.removeMark(clearableInlineRange.from, clearableInlineRange.to, markType);
        });
      }
      if (preserveBlockType) {
        const { $from } = editor.state.selection;
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          const node = $from.node(depth);
          if (node.type.name !== "heading" && node.type.name !== "paragraph") continue;
          const attrs = {
            ...node.attrs,
            textAlign: null,
            lineHeight: null,
            ...(node.type.name === "paragraph" ? { firstLineIndent: 0 } : {})
          };
          const hasBlockFormatting =
            (typeof node.attrs.textAlign === "string" && node.attrs.textAlign !== "") ||
            (typeof node.attrs.lineHeight === "string" && node.attrs.lineHeight !== "") ||
            (node.type.name === "paragraph" && typeof node.attrs.firstLineIndent === "number" && node.attrs.firstLineIndent > 0);
          if (hasBlockFormatting) transaction = transaction.setNodeMarkup($from.before(depth), undefined, attrs);
          break;
        }
      }
      editor.view.dispatch(transaction);
      if (preserveBlockType) {
        editor.commands.focus(undefined, { scrollIntoView: false });
        if (transaction.docChanged) editor.view.dispatch(closeHistory(editor.state.tr));
        return transaction.docChanged;
      }
      const cleared = editor
        .chain()
        .focus(undefined, { scrollIntoView: false })
        .setParagraph()
        .resetAttributes("paragraph", ["textAlign", "lineHeight", "firstLineIndent"])
        .run();
      if (cleared) editor.view.dispatch(closeHistory(editor.state.tr));
      return cleared;
    }
    const commandChain = editor.chain().focus(undefined, { scrollIntoView: false });
    commandChain
      .unsetMark("bold")
      .unsetMark("italic")
      .unsetMark("underline")
      .unsetMark("link")
      .unsetMark("textStyle")
      .unsetAllMarks();
    if (!preserveBlockType) commandChain.setParagraph();
    else {
      commandChain.command(({ tr, state }) => {
        const paragraphType = state.schema.nodes.paragraph;
        if (!paragraphType) return false;
        const preservedContainers = new Set(["orderedList", "bulletList", "blockquote", "table", "verseBlock", "writtenNote"]);
        const headingPositions: number[] = [];
        const { from, to } = savedSelection ?? state.selection;
        tr.doc.nodesBetween(Math.min(from, to), Math.max(from, to), (node, pos) => {
          if (node.type.name !== "heading") return true;
          const $pos = tr.doc.resolve(pos);
          for (let depth = $pos.depth; depth > 0; depth -= 1) {
            if (preservedContainers.has($pos.node(depth).type.name)) return false;
          }
          headingPositions.push(pos);
          return false;
        });
        headingPositions.forEach((pos) => tr.setNodeMarkup(pos, paragraphType, tr.doc.nodeAt(pos)?.attrs));
        return true;
      });
      commandChain.resetAttributes("heading", ["textAlign", "lineHeight"]);
    }
    const cleared = commandChain.resetAttributes("paragraph", ["textAlign", "lineHeight", "firstLineIndent"]).run();
    if (cleared) editor.view.dispatch(closeHistory(editor.state.tr));
    return cleared;
  };

  const copyFormat = () => {
    if (!editor) return;
    const savedSelection = selectionForActiveEditor();
    const sourceRange = selectionAnchorRange(savedSelection);
    const blockFormat = blockFormatAtSelection(editor, sourceRange);
    setCopiedFormat({
      bold: isMarkActiveAtSelectionStart(editor, "bold", sourceRange),
      italic: isMarkActiveAtSelectionStart(editor, "italic", sourceRange),
      underline: isMarkActiveAtSelectionStart(editor, "underline", sourceRange),
      headingLevel: blockFormat.headingLevel,
      textStyle: textStyleAttrsAtSelectionStart(editor, sourceRange),
      blockAttrs: blockFormat.blockAttrs
    });
    setFormatStatus("Format copied.");
  };

  const applyCopiedFormat = () => {
    if (!copiedFormat) {
      copyFormat();
      return;
    }
    if (!editor) return;

    const savedSelection = selectionForActiveEditor();
    if (selectionCrossesNodeBoundary(editor, ["verseBlock", "writtenNote"], savedSelection)) return;
    const selectionTouchesList = selectionTouchesNode(editor, ["orderedList", "bulletList"], savedSelection);
    const selectionInsideOneList = selectionContainedByOneNode(editor, ["orderedList", "bulletList"], savedSelection);
    if (
      copiedFormat.headingLevel &&
      selectionTouchesList &&
      !selectionInsideOneList
    ) {
      return;
    }
    restoreSelectionForActiveEditor(savedSelection);
    editor.view.dispatch(closeHistory(editor.state.tr));
    const commandChain = chain();
    if (!commandChain) return;

    const preserveTargetBlockType = selectionStartsInsideNode(editor, ["verseBlock", "writtenNote"], savedSelection);
    const targetHeadingLevel = activeHeadingLevel(editor);
    const shouldApplyHeading =
      Boolean(copiedFormat.headingLevel) &&
      !preserveTargetBlockType &&
      !selectionInsideOneList;
    if (shouldApplyHeading && copiedFormat.headingLevel) commandChain.setHeading({ level: copiedFormat.headingLevel });
    else if (targetHeadingLevel && !preserveTargetBlockType) commandChain.setParagraph();

    const blockType = preserveTargetBlockType && targetHeadingLevel ? "heading" : shouldApplyHeading ? "heading" : "paragraph";
    commandChain.resetAttributes(blockType, blockType === "heading" ? ["textAlign", "lineHeight"] : ["textAlign", "lineHeight", "firstLineIndent"]);
    if (Object.keys(copiedFormat.blockAttrs).length > 0) {
      commandChain.updateAttributes(blockType, copiedFormat.blockAttrs);
    }

    if (copiedFormat.bold) commandChain.setBold();
    else commandChain.unsetBold();
    if (copiedFormat.italic) commandChain.setItalic();
    else commandChain.unsetItalic();
    if (copiedFormat.underline) commandChain.setUnderline();
    else commandChain.unsetUnderline();

    commandChain.unsetMark("textStyle");
    const copiedTextStyle = Object.fromEntries(
      Object.entries(copiedFormat.textStyle).filter(([, value]) => value !== null && value !== undefined && value !== "")
    );
    if (Object.keys(copiedTextStyle).length > 0) {
      commandChain.setMark("textStyle", copiedTextStyle);
    }

    let formatChanged = false;
    commandChain.command(({ tr }) => {
      formatChanged = !tr.doc.eq(editor.state.doc) || !markSetsEqual(tr.storedMarks, editor.state.storedMarks);
      if (!formatChanged) tr.setMeta("preventDispatch", true);
      return true;
    });
    commandChain.run();
    if (formatChanged) editor.view.dispatch(closeHistory(editor.state.tr));
    setCopiedFormat(null);
    setFormatStatus(formatChanged ? "Format applied." : "Format already matches.");
  };

  const openLinkEditor = () => {
    if (showLinkEditor) {
      closeLinkEditor();
      return;
    }
    if (!editor) return;
    const savedSelection = selectionForActiveEditor();
    if (!savedSelection) return;
    const sourceRange = selectionAnchorRange(savedSelection, editor.state.doc.content.size);
    const currentHref = String(linkAttrsAtSelectionStart(editor, sourceRange).href ?? "");
    const useExistingLinkRange =
      Boolean(currentHref) &&
      (savedSelection.from === savedSelection.to || savedSelection.selection instanceof AllSelection);
    const linkRange = useExistingLinkRange ? linkRangeAtSelectionStart(editor, sourceRange) : null;
    const { from, to } = linkRange ?? savedSelection;
    linkSelectionRef.current = { from, to, doc: editor.state.doc, contextKey: activeEditorContextKey };
    setLinkHref(currentHref);
    setLinkCanApply(true);
    setLinkCanRemove(Boolean(currentHref));
    setLinkError("");
    closeFindReplace();
    setShowLinkEditor(true);
  };

  const linkSelectionIsValid = () => {
    if (!editor || !linkSelectionRef.current) return false;
    const { from, to } = linkSelectionRef.current;
    return (
      linkSelectionRef.current.doc === editor.state.doc &&
      linkSelectionRef.current.contextKey === activeEditorContextKey &&
      from >= 0 &&
      to >= from &&
      to <= editor.state.doc.content.size
    );
  };

  const applyLink = () => {
    if (!editor || !linkSelectionRef.current || !trimmedLinkHref || !linkCanApply) return;
    if (!linkSelectionIsValid()) {
      setLinkCanApply(false);
      setLinkCanRemove(false);
      setLinkError("Select body text again before applying a link.");
      return;
    }
    if (isUnsafeLinkHref) {
      setLinkError("Use http, https, mailto, tel, or an anchor link.");
      return;
    }
    const { from, to } = linkSelectionRef.current;
    editor.view.dispatch(closeHistory(editor.state.tr));
    const commandChain = editor.chain().focus().setTextSelection({ from, to });
    let changed = false;
    if (from === to && !linkCanRemove) {
      const linkMark = editor.schema.marks.link;
      const textNode = linkMark
        ? editor.schema.text(trimmedLinkHref, [linkMark.create({ href: trimmedLinkHref })])
        : editor.schema.text(trimmedLinkHref);
      const transaction = editor.state.tr.replaceWith(from, to, textNode);
      const afterInsertedLink = Math.min(from + trimmedLinkHref.length, transaction.doc.content.size);
      transaction.setSelection(TextSelection.create(transaction.doc, afterInsertedLink));
      if (linkMark) transaction.removeStoredMark(linkMark);
      transaction.setStoredMarks([]);
      editor.view.dispatch(transaction);
      editor.view.focus();
      changed = true;
    } else {
      if (linkCanRemove) commandChain.extendMarkRange("link");
      changed = commandChain.setLink({ href: trimmedLinkHref }).run();
    }
    if (changed) editor.view.dispatch(closeHistory(editor.state.tr));
    closeLinkEditor();
  };

  const removeLink = () => {
    if (!editor || !linkSelectionRef.current) return;
    if (!linkSelectionIsValid()) {
      setLinkCanApply(false);
      setLinkCanRemove(false);
      setLinkError("Select body text again before editing a link.");
      return;
    }
    const { from, to } = linkSelectionRef.current;
    editor.chain().focus().setTextSelection({ from, to }).extendMarkRange("link").unsetLink().run();
    closeLinkEditor();
  };

  const handleLinkInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      applyLink();
    }
  };

  const handleLinkEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    closeLinkEditorAndFocusEditor();
  };

  return (
    <div className="toolbar-wrapper">
      <div className="toolbar-row" aria-label="Document toolbar">
        <div className="toolbar-group" aria-label="History">
          <button
            className="toolbar-icon-button"
            type="button"
            title="Undo"
            aria-label="Undo"
            disabled={!canUndoEditor && !canUndoBook}
            onClick={() => {
              if (editor?.can().undo()) {
                editor.commands.undo();
                clearStoredLinkAtCursor();
                editor.view.focus();
                return;
              }
              undoBook();
            }}
          >
            <Icon name="undo" />
          </button>
          <button
            className="toolbar-icon-button"
            type="button"
            title="Redo"
            aria-label="Redo"
            disabled={!canRedoEditor && !canRedoBook}
            onClick={() => {
              if (editor?.can().redo()) {
                editor.commands.redo();
                clearStoredLinkAtCursor();
                editor.view.focus();
                return;
              }
              redoBook();
            }}
          >
            <Icon name="redo" />
          </button>
          <button
            className={`toolbar-icon-button ${showFindReplace ? "active" : ""}`}
            type="button"
            title={`Find and replace (${isMacOS() ? "Command+F" : "Ctrl+F"})`}
            aria-label="Find and replace"
            disabled={disabled}
            onClick={toggleFindReplace}
          >
            <Icon name="search" />
          </button>
        </div>
      <div className="toolbar-group" aria-label="Typography">
        <select
          aria-label="Paragraph style"
          disabled={paragraphStyleDisabled}
          value={
            toolbarState?.headingLevel === 1
              ? "h1"
              : toolbarState?.headingLevel === 2
                ? "h2"
                : toolbarState?.headingLevel === 3
                  ? "h3"
                  : toolbarState?.headingLevel === 4
                    ? "h4"
                    : "body"
          }
          onChange={(event) => {
            setParagraphStyle(event.currentTarget.value as ParagraphStyle);
          }}
        >
          <option value="body">Body</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="h4">Heading 4</option>
        </select>
        <select
          aria-label="Font family"
          disabled={textToolsDisabled}
          value={currentFontFamily}
          onChange={(event) => runChainCommandAndCloseHistory("setMark", "textStyle", { fontFamily: event.currentTarget.value })}
        >
          {visibleFontFamilyOptions.map((fontFamily) => (
            <option value={fontFamily} key={fontFamily}>
              {fontFamily}
            </option>
          ))}
        </select>
        <button
          type="button"
          title="Decrease font size"
          aria-label="Smaller text"
          disabled={textToolsDisabled || !smallerFontSize}
          className="toolbar-icon-button toolbar-step-button"
          onClick={() => {
            if (smallerFontSize) runChainCommandAndCloseHistory("setFontSize", smallerFontSize);
          }}
        >
          <span aria-hidden="true">-</span>
        </button>
        <select
          aria-label="Font size"
          disabled={textToolsDisabled}
          value={currentFontSize}
          onChange={(event) => runChainCommandAndCloseHistory("setFontSize", event.currentTarget.value)}
        >
          {visibleFontSizeOptions.map((size) => (
            <option value={size} key={size}>
              {size.replace("pt", "")}
            </option>
          ))}
        </select>
        <button
          type="button"
          title="Increase font size"
          aria-label="Larger text"
          disabled={textToolsDisabled || !largerFontSize}
          className="toolbar-icon-button toolbar-step-button"
          onClick={() => {
            if (largerFontSize) runChainCommandAndCloseHistory("setFontSize", largerFontSize);
          }}
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
      <div className="toolbar-group" aria-label="Inline formatting">
        <button
          type="button"
          title="Bold"
          aria-label="Bold"
          disabled={textToolsDisabled}
          className={`toolbar-icon-button ${buttonClass(toolbarState?.bold ?? false)}`}
          onClick={() => toggleInlineMark("bold", toolbarState?.bold ?? false)}
        >
          <span className="toolbar-glyph">B</span>
        </button>
        <button
          type="button"
          title="Italic"
          aria-label="Italic"
          disabled={textToolsDisabled}
          className={`toolbar-icon-button ${buttonClass(toolbarState?.italic ?? false)}`}
          onClick={() => toggleInlineMark("italic", toolbarState?.italic ?? false)}
        >
          <span className="toolbar-glyph italic">I</span>
        </button>
        <button
          type="button"
          title="Underline"
          aria-label="Underline"
          disabled={textToolsDisabled}
          className={`toolbar-icon-button ${buttonClass(toolbarState?.underline ?? false)}`}
          onClick={() => toggleInlineMark("underline", toolbarState?.underline ?? false)}
        >
          <span className="toolbar-glyph underline">U</span>
        </button>
        <label className="toolbar-color-control" title="Text color">
          <span>A</span>
          <input
            type="color"
            aria-label="Text color"
            disabled={textToolsDisabled}
            value={currentTextColor}
            onChange={(event) => runChainCommandAndCloseHistory("setTextColor", event.currentTarget.value)}
          />
        </label>
        <label className="toolbar-color-control" title="Highlight color">
          <span className="toolbar-highlight-glyph">A</span>
          <input
            type="color"
            aria-label="Highlight color"
            disabled={textToolsDisabled}
            value={currentHighlightColor}
            onChange={(event) => runChainCommandAndCloseHistory("setHighlightColor", event.currentTarget.value)}
          />
        </label>
        <button
          type="button"
          title={copiedFormat ? "Apply copied format" : "Copy format"}
          aria-label="Format painter"
          disabled={formatPainterDisabled}
          className={`toolbar-icon-button ${copiedFormat ? "active" : ""}`}
          onClick={applyCopiedFormat}
        >
          <Icon name="formatPainter" />
        </button>
      </div>
      <div className="toolbar-group" aria-label="Paragraph tools">
        <button
          className={`toolbar-icon-button ${buttonClass(currentTextAlign === "left")}`}
          type="button"
          title="Align left"
          aria-label="Align left"
          disabled={textToolsDisabled}
          onClick={() => setTextAlign("left")}
        >
          <Icon name="alignLeft" />
        </button>
        <button
          className={`toolbar-icon-button ${buttonClass(currentTextAlign === "center")}`}
          type="button"
          title="Align center"
          aria-label="Align center"
          disabled={textToolsDisabled}
          onClick={() => setTextAlign("center")}
        >
          <Icon name="alignCenter" />
        </button>
        <button
          className={`toolbar-icon-button ${buttonClass(currentTextAlign === "right")}`}
          type="button"
          title="Align right"
          aria-label="Align right"
          disabled={textToolsDisabled}
          onClick={() => setTextAlign("right")}
        >
          <Icon name="alignRight" />
        </button>
        <select aria-label="Line spacing" disabled={textToolsDisabled} value={currentLineSpacing} onChange={(event) => setLineHeight(event.currentTarget.value)}>
          {visibleLineSpacingOptions.map((option) => (
            <option value={option.value} key={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <button
          className={`toolbar-icon-button ${buttonClass(toolbarState?.orderedList ?? false)}`}
          type="button"
          title="Ordered list"
          aria-label="Ordered list"
          disabled={listToggleDisabled}
          onClick={() => toggleList("orderedList", "toggleOrderedList", toolbarState?.orderedList ?? false)}
        >
          <Icon name="orderedList" />
        </button>
        <button
          className={`toolbar-icon-button ${buttonClass(toolbarState?.bulletList ?? false)}`}
          type="button"
          title="Unordered list"
          aria-label="Unordered list"
          disabled={listToggleDisabled}
          onClick={() => toggleList("bulletList", "toggleBulletList", toolbarState?.bulletList ?? false)}
        >
          <Icon name="bulletList" />
        </button>
        <button
          className={`toolbar-icon-button ${buttonClass(toolbarState?.blockquote ?? false)}`}
          type="button"
          title="Block quote"
          aria-label="Block quote"
          disabled={blockquoteToggleDisabled}
          onClick={() => toggleBlockquote(toolbarState?.blockquote ?? false)}
        >
          <Icon name="quote" />
        </button>
        <button
          className="toolbar-icon-button"
          type="button"
          title="Outdent"
          aria-label="Outdent"
          disabled={textToolsDisabled || !toolbarState?.canOutdent}
          onClick={() => changeIndent("outdent")}
        >
          <Icon name="outdent" />
        </button>
        <button
          className="toolbar-icon-button"
          type="button"
          title="Indent"
          aria-label="Indent"
          disabled={textToolsDisabled || !toolbarState?.canIndent}
          onClick={() => changeIndent("indent")}
        >
          <Icon name="indent" />
        </button>
      </div>
      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept={supportedImageAccept}
        onChange={(event) => {
          pendingImageSelectionRef.current = false;
          clearImageCancelFocusListener();
          const file = event.currentTarget.files?.[0];
          imageFileSelectedRef.current = Boolean(file);
          if (file) insertImage(file);
          else {
            imageSelectionRef.current = null;
            setImageStatus("No image selected.");
          }
          event.currentTarget.value = "";
        }}
      />
      <div className="toolbar-group" aria-label="Insert tools">
        <button
          className={`toolbar-icon-button ${buttonClass(toolbarState?.image ?? false)}`}
          type="button"
          title="Insert image"
          aria-label="Insert image"
          disabled={blockInsertDisabled}
          onClick={beginImageSelection}
        >
          <Icon name="image" />
        </button>
        <button
          className={`toolbar-icon-button ${buttonClass(toolbarState?.table ?? false)}`}
          type="button"
          title="Insert table"
          aria-label="Insert table"
          disabled={blockInsertDisabled}
          onClick={() => runBlockInsertCommandAndCloseHistory("insertTable", { rows: 3, cols: 3, withHeaderRow: false })}
        >
          <Icon name="table" />
        </button>
        <button className={`toolbar-icon-button ${buttonClass(toolbarState?.pageBreak ?? false)}`} type="button" title="Page break" aria-label="Page break" disabled={blockInsertDisabled} onClick={() => runBlockInsertCommandAndCloseHistory("setPageBreak")}>
          <Icon name="pageBreak" />
        </button>
        <button className={`toolbar-icon-button ${buttonClass(toolbarState?.footnoteReference ?? false)}`} type="button" title="Insert footnote" aria-label="Insert footnote" disabled={footnoteInsertDisabled} onClick={insertFootnoteAtSelectionEnd}>
          <Icon name="footnote" />
        </button>
        <button
          className={`toolbar-icon-button ${buttonClass((toolbarState?.link ?? false) || showLinkEditor)}`}
          type="button"
          title="Insert link"
          aria-label="Insert link"
          disabled={textToolsDisabled}
          onClick={openLinkEditor}
        >
          <Icon name="link" />
        </button>
        <button className={`toolbar-icon-button toolbar-text-button ${buttonClass(toolbarState?.sceneBreak ?? false)}`} type="button" title="Insert scene break" aria-label="Insert scene break" disabled={blockInsertDisabled} onClick={() => runBlockInsertCommandAndCloseHistory("setSceneBreak")}>
          <Icon name="sceneBreak" />
          <span>Scene</span>
        </button>
        <div
          className="toolbar-split-control"
          ref={ornamentPickerRef}
          onKeyDown={(event) => {
            if (event.key === "Escape" && showOrnamentPicker) {
              event.preventDefault();
              event.stopPropagation();
              setShowOrnamentPicker(false);
            }
          }}
        >
          <button className={`toolbar-icon-button toolbar-text-button ${buttonClass(toolbarState?.ornamentalBreak ?? false)}`} type="button" title={`Insert ornamental break (${lastOrnament})`} aria-label="Insert ornamental break" disabled={blockInsertDisabled} onClick={() => runBlockInsertCommandAndCloseHistory("setOrnamentalBreak", lastOrnament)}>
            <Icon name="ornamentalBreak" />
            <span>Ornament</span>
          </button>
          <button
            className={`toolbar-split-toggle ${showOrnamentPicker ? "active" : ""}`}
            type="button"
            title="Choose ornament style"
            aria-label="Choose ornament style"
            aria-haspopup="menu"
            aria-expanded={showOrnamentPicker}
            disabled={blockInsertDisabled && !toolbarState?.ornamentalBreak}
            onClick={() => setShowOrnamentPicker((open) => !open)}
          >
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 4.5 6 7.5l3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {showOrnamentPicker ? (
            <div
              className="ornament-picker"
              role="menu"
              aria-label="Ornament styles"
            >
              <div className="ornament-picker-title">{toolbarState?.ornamentalBreak ? "Change ornament style" : "Ornament style"}</div>
              <div className="ornament-picker-grid">
                {ornamentPresets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    role="menuitem"
                    title={preset.label}
                    aria-label={`Insert ${preset.label} ornament`}
                    className={preset.ornament === lastOrnament ? "selected" : ""}
                    onClick={() => {
                      setLastOrnament(preset.ornament);
                      setShowOrnamentPicker(false);
                      if (toolbarState?.ornamentalBreak && editor) {
                        // A selected ornament gets restyled in place instead of inserting a second one.
                        closeEditorHistory();
                        editor.chain().focus(undefined, { scrollIntoView: false }).updateAttributes("ornamentalBreak", { ornament: preset.ornament }).run();
                        closeEditorHistory();
                        return;
                      }
                      runBlockInsertCommandAndCloseHistory("setOrnamentalBreak", preset.ornament);
                    }}
                  >
                    {preset.ornament}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
        <button className={`toolbar-icon-button toolbar-text-button ${buttonClass(toolbarState?.verse ?? false)}`} type="button" title="Insert poem block" aria-label="Insert poem block" disabled={blockInsertDisabled} onClick={() => runBlockInsertCommandAndCloseHistory("setVerseBlock")}>
          <Icon name="poem" />
          <span>Poem</span>
        </button>
        <button className={`toolbar-icon-button toolbar-text-button ${buttonClass(toolbarState?.writtenNote ?? false)}`} type="button" title="Insert written note" aria-label="Insert written note" disabled={blockInsertDisabled} onClick={() => runBlockInsertCommandAndCloseHistory("setWrittenNote")}>
          <Icon name="note" />
          <span>Note</span>
        </button>
        <button className={`toolbar-icon-button toolbar-text-button ${buttonClass(toolbarState?.textMessage ?? false)}`} type="button" title="Insert text message block" aria-label="Insert text message block" disabled={blockInsertDisabled} onClick={() => runBlockInsertCommandAndCloseHistory("setTextMessage")}>
          <Icon name="textMessage" />
          <span>Text</span>
        </button>
        <button className={`toolbar-icon-button toolbar-text-button ${buttonClass(toolbarState?.horizontalRule ?? false)}`} type="button" title="Insert divider line" aria-label="Divider" disabled={blockInsertDisabled} onClick={() => runBlockInsertCommandAndCloseHistory("setHorizontalRule")}>
          <Icon name="rule" />
          <span>Divider</span>
        </button>
        <span className="toolbar-divider" aria-hidden="true" />
        <button
          className="toolbar-icon-button toolbar-text-button"
          type="button"
          title="Clear formatting"
          aria-label="Clear formatting"
          disabled={clearFormattingDisabled}
          onClick={clearFormatting}
        >
          <Icon name="clear" />
          <span>Clear</span>
        </button>
      </div>
    </div>
    {imageStatus ? (
      <p className="toolbar-status" role="status">
        {imageStatus}
      </p>
    ) : null}
    {formatStatus ? (
      <p className="toolbar-status" role="status">
        {formatStatus}
      </p>
    ) : null}
    {showObjectProperties && showImageProperties && toolbarState?.image ? (
      <div className="object-properties-popover" role="dialog" aria-label="Image properties" onKeyDown={handleImagePropertiesKeyDown}>
        <label>
          <span>Alt text</span>
          <input
            aria-label="Image alt text"
            autoFocus
            value={toolbarState.imageAlt ?? ""}
            onChange={(event) => updateSelectedImage({ alt: event.currentTarget.value })}
            onKeyDown={handleImageTextInputKeyDown}
            onBlur={closeEditorHistory}
          />
        </label>
        <label>
          <span>Caption</span>
          <input
            aria-label="Image caption"
            value={toolbarState.imageCaption ?? ""}
            onChange={(event) => updateSelectedImage({ caption: event.currentTarget.value || null })}
            onKeyDown={handleImageTextInputKeyDown}
            onBlur={closeEditorHistory}
          />
        </label>
        <label>
          <span>Width</span>
          <select
            aria-label="Image display width"
            value={toolbarState.imageDisplayWidth ?? ""}
            onChange={(event) => updateSelectedImageAndCloseHistory({ displayWidth: event.currentTarget.value || null })}
          >
            <option value="">Default</option>
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="full">Full</option>
          </select>
        </label>
        <button type="button" aria-label="Delete image" onClick={deleteSelectedImageAndCloseHistory}>
          Delete image
        </button>
      </div>
    ) : null}
    {showObjectProperties && toolbarState?.table ? (
      <div className="object-properties-popover" role="group" aria-label="Table tools">
        <button type="button" aria-label="Add row before" disabled={!toolbarState.canAddRowBefore} onClick={() => runTableCommandAndCloseHistory("addRowBefore")}>
          Row before
        </button>
        <button type="button" aria-label="Add row after" disabled={!toolbarState.canAddRowAfter} onClick={() => runTableCommandAndCloseHistory("addRowAfter")}>
          Row after
        </button>
        <button type="button" aria-label="Delete row" disabled={!toolbarState.canDeleteRow} onClick={() => runTableCommandAndCloseHistory("deleteRow")}>
          Delete row
        </button>
        <button type="button" aria-label="Add column before" disabled={!toolbarState.canAddColumnBefore} onClick={() => runTableCommandAndCloseHistory("addColumnBefore")}>
          Column before
        </button>
        <button type="button" aria-label="Add column after" disabled={!toolbarState.canAddColumnAfter} onClick={() => runTableCommandAndCloseHistory("addColumnAfter")}>
          Column after
        </button>
        <button type="button" aria-label="Delete column" disabled={!toolbarState.canDeleteColumn} onClick={() => runTableCommandAndCloseHistory("deleteColumn")}>
          Delete column
        </button>
        <button type="button" aria-label="Toggle header row" disabled={!toolbarState.canToggleHeaderRow} onClick={() => runTableCommandAndCloseHistory("toggleHeaderRow")}>
          Header row
        </button>
        <button type="button" aria-label="Delete table" disabled={!toolbarState.canDeleteTable} onClick={() => runTableCommandAndCloseHistory("deleteTable")}>
          Delete table
        </button>
      </div>
    ) : null}
    {showLinkEditor ? (
      <div
        ref={linkEditorRef}
        className="link-editor-popover"
        role="dialog"
        aria-label="Link editor"
        onKeyDown={handleLinkEditorKeyDown}
      >
        <div className="link-editor-field">
          <label className="find-replace-label" htmlFor="toolbar-link-url">
            Link URL
          </label>
          <input
            ref={linkInputRef}
            id="toolbar-link-url"
            aria-label="Link URL"
            className="toolbar-text-input"
            placeholder="https://example.com"
            value={linkHref}
            onChange={(event) => {
              setLinkHref(event.currentTarget.value);
              setLinkError("");
            }}
            onKeyDown={handleLinkInputKeyDown}
            aria-invalid={Boolean(linkValidationMessage)}
            aria-describedby={linkValidationMessage ? "toolbar-link-error" : undefined}
          />
        </div>
        {linkValidationMessage ? (
          <p className="link-editor-error" id="toolbar-link-error">
            {linkValidationMessage}
          </p>
        ) : null}
        <div className="link-editor-actions">
          <button className="find-replace-action-btn" type="button" aria-label="Apply link" disabled={!trimmedLinkHref || !linkCanApply || isUnsafeLinkHref} onClick={applyLink}>
            Apply link
          </button>
          <button className="find-replace-action-btn secondary" type="button" aria-label="Remove link" disabled={!linkCanRemove} onClick={removeLink}>
            Remove link
          </button>
          <button className="find-replace-close-btn" type="button" title="Close link editor" aria-label="Close link editor" onClick={closeLinkEditorAndFocusEditor}>
            &times;
          </button>
        </div>
      </div>
    ) : null}
    <div
      className={`find-replace-popover ${showFindReplace ? "visible" : "hidden"}`}
      aria-hidden={!showFindReplace}
      onKeyDown={handleFindReplaceKeyDown}
    >
        <div className="find-replace-row">
          <div className="find-replace-field">
            <span className="find-replace-label">Find</span>
            <input
              ref={findInputRef}
              aria-label="Find text"
              className="toolbar-text-input"
              placeholder="Search term..."
              value={findQuery}
              onChange={(event) => updateFindQuery(event.currentTarget.value)}
              onKeyDown={handleInputKeyDown}
            />
          </div>
          <div className="find-replace-buttons">
            <button
              className="toolbar-icon-button"
              type="button"
              title="Find previous"
              aria-label="Find previous"
              disabled={disabled || !findQuery}
              onClick={(event) => {
                findPrevious();
                event.currentTarget.focus();
              }}
            >
              <Icon name="findPrevious" />
            </button>
            <button
              className="toolbar-icon-button"
              type="button"
              title="Find next"
              aria-label="Find next"
              disabled={disabled || !findQuery}
              onClick={(event) => {
                findNext();
                event.currentTarget.focus();
              }}
            >
              <Icon name="findNext" />
            </button>
          </div>
        </div>
        <div className="find-replace-row">
          <div className="find-replace-field">
            <span className="find-replace-label">Replace</span>
            <input
              aria-label="Replace text"
              className="toolbar-text-input"
              placeholder="Replace with..."
              value={replaceQuery}
              onChange={(event) => updateReplaceQuery(event.currentTarget.value)}
            />
          </div>
          <button
            className="find-replace-action-btn"
            type="button"
            title="Replace all"
            aria-label="Replace all"
            disabled={disabled || !findQuery}
            onClick={replaceAll}
          >
            Replace All
          </button>
        </div>
        {findStatus ? (
          <p className="find-replace-status" role="status">
            {findStatus}
          </p>
        ) : null}
        <button
          className="find-replace-close-btn"
          type="button"
          title="Close search"
          aria-label="Close search"
          onClick={closeFindReplaceAndFocusEditor}
        >
          &times;
        </button>
      </div>
    </div>
  );
}
