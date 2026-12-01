import { isMacOS } from "@tiptap/core";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection } from "@tiptap/pm/state";
import { useEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent } from "react";
import { useOptionalEditorBridge } from "./EditorBridge";

export function FootnoteReferenceNodeView({ editor, node, updateAttributes, deleteNode, selected, getPos }: NodeViewProps) {
  const editorBridge = useOptionalEditorBridge();
  const [open, setOpen] = useState(false);
  const skipNextClickToggleRef = useRef(false);
  const markerRef = useRef<HTMLButtonElement | null>(null);
  const noteText = String(node.attrs.noteText ?? "");
  const disconnectToolbar = () => editorBridge?.setEditor(null);
  const reconnectToolbar = () => editorBridge?.setEditor(editor);
  const closeCurrentHistory = () => editor.view.dispatch(closeHistory(editor.state.tr));
  const updateNoteText = (value: string) => updateAttributes({ noteText: value });
  const selectionOverlapsReferenceNode = () => {
    if (typeof getPos !== "function") return false;

    let pos: number | undefined;
    try {
      pos = getPos();
    } catch {
      return false;
    }
    if (typeof pos !== "number") return false;

    const { from, to } = editor.state.selection;
    const end = pos + node.nodeSize;
    return to > pos && from < end;
  };
  const toggleReferenceNode = () => {
    if (typeof getPos !== "function") return;

    let pos: number | undefined;
    try {
      pos = getPos();
    } catch {
      return;
    }
    if (typeof pos !== "number") return;

    editor.view.focus();
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)).scrollIntoView());
    setOpen((value) => !value);
  };
  const handleReferenceMouseDown = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    skipNextClickToggleRef.current = true;
    toggleReferenceNode();
  };
  const handleReferenceClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (skipNextClickToggleRef.current) {
      skipNextClickToggleRef.current = false;
      return;
    }
    toggleReferenceNode();
  };
  const disconnectToolbarFromButton = (event: MouseEvent<HTMLButtonElement> | FocusEvent<HTMLButtonElement>) => {
    event.currentTarget.focus();
    disconnectToolbar();
  };
  const closeEditorAndFocusMarker = () => {
    closeCurrentHistory();
    reconnectToolbar();
    setOpen(false);
    window.requestAnimationFrame(() => markerRef.current?.focus());
  };
  const handlePopoverKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closeEditorAndFocusMarker();
  };
  const handleButtonKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const macOS = isMacOS();
    const platformMod = macOS ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!platformMod || event.altKey || event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    const shouldUndo = key === "z" && !event.shiftKey;
    const shouldRedo = (key === "z" && event.shiftKey) || (!macOS && key === "y" && !event.shiftKey);
    if (shouldUndo && editor.can().undo()) {
      event.preventDefault();
      editor.commands.undo();
      reconnectToolbar();
      editor.view.focus();
      return;
    }
    if (shouldRedo && editor.can().redo()) {
      event.preventDefault();
      editor.commands.redo();
      reconnectToolbar();
      editor.view.focus();
    }
  };
  const handleFieldKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    const macOS = isMacOS();
    const platformMod = macOS ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!platformMod || event.altKey || event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    const shouldUndo = key === "z" && !event.shiftKey;
    const shouldRedo = (key === "z" && event.shiftKey) || (!macOS && key === "y" && !event.shiftKey);
    const restoreEditorIfFieldDetached = () => {
      const field = event.currentTarget;
      window.requestAnimationFrame(() => {
        if (field.isConnected || editor.isDestroyed) return;
        reconnectToolbar();
        editor.view.focus();
      });
    };
    if (shouldUndo && editor.can().undo()) {
      event.preventDefault();
      editor.commands.undo();
      restoreEditorIfFieldDetached();
      return;
    }
    if (shouldRedo && editor.can().redo()) {
      event.preventDefault();
      editor.commands.redo();
      restoreEditorIfFieldDetached();
    }
  };
  const nodeButtonProps = {
    "data-toolbar-isolating-control": "true",
    onMouseDown: disconnectToolbarFromButton,
    onFocus: disconnectToolbarFromButton,
    onBlur: reconnectToolbar,
    onKeyDown: handleButtonKeyDown
  };
  const nodeFieldProps = {
    "data-toolbar-isolating-control": "true",
    onKeyDown: handleFieldKeyDown,
    onFocus: () => {
      closeCurrentHistory();
      disconnectToolbar();
    },
    onBlur: () => {
      closeCurrentHistory();
      reconnectToolbar();
    }
  };

  useEffect(() => {
    if (!open || selected || !editor.view.hasFocus()) return;
    if (!selectionOverlapsReferenceNode()) setOpen(false);
  }, [editor, open, selected]);

  useEffect(() => {
    if (!open) return;
    const closeOnExternalFocus = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const footnoteNode = markerRef.current?.closest(".footnote-reference-node");
      if (footnoteNode?.contains(target) || target === editor.view.dom) return;
      setOpen(false);
    };

    document.addEventListener("focusin", closeOnExternalFocus);
    return () => document.removeEventListener("focusin", closeOnExternalFocus);
  }, [editor, open]);

  useEffect(() => {
    if (!open) return;
    const closeOnDetachedEscape = (event: KeyboardEvent) => {
      if (event.isComposing || event.key !== "Escape") return;
      if (event.target !== markerRef.current && event.target !== editor.view.dom) return;
      event.preventDefault();
      event.stopPropagation();
      closeEditorAndFocusMarker();
    };

    document.addEventListener("keydown", closeOnDetachedEscape);
    return () => document.removeEventListener("keydown", closeOnDetachedEscape);
  }, [editor, open]);

  useEffect(() => {
    if (!open) return;

    const closeIfSelectionLeavesNode = () => {
      if (!editor.view.hasFocus()) return;
      if (!selected && !selectionOverlapsReferenceNode()) setOpen(false);
    };

    editor.on("selectionUpdate", closeIfSelectionLeavesNode);
    editor.on("transaction", closeIfSelectionLeavesNode);
    closeIfSelectionLeavesNode();
    return () => {
      editor.off("selectionUpdate", closeIfSelectionLeavesNode);
      editor.off("transaction", closeIfSelectionLeavesNode);
    };
  }, [editor, getPos, node.nodeSize, open, selected]);

  return (
    <NodeViewWrapper as="span" className={`footnote-reference-node ${selected ? "is-selected" : ""}`} contentEditable={false}>
      <button
        type="button"
        className="footnote-reference-marker"
        aria-label="Edit footnote"
        ref={markerRef}
        onMouseDown={handleReferenceMouseDown}
        onClick={handleReferenceClick}
        onKeyDown={handleButtonKeyDown}
      >
        *
      </button>
      {open ? (
        <span className="footnote-popover" onKeyDown={handlePopoverKeyDown}>
          <textarea
            aria-label="Footnote text"
            value={noteText}
            {...nodeFieldProps}
            onChange={(event) => updateNoteText(event.currentTarget.value)}
            rows={3}
          />
          <span className="footnote-popover-actions">
            <button
              type="button"
              {...nodeButtonProps}
              onClick={closeEditorAndFocusMarker}
            >
              Done
            </button>
            <button
              type="button"
              {...nodeButtonProps}
              onClick={() => {
                closeCurrentHistory();
                deleteNode();
                closeCurrentHistory();
                reconnectToolbar();
              }}
            >
              Remove
            </button>
          </span>
        </span>
      ) : null}
    </NodeViewWrapper>
  );
}
