import { useMemo, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from "react";
import { FileDropField } from "../app/FileDropField";
import { importManuscriptFile, manuscriptImportAccept } from "../import/importFile";
import type { BookProject } from "../state/projectStorage";
import { ExportBookDialog } from "./ExportBookDialog";
import { summarizeBookWords } from "../domain/wordCount";

type Book = BookProject["book"];

interface BookDraft {
  title: string;
  subtitle: string;
  author: string;
}

type PanelStatus = {
  kind: "idle" | "working" | "success" | "error";
  message: string;
};

type BookshelfSort = "shelf" | "recent" | "title-asc" | "title-desc" | "author-asc";

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function errorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== "object" || !("message" in error)) return fallback;
  return typeof error.message === "string" && error.message.trim() ? error.message : fallback;
}

function hasWritableTitle(book: Book): boolean {
  return stringValue(book.title).trim().length > 0;
}

function displayTitle(book: Book): string {
  return stringValue(book.title).trim() || "Untitled Book";
}

function searchableBookText(project: BookProject): string {
  return [displayTitle(project.book), stringValue(project.book.subtitle), stringValue(project.book.author)].join("\n").toLowerCase();
}

function isBlankStarterBook(book: Book): boolean {
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  const importBatches = Array.isArray(book.importBatches) ? book.importBatches : [];
  if (chapters.length !== 1) return false;
  const [chapter] = chapters;
  const content = Array.isArray(chapter.content) ? chapter.content : [];
  const [block] = content;
  return (
    chapter.title === "Chapter 1" &&
    content.length === 1 &&
    block?.type === "paragraph" &&
    stringValue(block.text).trim() === "" &&
    importBatches.length === 0
  );
}

const coverPalettes = [
  ["#1f3a5f", "#5b86b8"],
  ["#5a2a3c", "#b06a7d"],
  ["#23463c", "#5f9c85"],
  ["#4a3a1f", "#b58f4f"],
  ["#2f2a52", "#7b6fc0"],
  ["#3d3f46", "#8c919c"]
];

function coverStyle(seed: string): CSSProperties {
  let hash = 0;
  for (const character of seed) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  const [deep, light] = coverPalettes[hash % coverPalettes.length];
  return { "--cover-deep": deep, "--cover-light": light } as CSSProperties;
}

