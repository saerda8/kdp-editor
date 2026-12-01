import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { TextMessageEntry } from "../domain/types";

interface TextRangeMatch {
  from: number;
  to: number;
  kind: "text";
}

interface AttributeMatch {
  from: number;
  to: number;
  kind: "attribute";
  field: "footnoteNoteText" | "imageAlt" | "imageCaption" | "textMessageEntrySender" | "textMessageEntryText";
  matchFrom: number;
  matchTo: number;
  entryIndex?: number;
}

type TextMatch = TextRangeMatch | AttributeMatch;

const lastSelectedMatch = new WeakMap<Editor, { query: string; key: string }>();

function foldStringWithOffsets(value: string): { value: string; starts: number[]; ends: number[] } {
  const foldedValue = value.toLowerCase();
  const starts: number[] = [];
  const ends: number[] = [];
  let originalOffset = 0;

  for (const character of value) {
    const foldedCharacter = character.toLowerCase();
    const characterEnd = originalOffset + character.length;
    for (let index = 0; index < foldedCharacter.length; index += 1) {
      starts.push(originalOffset);
      ends.push(characterEnd);
    }
    originalOffset = characterEnd;
  }

  return { value: foldedValue, starts, ends };
}

function searchNeedle(query: string): string {
  return query.toLowerCase();
}

function collectStringMatches(text: string, needle: string): Array<{ from: number; to: number }> {
  const folded = foldStringWithOffsets(text);
  const matches: Array<{ from: number; to: number }> = [];
  let index = folded.value.indexOf(needle);
  while (index >= 0) {
    const from = folded.starts[index];
    const to = folded.ends[index + needle.length - 1];
    if (from !== undefined && to !== undefined) matches.push({ from, to });
    index = folded.value.indexOf(needle, index + needle.length);
  }
  return matches;
}

function collectTextSegmentMatches(text: string, positions: number[], needle: string): TextRangeMatch[] {
  return collectStringMatches(text, needle).flatMap((match) => {
    const from = positions[match.from];
    const lastPosition = positions[match.to - 1];
    return from !== undefined && lastPosition !== undefined ? [{ from, to: lastPosition + 1, kind: "text" as const }] : [];
  });
}

function textMessageEntries(node: ProseMirrorNode): TextMessageEntry[] {
  return Array.isArray(node.attrs.entries)
    ? node.attrs.entries.filter((entry): entry is TextMessageEntry => Boolean(entry && typeof entry === "object"))
    : [];
}

function collectAttributeMatches(node: ProseMirrorNode, position: number, needle: string): AttributeMatch[] {
  if (node.type.name === "footnoteReference") {
    const noteText = typeof node.attrs.noteText === "string" ? node.attrs.noteText : "";
    return collectStringMatches(noteText, needle).map((match) => ({
      from: position,
      to: position + node.nodeSize,
      kind: "attribute",
      field: "footnoteNoteText",
      matchFrom: match.from,
      matchTo: match.to
    }));
  }

  if (node.type.name === "image") {
    const matches: AttributeMatch[] = [];
    const alt = typeof node.attrs.alt === "string" ? node.attrs.alt : "";
    collectStringMatches(alt, needle).forEach((match) => {
      matches.push({
        from: position,
        to: position + node.nodeSize,
        kind: "attribute",
        field: "imageAlt",
        matchFrom: match.from,
        matchTo: match.to
      });
    });
    const caption = typeof node.attrs.caption === "string" ? node.attrs.caption : "";
    collectStringMatches(caption, needle).forEach((match) => {
      matches.push({
        from: position,
        to: position + node.nodeSize,
        kind: "attribute",
        field: "imageCaption",
        matchFrom: match.from,
        matchTo: match.to
      });
    });
    return matches;
  }

  if (node.type.name !== "textMessage") return [];

  const matches: AttributeMatch[] = [];
  textMessageEntries(node).forEach((entry, entryIndex) => {
    if (!entry) return;
    const sender = typeof entry.sender === "string" ? entry.sender : "";
    const text = typeof entry.text === "string" ? entry.text : "";
    collectStringMatches(sender, needle).forEach((match) => {
      matches.push({
        from: position,
        to: position + node.nodeSize,
        kind: "attribute",
        field: "textMessageEntrySender",
        entryIndex,
        matchFrom: match.from,
        matchTo: match.to
      });
    });
    collectStringMatches(text, needle).forEach((match) => {
      matches.push({
        from: position,
        to: position + node.nodeSize,
        kind: "attribute",
        field: "textMessageEntryText",
        entryIndex,
        matchFrom: match.from,
        matchTo: match.to
      });
    });
  });
  return matches;
}

