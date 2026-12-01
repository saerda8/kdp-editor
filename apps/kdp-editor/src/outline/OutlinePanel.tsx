import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { Chapter, FrontMatterItem } from "../domain/types";
import { useBook } from "../state/BookProvider";

const deletableFrontMatterKinds = new Set(["description"]);

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function closeOnBackdrop<T extends HTMLElement>(event: MouseEvent<T>, onClose: () => void): void {
  if (event.target === event.currentTarget) {
    onClose();
  }
}

interface BookSettingsDraft {
  title: string;
  subtitle: string;
  author: string;
}

function BookSettingsModal({
  initial,
  onClose,
  onSave
}: {
  initial: BookSettingsDraft;
  onClose: () => void;
  onSave: (draft: BookSettingsDraft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const handleEsc = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSave(draft);
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => closeOnBackdrop(event, onClose)}>
      <form
        className="book-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Book settings"
        onSubmit={submit}
        onKeyDown={handleEsc}
      >
        <div className="modal-header">
          <div>
            <h2>Book settings</h2>
            <p>These details are used for the title page and exports.</p>
          </div>
          <button type="button" className="modal-close-button" title="Close book settings" aria-label="Close book settings" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="modal-body">
          <label>
            Main title
            <input
              autoFocus
              value={draft.title}
              onChange={(event) => {
                const title = event.currentTarget.value;
                setDraft((current) => ({ ...current, title }));
              }}
            />
          </label>
          <label>
            Subtitle
            <input
              value={draft.subtitle}
              onChange={(event) => {
                const subtitle = event.currentTarget.value;
                setDraft((current) => ({ ...current, subtitle }));
              }}
            />
          </label>
          <label>
            Author
            <input
              value={draft.author}
              onChange={(event) => {
                const author = event.currentTarget.value;
                setDraft((current) => ({ ...current, author }));
              }}
            />
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

export function OutlinePanel() {
  const { book, dispatch, selectedContent, setSelectedContent, selectedChapterId, setSelectedChapterId, mode, setMode } = useBook();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pendingDeleteChapterId, setPendingDeleteChapterId] = useState<string | null>(null);
  const [splitChapterId, setSplitChapterId] = useState<string | null>(null);
  const [splitBlockId, setSplitBlockId] = useState<string>("");
  const frontMatterItems = Array.isArray(book.frontMatter) ? book.frontMatter.filter((item): item is FrontMatterItem => hasStringId(item)) : [];
  const chapters = Array.isArray(book.chapters) ? book.chapters.filter((chapter): chapter is Chapter => hasStringId(chapter)) : [];

  const deleteChapter = (chapterId: string) => {
    const chapterIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
    if (chapterIndex < 0 || chapters.length <= 1) return;
    const nextSelection = chapters[chapterIndex + 1]?.id ?? chapters[chapterIndex - 1]?.id ?? "";
    dispatch({ type: "delete-chapter", chapterId });
    setPendingDeleteChapterId(null);
    if (selectedChapterId === chapterId) {
      setSelectedChapterId(nextSelection);
    }
  };

  const requestDeleteChapter = (chapterId: string) => {
    if (pendingDeleteChapterId !== chapterId) {
      setPendingDeleteChapterId(chapterId);
      return;
    }
    deleteChapter(chapterId);
  };

  const duplicateChapter = (chapterId: string) => {
    dispatch({ type: "duplicate-chapter", chapterId });
    setPendingDeleteChapterId(null);
  };

  const mergeChapterDown = (chapterId: string) => {
    const chapterIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
    const nextChapter = chapters[chapterIndex + 1];
    if (!nextChapter) return;
    dispatch({ type: "merge-chapter-down", chapterId });
    setPendingDeleteChapterId(null);
    if (selectedChapterId === nextChapter.id) {
      setSelectedChapterId(chapterId);
    }
  };

  const mergeChapterUp = (chapterId: string) => {
    const chapterIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
    const prevChapter = chapters[chapterIndex - 1];
    if (!prevChapter) return;
    dispatch({ type: "merge-chapter-down", chapterId: prevChapter.id });
    setPendingDeleteChapterId(null);
    if (selectedChapterId === chapterId) {
      setSelectedChapterId(prevChapter.id);
    }
  };

  const openSplit = (chapter: Chapter) => {
    const blocks = Array.isArray(chapter.content) ? chapter.content : [];
    setSplitChapterId(chapter.id);
    setSplitBlockId(blocks[1]?.id ?? "");
    setPendingDeleteChapterId(null);
  };

  const submitSplit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const chapter = chapters.find((item) => item.id === splitChapterId);
    if (!chapter || !splitBlockId) return;
    const newChapterId = `chapter-${crypto.randomUUID()}`;
    dispatch({ type: "split-chapter", chapterId: chapter.id, blockId: splitBlockId, newChapterId });
    setSelectedChapterId(newChapterId);
    setSplitChapterId(null);
  };

  const outlineRef = useRef<HTMLDivElement>(null);

  // Chapter action menus are native <details>; close them on outside click, Escape, or after an action runs.
  useEffect(() => {
    const closeMenus = (except?: Element | null) => {
      outlineRef.current?.querySelectorAll<HTMLDetailsElement>("details.chapter-actions[open]").forEach((menu) => {
        if (menu !== except) menu.open = false;
      });
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      closeMenus(target?.closest("details.chapter-actions"));
    };
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") closeMenus();
    };
    const handleMenuClick = (event: globalThis.MouseEvent) => {
      const button = event.target instanceof Element ? event.target.closest("details.chapter-actions .outline-actions button") : null;
      if (button && !button.classList.contains("outline-delete-button")) closeMenus();
    };
    const outline = outlineRef.current;
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    outline?.addEventListener("click", handleMenuClick);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      outline?.removeEventListener("click", handleMenuClick);
    };
  }, []);

  const selectFrontMatter = (id: string) => {
    setSelectedContent({ type: "frontMatter", id });
    setPendingDeleteChapterId(null);
  };

  const deleteFrontMatter = (frontMatterId: string) => {
    dispatch({ type: "delete-front-matter", frontMatterId });
    if (selectedContent?.type === "frontMatter" && selectedContent.id === frontMatterId) {
      setSelectedChapterId(chapters[0]?.id ?? "");
    }
  };

  return (
    <div className="outline" ref={outlineRef}>
      <div className="outline-header">
        <button type="button" className="outline-settings-button" onClick={() => setSettingsOpen(true)} title="Book settings" aria-label="Book settings">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="3.2" />
            <path d="M12 3.6v2.2M12 18.2v2.2M5.9 5.9l1.6 1.6M16.5 16.5l1.6 1.6M3.6 12h2.2M18.2 12h2.2M5.9 18.1l1.6-1.6M16.5 7.5l1.6-1.6" />
          </svg>
        </button>
        <strong>{stringValue(book.title)}</strong>
      </div>
      <div className="outline-mode">
        <button type="button" className={mode === "chapter" ? "active" : ""} onClick={() => setMode("chapter")}>
          Chapter
        </button>
        <button type="button" className={mode === "read-through" ? "active" : ""} onClick={() => setMode("read-through")}>
          Read
        </button>
        <button type="button" className={mode === "board" ? "active" : ""} onClick={() => setMode("board")}>
          Board
        </button>
      </div>
      <section className="outline-section" aria-label="Front matter">
        <div className="outline-section-title">Front Matter</div>
        {frontMatterItems.map((item) => (
          <div className="outline-chapter-row" key={item.id}>
            <button
              type="button"
              className={`outline-item fixed ${selectedContent?.type === "frontMatter" && selectedContent.id === item.id ? "selected" : ""}`}
              onClick={() => selectFrontMatter(item.id)}
              data-testid="front-matter-outline-title"
            >
              {stringValue(item.title)}
            </button>
            <div className="outline-actions" aria-label={`Actions for ${stringValue(item.title)}`}>
              <button
                type="button"
                className={`outline-export-button ${item.includeInExport ? "included" : "excluded"}`}
                title={`${item.includeInExport ? "Exclude" : "Include"} ${stringValue(item.title)} from export`}
                aria-label={`${item.includeInExport ? "Exclude" : "Include"} ${stringValue(item.title)} from export`}
                onClick={() => dispatch({ type: "toggle-front-matter-export", frontMatterId: item.id })}
              >
                <span className="outline-action-glyph" aria-hidden="true">{item.includeInExport ? "✓" : "＋"}</span>
                <span className="outline-action-label">{item.includeInExport ? "In export" : "Excluded"}</span>
              </button>
              {deletableFrontMatterKinds.has(item.kind) ? (
                <button
                  type="button"
                  className="outline-delete-button"
                  title={`Delete ${stringValue(item.title)}`}
                  aria-label={`Delete ${stringValue(item.title)}`}
                  onClick={() => deleteFrontMatter(item.id)}
                >
                  ×
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </section>
      <section className="outline-section" aria-label="Chapters">
        <div className="outline-section-title">Chapters</div>
        {chapters.map((chapter, index) => {
          const pendingDelete = pendingDeleteChapterId === chapter.id;
          return (
            <div className="outline-chapter-block" key={chapter.id}>
              <div className="outline-chapter-row">
                <button
                  className={`outline-item chapter ${selectedContent?.type === "chapter" && chapter.id === selectedContent.id ? "selected" : ""}`}
                  type="button"
                  onClick={() => {
                    setSelectedChapterId(chapter.id);
                    setPendingDeleteChapterId(null);
                  }}
                >
                  <span data-testid="chapter-outline-title">{chapter.title}</span>
                </button>
                <details className="chapter-actions">
                  <summary title={`Actions for ${chapter.title}`} aria-label={`Actions for ${chapter.title}`}>
                    <span aria-hidden="true">…</span>
                    <span className="visually-hidden">Actions</span>
                  </summary>
                  <div className="outline-actions" aria-label={`Actions for ${chapter.title}`}>
                  <button
                    type="button"
                    title={`Move ${chapter.title} up`}
                    aria-label={`Move ${chapter.title} up`}
                    disabled={index === 0}
                    onClick={() => dispatch({ type: "reorder-chapter", chapterId: chapter.id, targetIndex: index - 1 })}
                  >
                    <span className="outline-action-glyph" aria-hidden="true">
                      ↑
                    </span>
                    <span className="outline-action-label" data-menu-label="Move up">Up</span>
                  </button>
                  <button
                    type="button"
                    title={`Move ${chapter.title} down`}
                    aria-label={`Move ${chapter.title} down`}
                    disabled={index === chapters.length - 1}
                    onClick={() => dispatch({ type: "reorder-chapter", chapterId: chapter.id, targetIndex: index + 1 })}
                  >
                    <span className="outline-action-glyph" aria-hidden="true">
                      ↓
                    </span>
                    <span className="outline-action-label" data-menu-label="Move down">Down</span>
                  </button>
                  <button
                    type="button"
                    title={`Duplicate ${chapter.title}`}
                    aria-label={`Duplicate ${chapter.title}`}
                    onClick={() => duplicateChapter(chapter.id)}
                  >
                    <span className="outline-action-glyph" aria-hidden="true">
                      ⧉
                    </span>
                    <span className="outline-action-label" data-menu-label="Duplicate">Dup</span>
                  </button>
                  <button
                    type="button"
                    title={`Merge ${chapter.title} up`}
                    disabled={index === 0}
                    onClick={() => mergeChapterUp(chapter.id)}
                    aria-label={`Merge ${chapter.title} up`}
                  >
                    <span className="outline-action-glyph" aria-hidden="true">
                      ⤴
                    </span>
                    <span className="outline-action-label" data-menu-label="Merge into previous">M↑</span>
                  </button>
                  <button
                    type="button"
                    title={`Merge ${chapter.title} down`}
                    disabled={index === chapters.length - 1}
                    onClick={() => mergeChapterDown(chapter.id)}
                    aria-label={`Merge ${chapter.title} down`}
                  >
                    <span className="outline-action-glyph" aria-hidden="true">
                      ⤵
                    </span>
                    <span className="outline-action-label" data-menu-label="Merge next into this">M↓</span>
                  </button>
                  <button
                    type="button"
                    title={`Split ${chapter.title}`}
                    aria-label={`Split ${chapter.title}`}
                    disabled={!Array.isArray(chapter.content) || chapter.content.length < 2}
                    onClick={() => openSplit(chapter)}
                  >
                    <span className="outline-action-glyph" aria-hidden="true">
                      ✂
                    </span>
                    <span className="outline-action-label" data-menu-label="Split chapter…">Split</span>
                  </button>
                  <button
                    type="button"
                    className={`outline-delete-button ${pendingDelete ? "confirming" : ""}`}
                    title={pendingDelete ? `Confirm delete ${chapter.title}` : `Delete ${chapter.title}`}
                    aria-label={pendingDelete ? `Confirm delete ${chapter.title}` : `Delete ${chapter.title}`}
                    disabled={chapters.length <= 1}
                    onClick={() => requestDeleteChapter(chapter.id)}
                  >
                    <span className="outline-action-glyph" aria-hidden="true">
                      {pendingDelete ? "!" : "×"}
                    </span>
                    <span className="outline-action-label" data-menu-label={pendingDelete ? "Click again to delete" : "Delete chapter"}>{pendingDelete ? "Sure" : "Del"}</span>
                  </button>
                  </div>
                </details>
              </div>
              <button
                type="button"
                className="chapter-insert-button"
                title={`Add chapter after ${chapter.title}`}
                aria-label={`Add chapter after ${chapter.title}`}
                onClick={() => {
                  dispatch({ type: "add-chapter", afterChapterId: chapter.id });
                  setPendingDeleteChapterId(null);
                }}
              >
                +
              </button>
            </div>
          );
        })}
      </section>
      {settingsOpen ? (
        <BookSettingsModal
          initial={{ title: stringValue(book.title), subtitle: stringValue(book.subtitle), author: stringValue(book.author) }}
          onClose={() => setSettingsOpen(false)}
          onSave={(draft) => {
            dispatch({ type: "rename-book", title: draft.title, subtitle: draft.subtitle, author: draft.author });
            setSettingsOpen(false);
          }}
        />
      ) : null}
      {splitChapterId ? (() => {
        const chapter = chapters.find((item) => item.id === splitChapterId);
        const blocks = chapter && Array.isArray(chapter.content) ? chapter.content : [];
        const closeSplitModal = () => setSplitChapterId(null);
        if (!chapter) return null;
        return (
          <div className="modal-backdrop" role="presentation" onMouseDown={(event) => closeOnBackdrop(event, closeSplitModal)}>
            <form
              className="book-settings-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Split chapter"
              onSubmit={submitSplit}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeSplitModal();
                }
              }}
            >
              <div className="modal-header"><h2>Split chapter</h2></div>
              <div className="modal-body">
                <p>Choose the first block for the new chapter.</p>
                <label>
                  Split start block
                  <select
                    autoFocus
                    aria-label="Split start block"
                    value={splitBlockId}
                    onChange={(event) => setSplitBlockId(event.currentTarget.value)}
                  >
                    {blocks.slice(1).map((block, index) => (
                      <option key={block.id} value={block.id}>{`${index + 2}. ${blockLabel(block)}`}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="modal-actions">
                <button type="button" onClick={closeSplitModal}>Cancel</button>
                <button type="submit" className="primary">Split</button>
              </div>
            </form>
          </div>
        );
      })() : null}
    </div>
  );
}

function blockLabel(block: Chapter["content"][number]): string {
  if ("text" in block && typeof block.text === "string") return block.text.trim().slice(0, 48) || block.type;
  if (block.type === "image") return block.alt || "Image";
  if (block.type === "table") return "Table";
  return block.type;
}