function formatUpdated(value: string): string {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return "";
  return new Date(time).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function bookStats(book: Book): string {
  const chapterCount = Array.isArray(book.chapters) ? book.chapters.length : 0;
  let words = 0;
  try {
    words = summarizeBookWords(book).totalWords;
  } catch {
    words = 0;
  }
  return `${chapterCount} ${chapterCount === 1 ? "chapter" : "chapters"} · ${words.toLocaleString()} ${words === 1 ? "word" : "words"}`;
}

function bookWithImport(book: Book, imported: Awaited<ReturnType<typeof importManuscriptFile>>): Book {
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  const assets = Array.isArray(book.assets) ? book.assets : [];
  const importBatches = Array.isArray(book.importBatches) ? book.importBatches : [];
  return {
    ...book,
    chapters: isBlankStarterBook(book) ? imported.chapters : [...chapters, ...imported.chapters],
    assets: [...assets, ...imported.assets],
    importBatches: [...importBatches, imported.batch],
    updatedAt: new Date().toISOString()
  };
}

export function BookshelfPage({
  projects,
  onCreate,
  onCreateFromManuscript,
  onManage,
  onWrite,
  onReplaceBook,
  onDuplicate,
  onDelete
}: {
  projects: BookProject[];
  onCreate: () => string;
  onCreateFromManuscript: (title: string, buildBook: (book: Book) => Book) => string;
  onManage: (projectId: string, draft: BookDraft) => void;
  onWrite: (projectId: string) => void;
  onReplaceBook: (projectId: string, book: Book) => void;
  onDuplicate: (projectId: string) => void;
  onDelete: (projectId: string) => void;
}) {
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [exportId, setExportId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<PanelStatus>({ kind: "idle", message: "" });
  const [searchQuery, setSearchQuery] = useState("");
  const [sort, setSort] = useState<BookshelfSort>("shelf");
  const settingsProject = projects.find((project) => project.id === settingsId) ?? null;
  const deletingProject = projects.find((project) => project.id === deleteId) ?? null;
  const exportingProject = projects.find((project) => project.id === exportId) ?? null;
  const visibleProjects = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return projects
      .map((project, index) => ({ project, index }))
      .filter(({ project }) => query === "" || searchableBookText(project).includes(query))
      .sort((left, right) => {
        let result = 0;
        if (sort === "title-asc") result = displayTitle(left.project.book).localeCompare(displayTitle(right.project.book));
        if (sort === "title-desc") result = displayTitle(right.project.book).localeCompare(displayTitle(left.project.book));
        if (sort === "author-asc") {
          result =
            stringValue(left.project.book.author).localeCompare(stringValue(right.project.book.author)) ||
            displayTitle(left.project.book).localeCompare(displayTitle(right.project.book));
        }
        if (sort === "recent") result = new Date(right.project.updatedAt).getTime() - new Date(left.project.updatedAt).getTime();
        return result || left.index - right.index;
      })
      .map(({ project }) => project);
  }, [projects, searchQuery, sort]);

  function createBook() {
    try {
      const projectId = onCreate();
      setBackupStatus({ kind: "idle", message: "" });
      setSettingsId(projectId);
    } catch (error) {
      setBackupStatus({
        kind: "error",
        message: errorMessage(error, "Could not create a new book")
      });
    }
  }

  function openWriting(projectId: string) {
    try {
      onWrite(projectId);
    } catch (error) {
      setBackupStatus({
        kind: "error",
        message: errorMessage(error, "Could not open the writing workspace")
      });
    }
  }

  async function importManuscriptAsNewBook(file: File) {
    setBackupStatus({ kind: "working", message: `Importing ${file.name}...` });
    try {
      const imported = await importManuscriptFile(file);
      const fileTitle = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
      const title = imported.title?.trim() || fileTitle || imported.chapters[0]?.title?.trim() || "Imported Book";
      const projectId = onCreateFromManuscript(title, (book) => bookWithImport(book, imported));
      setBackupStatus({ kind: "success", message: imported.message });
      openWriting(projectId);
    } catch (error) {
      setBackupStatus({ kind: "error", message: errorMessage(error, "Could not import this manuscript") });
    }
  }

  return (
    <main className="bookshelf-page" aria-label="Bookshelf">
      <header className="bookshelf-header">
        <div>
          <p>Local bookshelf</p>
          <h1>Your books</h1>
          <span className="bookshelf-count">
            {projects.length} {projects.length === 1 ? "book" : "books"} on this computer
          </span>
        </div>
        <div className="bookshelf-header-actions">
          <label className="backup-import-control manuscript-import-control">
            Import as new book
            <input
              aria-label="Import a manuscript file"
              type="file"
              accept={manuscriptImportAccept}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void importManuscriptAsNewBook(file);
              }}
            />
          </label>
          <button type="button" onClick={createBook}>
            New book
          </button>
        </div>
      </header>
      <p className="bookshelf-backup-note">Start a new book, or import a manuscript you are already writing (Word, PDF, EPUB, Markdown or text). Everything stays on this computer.</p>
      {backupStatus.kind !== "idle" ? (
        <p className={`panel-status ${backupStatus.kind}`} role={backupStatus.kind === "error" ? "alert" : "status"}>
          {backupStatus.message}
        </p>
      ) : null}

      <section className="bookshelf-controls" aria-label="Bookshelf filters">
        <label>
          <span>Search books</span>
          <input
            aria-label="Search books"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            placeholder="Search title, author, subtitle..."
          />
        </label>
        <label>
          <span>Sort books</span>
          <select aria-label="Sort books" value={sort} onChange={(event) => setSort(event.currentTarget.value as BookshelfSort)}>
            <option value="shelf">Shelf order</option>
            <option value="recent">Recently updated</option>
            <option value="title-asc">Title A-Z</option>
            <option value="title-desc">Title Z-A</option>
            <option value="author-asc">Author A-Z</option>
          </select>
        </label>
      </section>

      <section className="bookshelf-grid">
        {visibleProjects.map((project) => {
          const canWrite = hasWritableTitle(project.book);
          return (
            <article className="book-card" key={project.id}>
              <div className="book-cover" aria-hidden="true" style={coverStyle(project.id)}>
                <span>{displayTitle(project.book).slice(0, 1).toUpperCase()}</span>
                <small data-label={stringValue(project.book.author).trim().split(/\s+/).pop() || "KDP"} />
              </div>
              <div className="book-card-body">
                <h2>{displayTitle(project.book)}</h2>
                <p>{stringValue(project.book.subtitle) || "No subtitle"}</p>
                <span>{stringValue(project.book.author) || "No author"}</span>
                <p className="book-card-meta">
                  {bookStats(project.book)}
                  {formatUpdated(project.updatedAt) ? <> · Edited {formatUpdated(project.updatedAt)}</> : null}
                </p>
              </div>
              <div className="book-card-actions">
                <button type="button" onClick={() => setSettingsId(project.id)}>
                  Manage
                </button>
                <button type="button" title="Save as PDF, Word, EPUB or Markdown" onClick={() => setExportId(project.id)}>
                  Export
                </button>
                <button type="button" className="primary" disabled={!canWrite} onClick={() => openWriting(project.id)}>
                  Writing
                </button>
              </div>
            </article>
          );
        })}
      </section>
      {visibleProjects.length === 0 ? (
        projects.length === 0 ? (
          <div className="bookshelf-empty bookshelf-empty-start">
            <strong>Your shelf is empty</strong>
            <p>Start a new manuscript, or import one you are already writing.</p>
            <button type="button" className="primary" onClick={createBook}>
              Create your first book
            </button>
          </div>
        ) : (
          <p className="bookshelf-empty">No matching books.</p>
        )
      ) : null}

      {settingsProject ? (
        <BookSettingsSheet
          project={settingsProject}
          onClose={() => setSettingsId(null)}
          onSave={(draft) => onManage(settingsProject.id, draft)}
          onWrite={() => onWrite(settingsProject.id)}
          onReplaceBook={(book) => onReplaceBook(settingsProject.id, book)}
          onExport={() => {
            setExportId(settingsProject.id);
            setSettingsId(null);
          }}
          onDuplicate={() => {
            onDuplicate(settingsProject.id);
            setSettingsId(null);
          }}
          onDeleteRequest={() => setDeleteId(settingsProject.id)}
        />
      ) : null}

      {exportingProject ? (
        <ExportBookDialog
          book={exportingProject.book}
          onClose={() => setExportId(null)}
          onRememberChoices={(pdf) => onReplaceBook(exportingProject.id, { ...exportingProject.book, settings: { ...exportingProject.book.settings, pdf } })}
        />
      ) : null}

      {deletingProject ? (
        <DeleteBookModal
          project={deletingProject}
          onClose={() => setDeleteId(null)}
          onConfirm={() => {
            onDelete(deletingProject.id);
            setDeleteId(null);
            setSettingsId(null);
          }}
        />
      ) : null}
    </main>
  );
}

