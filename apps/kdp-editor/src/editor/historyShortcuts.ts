import { isMacOS } from "@tiptap/core";
import type { KeyboardEvent } from "react";

export function historyShortcutAction(event: KeyboardEvent<HTMLElement>): "undo" | "redo" | null {
  if (event.nativeEvent.isComposing) return null;
  const macOS = isMacOS();
  const platformMod = macOS ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!platformMod || event.altKey || event.defaultPrevented) return null;
  const key = event.key.toLowerCase();
  if (key === "z" && !event.shiftKey) return "undo";
  if ((key === "z" && event.shiftKey) || (!macOS && key === "y" && !event.shiftKey)) return "redo";
  return null;
}
