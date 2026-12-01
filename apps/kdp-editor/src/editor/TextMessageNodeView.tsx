import { useRef, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import { isMacOS } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import type { TextMessageDirection, TextMessageEntry } from "../domain/types";
import { useOptionalEditorBridge } from "./EditorBridge";

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function normalizedEntries(value: unknown): TextMessageEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is Partial<TextMessageEntry> => Boolean(entry && typeof entry === "object"))
    .map((record, index) => {
      return {
        id: typeof record.id === "string" && record.id ? record.id : id("msg"),
        sender: typeof record.sender === "string" ? record.sender : index === 0 ? "A" : "B",
        direction: record.direction === "outgoing" ? "outgoing" : "incoming",
        text: typeof record.text === "string" ? record.text : ""
      };
    });
}

export function TextMessageNodeView({ editor, node, updateAttributes, selected }: NodeViewProps) {
  const editorBridge = useOptionalEditorBridge();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const entries = normalizedEntries(node.attrs.entries);
  const disconnectToolbar = () => editorBridge?.setEditor(null);
  const reconnectToolbar = () => editorBridge?.setEditor(editor);
  const closeCurrentHistory = () => editor.view.dispatch(closeHistory(editor.state.tr));
  const disconnectToolbarFromButton = (event: MouseEvent<HTMLButtonElement> | FocusEvent<HTMLButtonElement>) => {
    event.currentTarget.focus();
    disconnectToolbar();
  };
  const handleButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const macOS = isMacOS();
    const platformMod = macOS ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!platformMod || event.altKey || event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    const shouldUndo = key === "z" && !event.shiftKey;
    const shouldRedo = (key === "z" && event.shiftKey) || (!macOS && key === "y" && !event.shiftKey);
    if (shouldUndo && editor.can().undo()) {
      event.preventDefault();
      editor.commands.undo();
      editor.view.focus();
      return;
    }
    if (shouldRedo && editor.can().redo()) {
      event.preventDefault();
      editor.commands.redo();
      editor.view.focus();
    }
  };
  const handleFieldKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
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

  const updateEntry = (entryId: string, patch: Partial<TextMessageEntry>, options?: { closeHistory?: boolean }) => {
    const currentEntry = entries.find((entry) => entry.id === entryId);
    const changed = currentEntry
      ? Object.entries(patch).some(([key, value]) => currentEntry[key as keyof TextMessageEntry] !== value)
      : false;
    if (!changed) return;

    if (options?.closeHistory) closeCurrentHistory();
    updateAttributes({
      entries: entries.map((entry) => (entry.id === entryId ? { ...entry, ...patch } : entry))
    });
    if (options?.closeHistory) closeCurrentHistory();
  };

  const addEntry = () => {
    const lastEntry = entries.at(-1);
    closeCurrentHistory();
    updateAttributes({
      entries: [
        ...entries,
        {
          id: id("msg"),
          sender: lastEntry?.sender === "A" ? "B" : "A",
          direction: lastEntry?.direction === "incoming" ? "outgoing" : "incoming",
          text: ""
        }
      ]
    });
    closeCurrentHistory();
  };

  const removeEntry = (entryId: string) => {
    if (entries.length <= 1) return;
    closeCurrentHistory();
    updateAttributes({ entries: entries.filter((entry) => entry.id !== entryId) });
    closeCurrentHistory();
    window.requestAnimationFrame(() => {
      wrapperRef.current?.querySelector<HTMLButtonElement>('button[aria-label="Add message"]')?.focus();
    });
  };

  return (
    <NodeViewWrapper ref={wrapperRef} className={`text-message-node ${selected ? "is-selected" : ""}`} data-type="text-message">
      <div className="text-message-node-toolbar">
        <strong>Text Message</strong>
        <button type="button" aria-label="Add message" {...nodeButtonProps} onClick={addEntry}>
          Add message
        </button>
      </div>
      <div className="text-message-node-body">
        {entries.map((entry, index) => (
          <div className={`text-message-node-row ${entry.direction}`} data-entry-id={entry.id} key={entry.id}>
            <div className="text-message-node-row-controls">
              <input
                aria-label={`Message ${index + 1} sender`}
                value={entry.sender}
                {...nodeFieldProps}
                onChange={(event) => updateEntry(entry.id, { sender: event.currentTarget.value })}
              />
              <div className="text-message-direction-controls" aria-label={`Message ${index + 1} direction`}>
                <button
                  type="button"
                  aria-label={`Set message ${index + 1} incoming`}
                  aria-pressed={entry.direction === "incoming"}
                  {...nodeButtonProps}
                  onClick={() => updateEntry(entry.id, { direction: "incoming" as TextMessageDirection }, { closeHistory: true })}
                >
                  In
                </button>
                <button
                  type="button"
                  aria-label={`Set message ${index + 1} outgoing`}
                  aria-pressed={entry.direction === "outgoing"}
                  {...nodeButtonProps}
                  onClick={() => updateEntry(entry.id, { direction: "outgoing" as TextMessageDirection }, { closeHistory: true })}
                >
                  Out
                </button>
              </div>
              <button
                type="button"
                aria-label={`Remove message ${index + 1}`}
                disabled={entries.length <= 1}
                {...nodeButtonProps}
                onClick={() => removeEntry(entry.id)}
              >
                Remove
              </button>
            </div>
            <textarea
              aria-label={`Message ${index + 1} text`}
              value={entry.text}
              rows={2}
              {...nodeFieldProps}
              onChange={(event) => updateEntry(entry.id, { text: event.currentTarget.value })}
            />
          </div>
        ))}
      </div>
    </NodeViewWrapper>
  );
}