function collectMatches(editor: Editor, query: string): TextMatch[] {
  const needle = searchNeedle(query);
  if (!needle) return [];

  const matches: TextMatch[] = [];
  editor.state.doc.descendants((node, position) => {
    matches.push(...collectAttributeMatches(node, position, needle));

    if (!node.isTextblock) return true;

    let blockText = "";
    const positions: number[] = [];
    const flushSegment = () => {
      if (!blockText) return;
      matches.push(...collectTextSegmentMatches(blockText, positions, needle));
      blockText = "";
      positions.length = 0;
    };

    node.descendants((child, childPosition) => {
      if (!child.isText || !child.text) {
        flushSegment();
        return false;
      }
      const absolutePosition = position + 1 + childPosition;
      for (let index = 0; index < child.text.length; index += 1) {
        positions.push(absolutePosition + index);
      }
      blockText += child.text;
      return true;
    });

    flushSegment();

    return true;
  });

  return matches;
}

function compareMatches(a: TextMatch, b: TextMatch): number {
  if (a.from !== b.from) return a.from - b.from;
  if (a.to !== b.to) return a.to - b.to;
  if (a.kind === b.kind) return 0;
  return a.kind === "attribute" ? -1 : 1;
}

function collectSortedMatches(editor: Editor, query: string): TextMatch[] {
  return collectMatches(editor, query).sort(compareMatches);
}

function matchKey(match: TextMatch): string {
  if (match.kind === "text") return `text:${match.from}:${match.to}`;
  return [
    "attribute",
    match.from,
    match.to,
    match.field,
    match.entryIndex ?? "",
    match.matchFrom,
    match.matchTo
  ].join(":");
}

function findStoredSelectedMatchIndex(editor: Editor, query: string, matches: TextMatch[]): number {
  const stored = lastSelectedMatch.get(editor);
  const { selection } = editor.state;
  if (!stored || stored.query !== searchNeedle(query)) return -1;
  const index = matches.findIndex((match) => matchKey(match) === stored.key);
  if (index < 0) return -1;
  const match = matches[index];
  if (match.kind === "attribute") {
    return selection instanceof NodeSelection && match.from === selection.from && match.to === selection.to ? index : -1;
  }
  return !(selection instanceof NodeSelection) && match.from === selection.from && match.to === selection.to ? index : -1;
}

function findSelectedAttributeMatchIndex(editor: Editor, matches: TextMatch[], direction: "next" | "previous"): number {
  const { selection } = editor.state;
  if (!(selection instanceof NodeSelection)) return -1;

  const indexes = matches.flatMap((match, index) =>
    match.kind === "attribute" && match.from === selection.from && match.to === selection.to ? [index] : []
  );

  return direction === "next" ? indexes[0] ?? -1 : indexes.at(-1) ?? -1;
}

function matchContainsPartialSelection(match: TextMatch, from: number, to: number): boolean {
  return match.from <= from && match.to >= to && (match.from !== from || match.to !== to);
}

function selectMatch(editor: Editor, query: string, match: TextMatch): boolean {
  const selection =
    match.kind === "text"
      ? TextSelection.create(editor.state.doc, match.from, match.to)
      : NodeSelection.create(editor.state.doc, match.from);
  const transaction = editor.state.tr.setSelection(selection);
  editor.view.dispatch(transaction);
  editor.view.focus();
  lastSelectedMatch.set(editor, { query: searchNeedle(query), key: matchKey(match) });
  return true;
}

function replaceSlice(value: string, from: number, to: number, replacement: string): string {
  return `${value.slice(0, from)}${replacement}${value.slice(to)}`;
}