function BookSettingsSheet({
  project,
  onClose,
  onSave,
  onWrite,
  onReplaceBook,
  onExport,
  onDuplicate,
  onDeleteRequest
}: {
  project: BookProject;
  onClose: () => void;
  onSave: (draft: BookDraft) => void;
  onWrite: () => void;
  onReplaceBook: (book: Book) => void;
  onExport: () => void;
  onDuplicate: () => void;
  onDeleteRequest: () => void;
}) {
  const [draft, setDraft] = useState<BookDraft>({
    title: stringValue(project.book.title),
    subtitle: stringValue(project.book.subtitle),
    author: stringValue(project.book.author)
  });
  const [status, setStatus] = useState<PanelStatus>({ kind: "idle", message: "" });
  const [isImporting, setIsImporting] = useState(false);
  const hasTitle = draft.title.trim().length > 0;

  const saveDraft = () => {
    const nextDraft = {
      title: draft.title.trim(),
      subtitle: draft.subtitle.trim(),
      author: draft.author.trim()
    };
    try {
      onSave(nextDraft);
      return nextDraft;
    } catch (error) {
      setStatus({ kind: "error", message: errorMessage(error, "Could not save book settings") });
      return null;
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hasTitle) return;
    if (!saveDraft()) return;
    onClose();
  };

  const startWriting = () => {
    if (!saveDraft()) return;
    try {
      onWrite();
    } catch (error) {
      setStatus({ kind: "error", message: errorMessage(error, "Could not open the writing workspace") });
    }
  };

  // Actions in this window act on the book as typed here, so unsaved title and author edits are kept.
  const saveDraftIfValid = () => (hasTitle ? saveDraft() !== null : true);

  const duplicateBook = () => {
    if (!saveDraftIfValid()) return;
    try {
      onDuplicate();
    } catch (error) {
      setStatus({ kind: "error", message: errorMessage(error, "Could not duplicate this book") });
    }
  };

  async function importFile(file: File) {
    setIsImporting(true);
    setStatus({ kind: "working", message: `Importing ${file.name}...` });
    try {
      const imported = await importManuscriptFile(file);
      const typedDetails = hasTitle ? { title: draft.title.trim(), subtitle: draft.subtitle.trim(), author: draft.author.trim() } : {};
      onReplaceBook(bookWithImport({ ...project.book, ...typedDetails }, imported));
      setStatus({ kind: "success", message: imported.message });
    } catch (error) {
      setStatus({ kind: "error", message: errorMessage(error, "Import failed") });
    } finally {
      setIsImporting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="book-settings-modal settings-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Book settings"
        onSubmit={submit}
        onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <div className="modal-header">
          <div>
            <h2>Book settings</h2>
            <p>Edit the title and author, add chapters from a file, or export the finished book.</p>
          </div>
          <button type="button" className="modal-close-button" title="Back to bookshelf" aria-label="Back to bookshelf" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="modal-body settings-body">
          <section className="settings-section">
            <h3>Book details</h3>
            <label>
              Main title
              <input autoFocus value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })} />
            </label>
            <label>
              Subtitle
              <input value={draft.subtitle} onChange={(event) => setDraft({ ...draft, subtitle: event.currentTarget.value })} />
            </label>
            <label>
              Author
              <input value={draft.author} onChange={(event) => setDraft({ ...draft, author: event.currentTarget.value })} />
            </label>
          </section>

          <section className="settings-section">
            <h3>Import manuscript</h3>
            <p>Bring in a draft you are already writing. Chapters are detected automatically.</p>
            <FileDropField
              inputLabel="Import manuscript"
              accept={manuscriptImportAccept}
              disabled={isImporting}
              title="Import a manuscript"
              hint="Word (.docx, .doc), PDF, EPUB, Markdown or plain text"
              onFile={(file) => void importFile(file)}
            />
            {status.kind !== "idle" ? (
              <p className={`panel-status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
                {status.message}
              </p>
            ) : null}
          </section>

          <section className="settings-section settings-danger-zone">
            <h3>Export, copy or delete</h3>
            <p>Export as PDF, Word, EPUB or Markdown, make a copy before big edits, or remove this book from the shelf.</p>
            <div className="settings-action-row">
              <button
                type="button"
                onClick={() => {
                  if (saveDraftIfValid()) onExport();
                }}
              >
                Export book
              </button>
              <button type="button" onClick={duplicateBook}>
                Duplicate book
              </button>
              <button type="button" className="danger" onClick={onDeleteRequest}>
                Delete book
              </button>
            </div>
          </section>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Back to bookshelf
          </button>
          <button type="submit" className="primary" disabled={!hasTitle}>
            Save
          </button>
          <button
            type="button"
            className="primary"
            disabled={!hasTitle}
            onClick={startWriting}
          >
            Start writing
          </button>
        </div>
      </form>
    </div>
  );
}

function DeleteBookModal({
  project,
  onClose,
  onConfirm
}: {
  project: BookProject;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const title = displayTitle(project.book);
  const canDelete = confirmation === title;

  const confirmDelete = () => {
    try {
      onConfirm();
    } catch (error) {
      setDeleteError(errorMessage(error, "Could not delete this book"));
    }
  };

  return (
    <div className="modal-backdrop" role="presentation">
      <form
        className="book-settings-modal delete-book-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Delete book"
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <div className="modal-header">
          <div>
            <h2>Delete book</h2>
            <p>Type the book title to confirm deletion from this local bookshelf.</p>
          </div>
          <button type="button" className="modal-close-button" title="Close delete book" aria-label="Close delete book" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="modal-body">
          <label>
            Confirm title
            <input
              autoFocus
              aria-label="Confirm book title"
              value={confirmation}
              placeholder={title}
              onChange={(event) => setConfirmation(event.currentTarget.value)}
            />
          </label>
          {deleteError ? (
            <p className="panel-status error" role="alert">
              {deleteError}
            </p>
          ) : null}
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="danger" disabled={!canDelete} onClick={confirmDelete}>
            Delete
          </button>
        </div>
      </form>
    </div>
  );
}
