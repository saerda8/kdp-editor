import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/react";

interface EditorBridgeValue {
  editor: Editor | null;
  setEditor: (editor: Editor | null) => void;
  activeBookmarkBlockId: string | null;
  setActiveBookmarkBlockId: (blockId: string | null) => void;
  activeProofBlockId: string | null;
  setActiveProofBlockId: (blockId: string | null) => void;
}

const EditorBridgeContext = createContext<EditorBridgeValue | null>(null);

export function EditorBridgeProvider({ children }: { children: ReactNode }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [activeBookmarkBlockId, setActiveBookmarkBlockId] = useState<string | null>(null);
  const [activeProofBlockId, setActiveProofBlockId] = useState<string | null>(null);
  const value = useMemo(
    () => ({ editor, setEditor, activeBookmarkBlockId, setActiveBookmarkBlockId, activeProofBlockId, setActiveProofBlockId }),
    [activeBookmarkBlockId, activeProofBlockId, editor]
  );

  return <EditorBridgeContext.Provider value={value}>{children}</EditorBridgeContext.Provider>;
}

export function useEditorBridge() {
  const value = useContext(EditorBridgeContext);
  if (!value) throw new Error("useEditorBridge must be used inside EditorBridgeProvider");
  return value;
}

export function useOptionalEditorBridge() {
  return useContext(EditorBridgeContext);
}
