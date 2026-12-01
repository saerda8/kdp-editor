import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { history } from "@tiptap/pm/history";
import { useEffect, useMemo, useRef } from "react";
import { useBook } from "../state/BookProvider";
import type { Book, Chapter, ContentBlock, FrontMatterItem } from "../domain/types";
import { StoryBoard } from "../board/StoryBoard";
import { activeBookmarkPluginKey, activeProofPluginKey, editorExtensions } from "./editorExtensions";
import { blocksToEditorHtml, editorJsonToContentUpdate } from "./editorSerialization";
import { useEditorBridge } from "./EditorBridge";
import { chapterBlocksToHtml, frontMatterSectionsToHtml } from "../render/contentHtml";

function findBlockElement(root: HTMLElement, blockId: string) {
  return Array.from(root.querySelectorAll("[data-block-id]")).find(
    (element) => element.getAttribute("data-block-id") === blockId
  );
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function contentBlocks(blocks: ContentBlock[]): ContentBlock[] {
  return Array.isArray(blocks) ? blocks : [];
}

function isChapter(value: unknown): value is Chapter {
  return Boolean(value && typeof value === "object");
}

function isFrontMatterItem(value: unknown): value is FrontMatterItem {
  return Boolean(value && typeof value === "object");
}

function ReadThroughView({ book }: { book: Book }) {
  const chapters = Array.isArray(book.chapters) ? book.chapters.filter(isChapter) : [];
  return (
    <div className="editor-page">
      <div dangerouslySetInnerHTML={{ __html: frontMatterSectionsToHtml(book, "chapter-surface") }} />
      {chapters.map((chapter) => (
        <article key={chapter.id} className="chapter-surface">
          <h1>{stringValue(chapter.title)}</h1>
          <div dangerouslySetInnerHTML={{ __html: chapterBlocksToHtml(book, contentBlocks(chapter.content)) }} />
        </article>
      ))}
    </div>
  );
}

interface EditableTarget {
  type: "chapter" | "frontMatter";
  id: string;
  title: string;
  content: ContentBlock[];
}

function editableTargetKey(target: Pick<EditableTarget, "type" | "id">): string {
  return `${target.type}:${target.id}`;
}

const editorHistoryPluginKey = history().spec.key;

function resetEditorHistory(editor: Editor) {
  const plugins = editor.state.plugins;
  const pluginsWithoutHistory = plugins.filter((plugin) => plugin.spec.key !== editorHistoryPluginKey);
  if (pluginsWithoutHistory.length === plugins.length) return;
  // Re-adding the plugin initializes a fresh history state while preserving every other plugin state.
  const resetState = editor.state.reconfigure({ plugins: pluginsWithoutHistory }).reconfigure({ plugins });
  editor.view.updateState(resetState);
  editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
}

export function ManuscriptEditor() {
  const { book, dispatch, selectedContent, mode } = useBook();
  const { editor: bridgedEditor, activeBookmarkBlockId, activeProofBlockId, setEditor } = useEditorBridge();
  const chapters = Array.isArray(book.chapters) ? book.chapters.filter(isChapter) : [];
  const frontMatterItems = Array.isArray(book.frontMatter) ? book.frontMatter.filter(isFrontMatterItem) : [];
  const assets = Array.isArray(book.assets) ? book.assets : [];

  // Resolve which target (chapter or front matter) is selected
  const selectedChapter = selectedContent?.type === "chapter"
    ? chapters.find((chapter) => chapter.id === selectedContent.id) ?? null
    : null;

  const selectedFrontMatter = selectedContent?.type === "frontMatter"
    ? frontMatterItems.find((item) => item.id === selectedContent.id) ?? null
    : null;

  const target: EditableTarget | null = selectedChapter
    ? { type: "chapter", id: selectedChapter.id, title: stringValue(selectedChapter.title), content: contentBlocks(selectedChapter.content) }
    : selectedFrontMatter
      ? {
          type: "frontMatter",
          id: selectedFrontMatter.id,
          title: stringValue(selectedFrontMatter.title),
          content: contentBlocks(selectedFrontMatter.content)
        }
      : null;

  const targetRef = useRef(target);
  const previousBlocksRef = useRef(target?.content ?? []);
  const skipNextContentSyncRef = useRef<string | null>(null);
  const editorTargetKeyRef = useRef(target ? editableTargetKey(target) : null);
  const targetType = target?.type;
  const targetId = target?.id;
  const targetContent = target?.content;
  const hasEditableTarget = Boolean(target);
  const editorRef = useRef<Parameters<typeof setEditor>[0]>(null);
  const editorContent = useMemo(
    () => blocksToEditorHtml(targetContent ?? [], assets),
    [assets, targetContent]
  );

  const editor = useEditor({
    extensions: editorExtensions,
    content: editorContent,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        "aria-label": selectedFrontMatter ? "Front matter editor" : "Chapter editor",
        class: "manuscript-prosemirror"
      },
      handleDOMEvents: {
        mousedown: (_view, event) => {
          if ((event.target as HTMLElement | null)?.closest("[data-toolbar-isolating-control]")) return false;
          if (mode === "chapter" && hasEditableTarget && editorRef.current) setEditor(editorRef.current);
          return false;
        }
      }
    },
    onUpdate: ({ editor: currentEditor }) => {
      const currentTarget = targetRef.current;
      if (!currentTarget) return;
      const update = editorJsonToContentUpdate(currentEditor.getJSON(), previousBlocksRef.current);
      skipNextContentSyncRef.current = editableTargetKey(currentTarget);
      if (currentTarget.type === "chapter") {
        dispatch({ type: "select-content", chapterId: currentTarget.id, content: update.content, assets: update.assets });
      } else {
        dispatch({
          type: "select-front-matter-content",
          frontMatterId: currentTarget.id,
          content: update.content,
          assets: update.assets
        });
      }
    }
  });
  editorRef.current = editor;

  useEffect(() => {
    targetRef.current = target;
    previousBlocksRef.current = target?.content ?? [];
  }, [target]);

  useEffect(() => {
    setEditor(mode === "chapter" && hasEditableTarget ? editor : null);
    return () => setEditor(null);
  }, [editor, hasEditableTarget, mode, setEditor]);

  useEffect(() => {
    if (!editor || mode !== "chapter" || !hasEditableTarget) return;
    const publishEditor = () => {
      if (bridgedEditor !== editor) setEditor(editor);
    };
    editor.on("focus", publishEditor);
    return () => {
      editor.off("focus", publishEditor);
    };
  }, [bridgedEditor, editor, hasEditableTarget, mode, setEditor]);

  useEffect(() => {
    if (!editor) return;
    editor.setOptions({
      editorProps: {
        attributes: {
          "aria-label": target?.type === "frontMatter" ? "Front matter editor" : "Chapter editor",
          class: "manuscript-prosemirror"
        },
        handleDOMEvents: {
          mousedown: (_view, event) => {
            if ((event.target as HTMLElement | null)?.closest("[data-toolbar-isolating-control]")) return false;
            if (mode === "chapter" && hasEditableTarget && editorRef.current) setEditor(editorRef.current);
            return false;
          }
        }
      }
    });
  }, [editor, hasEditableTarget, mode, setEditor, target?.type]);

  useEffect(() => {
    if (!editor || !targetType || !targetId || !targetContent) return;
    const targetKey = editableTargetKey({ type: targetType, id: targetId });
    const targetChanged = editorTargetKeyRef.current !== targetKey;
    if (skipNextContentSyncRef.current === targetKey) {
      skipNextContentSyncRef.current = null;
      if (targetChanged) resetEditorHistory(editor);
      editorTargetKeyRef.current = targetKey;
      return;
    }
    const nextContent = blocksToEditorHtml(targetContent, assets);
    const contentChanged = editor.getHTML() !== nextContent;
    if (contentChanged) {
      editor.chain().setMeta("addToHistory", false).setContent(nextContent, { emitUpdate: false }).run();
    }
    if (targetChanged || contentChanged) resetEditorHistory(editor);
    editorTargetKeyRef.current = targetKey;
  }, [assets, editor, selectedContent, targetContent, targetId, targetType]);

  useEffect(() => {
    if (!editor || !activeBookmarkBlockId) return;
    editor.view.dispatch(editor.state.tr.setMeta(activeBookmarkPluginKey, activeBookmarkBlockId));
    const timer = window.setTimeout(() => {
      const targetElement = findBlockElement(editor.view.dom, activeBookmarkBlockId);
      targetElement?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [activeBookmarkBlockId, editor, editorContent, target?.id]);

  useEffect(() => {
    if (!editor) return;
    editor.view.dispatch(editor.state.tr.setMeta(activeProofPluginKey, activeProofBlockId));
    if (!activeProofBlockId) return;

    const timer = window.setTimeout(() => {
      const targetElement = findBlockElement(editor.view.dom, activeProofBlockId);
      targetElement?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [activeProofBlockId, editor, editorContent, target?.id]);

  if (mode === "read-through") {
    return <ReadThroughView book={book} />;
  }

  if (mode === "board") {
    return <StoryBoard />;
  }

  if (!target) return null;

  return (
    <div className="editor-page">
      <article className="chapter-surface">
        {/* A one-line title that wraps instead of cutting off long chapter names. */}
        <textarea
          key={`${target.type}:${target.id}`}
          aria-label={selectedFrontMatter ? "Front matter title" : "Chapter title"}
          className="chapter-title-input"
          rows={1}
          value={target.title}
          onFocus={() => setEditor(null)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
          onChange={(event) => {
            const title = event.currentTarget.value.replace(/[\r\n]+/g, " ");
            if (target.type === "chapter") {
              dispatch({ type: "rename-chapter", chapterId: target.id, title });
            } else {
              dispatch({ type: "rename-front-matter", frontMatterId: target.id, title });
            }
          }}
        />
        <div className="chapter-title-flourish" aria-hidden="true">
          <span />
          <svg viewBox="0 0 64 16">
            <path d="M32 2c-3 4-7 6-12 6 5 0 9 2 12 6 3-4 7-6 12-6-5 0-9-2-12-6Z" />
            <circle cx="10" cy="8" r="1.6" />
            <circle cx="54" cy="8" r="1.6" />
          </svg>
          <span />
        </div>
        <EditorContent editor={editor} />
      </article>
    </div>
  );
}