function applyAttributeReplacement(node: ProseMirrorNode, match: AttributeMatch, replacement: string): Record<string, unknown> {
  if (match.field === "footnoteNoteText") {
    const noteText = typeof node.attrs.noteText === "string" ? node.attrs.noteText : "";
    return {
      ...node.attrs,
      noteText: replaceSlice(noteText, match.matchFrom, match.matchTo, replacement)
    };
  }

  if (match.field === "imageAlt" || match.field === "imageCaption") {
    const key = match.field === "imageAlt" ? "alt" : "caption";
    const value = typeof node.attrs[key] === "string" ? node.attrs[key] : "";
    return {
      ...node.attrs,
      [key]: replaceSlice(value, match.matchFrom, match.matchTo, replacement)
    };
  }

  const entries = textMessageEntries(node).map((entry) => ({ ...entry }));
  const entryIndex = match.entryIndex ?? -1;
  const entry = entries[entryIndex];
  if (!entry) return node.attrs;

  if (match.field === "textMessageEntrySender") {
    entry.sender = replaceSlice(entry.sender, match.matchFrom, match.matchTo, replacement);
  } else {
    entry.text = replaceSlice(entry.text, match.matchFrom, match.matchTo, replacement);
  }

  return { ...node.attrs, entries };
}

export function findNextInEditor(editor: Editor, query: string): boolean {
  const matches = collectSortedMatches(editor, query);
  if (!matches.length) return false;

  const storedIndex = findStoredSelectedMatchIndex(editor, query, matches);
  if (storedIndex >= 0) return selectMatch(editor, query, matches[(storedIndex + 1) % matches.length]);

  const selectedAttributeIndex = findSelectedAttributeMatchIndex(editor, matches, "next");
  if (selectedAttributeIndex >= 0) return selectMatch(editor, query, matches[selectedAttributeIndex]);

  const startAt = editor.state.selection.to;
  if (editor.state.selection.empty) {
    const containing = matches.find((item) => item.from < startAt && item.to > startAt);
    if (containing) return selectMatch(editor, query, containing);
  } else {
    const { from, to } = editor.state.selection;
    const containing = matches.find((item) => matchContainsPartialSelection(item, from, to));
    if (containing) return selectMatch(editor, query, containing);
  }
  const match = matches.find((item) => item.from >= startAt) ?? matches[0];
  return selectMatch(editor, query, match);
}

export function findPreviousInEditor(editor: Editor, query: string): boolean {
  const matches = collectSortedMatches(editor, query);
  if (!matches.length) return false;

  const storedIndex = findStoredSelectedMatchIndex(editor, query, matches);
  if (storedIndex >= 0) return selectMatch(editor, query, matches[(storedIndex - 1 + matches.length) % matches.length]);

  const selectedAttributeIndex = findSelectedAttributeMatchIndex(editor, matches, "previous");
  if (selectedAttributeIndex >= 0) return selectMatch(editor, query, matches[selectedAttributeIndex]);

  const startAt = editor.state.selection.from;
  if (editor.state.selection.empty) {
    const containing = matches
      .filter((item) => item.from < startAt && (item.kind === "attribute" ? item.to >= startAt : item.to > startAt))
      .at(-1);
    if (containing) return selectMatch(editor, query, containing);
    const previous = matches.filter((item) => item.to <= startAt).at(-1);
    return selectMatch(editor, query, previous ?? matches.at(-1)!);
  }
  const { from, to } = editor.state.selection;
  const containing = matches.find((item) => matchContainsPartialSelection(item, from, to));
  if (containing) return selectMatch(editor, query, containing);
  const previous = matches.filter((item) => item.to <= startAt).at(-1);
  return selectMatch(editor, query, previous ?? matches.at(-1)!);
}

export function replaceAllInEditor(editor: Editor, query: string, replacement: string): number {
  const matches = collectSortedMatches(editor, query);
  if (!matches.length) return 0;

  const storedMarks = editor.state.storedMarks;
  let transaction = closeHistory(editor.state.tr.setStoredMarks(null));
  const sortedMatches = [...matches].sort((a, b) => {
    if (a.from !== b.from) return b.from - a.from;
    if (a.kind === "attribute" && b.kind === "attribute") return b.matchFrom - a.matchFrom;
    return 0;
  });

  for (const match of sortedMatches) {
    if (match.kind === "text") {
      transaction = transaction.insertText(replacement, match.from, match.to);
      continue;
    }

    const node = transaction.doc.nodeAt(match.from);
    if (!node) continue;
    transaction = transaction.setNodeMarkup(match.from, undefined, applyAttributeReplacement(node, match, replacement));
  }

  if (!transaction.doc.eq(editor.state.doc)) {
    transaction.setStoredMarks(storedMarks);
    editor.view.dispatch(transaction);
    editor.view.dispatch(closeHistory(editor.state.tr));
  }

  return matches.length;
}
