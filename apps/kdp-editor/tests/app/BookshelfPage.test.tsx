import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { BookshelfPage } from "../../src/library/BookshelfPage";
import type { BookProject } from "../../src/state/projectStorage";

describe("BookshelfPage", () => {
  let storageReadError: Error | null;
  let storageWriteError: Error | null;
  let storageWriteErrorKey: string | null;

  beforeEach(() => {
    const store = new Map<string, string>();
    storageReadError = null;
    storageWriteError = null;
    storageWriteErrorKey = null;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => {
        if (storageReadError) throw storageReadError;
        return store.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (storageWriteError && (!storageWriteErrorKey || storageWriteErrorKey === key)) throw storageWriteError;
        store.set(key, value);
      },
      removeItem: (key: string) => store.delete(key)
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockDownload() {
    const createObjectUrl = vi.fn().mockReturnValue("blob:backup");
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectUrl
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectUrl
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    return { createObjectUrl, clickSpy };
  }

  function blobText(blob: Blob): Promise<string> {
    if (typeof blob.text === "function") {
      return blob.text();
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(String(reader.result ?? "")));
      reader.addEventListener("error", () => reject(reader.error ?? new Error("Blob could not be read")));
      reader.readAsText(blob);
    });
  }

  function saveCurrentSettings(title: string, subtitle: string, author: string) {
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: title } });
    fireEvent.change(screen.getByLabelText("Subtitle"), { target: { value: subtitle } });
    fireEvent.change(screen.getByLabelText("Author"), { target: { value: author } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  }

  function cardTitles() {
    return screen.getAllByRole("article").map((card) => within(card).getByRole("heading", { level: 2 }).textContent);
  }

  it("opens a local bookshelf before entering the writing workspace", () => {
    render(<App />);

    expect(screen.getByLabelText("Bookshelf")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your books" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Writing" }));

    expect(screen.getByLabelText("Document toolbar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Bookshelf" }));
    expect(screen.getByLabelText("Bookshelf")).toBeInTheDocument();
  });

  it("reports a startup storage failure and allows the bookshelf to retry", () => {
    storageReadError = new DOMException("Local project storage is unavailable", "SecurityError");

    render(<App />);

    expect(screen.getByRole("alert")).toHaveTextContent("Local project storage is unavailable");
    expect(screen.queryByLabelText("Bookshelf")).not.toBeInTheDocument();

    storageReadError = null;
    fireEvent.click(screen.getByRole("button", { name: "Retry local storage" }));

    expect(screen.getByLabelText("Bookshelf")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your books" })).toBeInTheDocument();
  });

  it("reports a storage failure when opening a book from its card and allows a retry", async () => {
    render(<App />);

    storageWriteError = new DOMException("Active project storage failed", "QuotaExceededError");
    storageWriteErrorKey = "kdp-editor.activeProjectId";
    fireEvent.click(screen.getByRole("button", { name: "Writing" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Active project storage failed");
    expect(screen.getByLabelText("Bookshelf")).toBeInTheDocument();

    storageWriteError = null;
    storageWriteErrorKey = null;
    fireEvent.click(screen.getByRole("button", { name: "Writing" }));

    expect(screen.getByLabelText("Document toolbar")).toBeInTheDocument();
  });

  it("routes new books through settings and requires a saved title before writing", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "New book" }));

    expect(screen.getByRole("dialog", { name: "Book settings" })).toBeInTheDocument();
    expect(screen.getByLabelText("Main title")).toHaveValue("");
    expect(screen.getByLabelText("Main title")).toHaveFocus();
    expect(screen.getByRole("button", { name: "Start writing" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Draft Alpha" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const draftCard = screen.getByText("Draft Alpha").closest("article");
    expect(draftCard).not.toBeNull();
    fireEvent.click(within(draftCard as HTMLElement).getByRole("button", { name: "Writing" }));

    expect(screen.getByLabelText("Document toolbar")).toBeInTheDocument();
  });

  it("closes book settings with Escape from the title input", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "New book" }));
    const titleInput = screen.getByLabelText("Main title");
    expect(titleInput).toBeInTheDocument();
    expect(titleInput).toHaveFocus();

    fireEvent.keyDown(titleInput, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Book settings" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Main title")).not.toBeInTheDocument();
    expect(screen.getAllByText("Untitled Book").length).toBeGreaterThan(0);
  });

  it("reports a failed new-book write and retries without changing the active project", async () => {
    render(<App />);
    const initialActiveProject = localStorage.getItem("kdp-editor.activeProjectId");

    storageWriteError = new DOMException("Project storage failed", "QuotaExceededError");
    storageWriteErrorKey = "kdp-editor.projects";
    fireEvent.click(screen.getByRole("button", { name: "New book" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Project storage failed");
    expect(screen.queryByRole("dialog", { name: "Book settings" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(1);

    storageWriteErrorKey = "kdp-editor.activeProjectId";
    fireEvent.click(screen.getByRole("button", { name: "New book" }));

    expect(screen.getByRole("dialog", { name: "Book settings" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(localStorage.getItem("kdp-editor.activeProjectId")).toBe(initialActiveProject);
  });

  it("filters and sorts local bookshelf projects", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    saveCurrentSettings("Zeta Manual", "KDP basics", "Dana Writer");

    fireEvent.click(screen.getByRole("button", { name: "New book" }));
    saveCurrentSettings("Alpha Draft", "Opening volume", "Mara Vale");

    fireEvent.click(screen.getByRole("button", { name: "New book" }));
    saveCurrentSettings("Beta Notes", "Revision notebook", "Ilya Stone");

    fireEvent.change(screen.getByLabelText("Search books"), { target: { value: "mara" } });
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Alpha Draft" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search books"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Sort books"), { target: { value: "title-asc" } });
    expect(cardTitles()).toEqual(["Alpha Draft", "Beta Notes", "Zeta Manual"]);

    fireEvent.change(screen.getByLabelText("Search books"), { target: { value: "missing" } });
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.getByText("No matching books.")).toBeInTheDocument();
  });

  it("saves bookshelf metadata only from the book settings save action", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Blue Pages" } });
    fireEvent.change(screen.getByLabelText("Subtitle"), { target: { value: "A local draft" } });
    fireEvent.change(screen.getByLabelText("Author"), { target: { value: "Dana Writer" } });

    expect(screen.queryByText("Blue Pages")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByText("Blue Pages")).toBeInTheDocument();
    expect(screen.getByText("A local draft")).toBeInTheDocument();
    expect(screen.getByText("Dana Writer")).toBeInTheDocument();
  });

  it("keeps book settings open when local metadata storage fails and allows a retry", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Unsaved title" } });
    storageWriteError = new DOMException("Storage quota exceeded", "QuotaExceededError");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Storage quota exceeded");
    expect(screen.getByRole("dialog", { name: "Book settings" })).toBeInTheDocument();
    expect(screen.getByLabelText("Main title")).toHaveValue("Unsaved title");

    storageWriteError = null;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.queryByRole("dialog", { name: "Book settings" })).not.toBeInTheDocument();
    expect(screen.getByText("Unsaved title")).toBeInTheDocument();
  });

  it("keeps book settings open when starting the writing workspace fails and allows a retry", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    storageWriteError = new DOMException("Active project storage failed", "QuotaExceededError");
    storageWriteErrorKey = "kdp-editor.activeProjectId";
    fireEvent.click(screen.getByRole("button", { name: "Start writing" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Active project storage failed");
    expect(screen.getByRole("dialog", { name: "Book settings" })).toBeInTheDocument();

    storageWriteError = null;
    storageWriteErrorKey = null;
    fireEvent.click(screen.getByRole("button", { name: "Start writing" }));

    expect(screen.getByLabelText("Document toolbar")).toBeInTheDocument();
  });

  it("imports a Markdown manuscript from book settings before entering the editor", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    const file = new File(["# Imported Chapter\n\nImported body"], "imported.md", {
      type: "text/markdown"
    });

    fireEvent.change(screen.getByLabelText("Import manuscript"), { target: { files: [file] } });

    expect(await screen.findByText("Imported imported.md: 1 section.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "Writing" }));

    expect(await screen.findByDisplayValue("Imported Chapter")).toBeInTheDocument();
  });

  it("reports a local storage failure instead of claiming a manuscript import succeeded", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    storageWriteError = new DOMException("Storage quota exceeded", "QuotaExceededError");
    const file = new File(["# Unsaved Chapter\n\nUnsaved body"], "unsaved.md", {
      type: "text/markdown"
    });

    fireEvent.change(screen.getByLabelText("Import manuscript"), { target: { files: [file] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("Storage quota exceeded");
    expect(screen.queryByText("Imported unsaved.md: 1 section.")).not.toBeInTheDocument();
  });

  it("duplicates a book from settings as a separate local copy", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Backup Source" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.click(screen.getByRole("button", { name: "Duplicate book" }));

    expect(screen.getByText("Backup Source")).toBeInTheDocument();
    expect(screen.getByText("Copy of Backup Source")).toBeInTheDocument();
  });

  it("keeps settings open when duplication storage fails and retries without changing the active project", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Copy Source" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    const initialActiveProject = localStorage.getItem("kdp-editor.activeProjectId");

    storageWriteError = new DOMException("Copy storage failed", "QuotaExceededError");
    storageWriteErrorKey = "kdp-editor.projects";
    fireEvent.click(screen.getByRole("button", { name: "Duplicate book" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Copy storage failed");
    expect(screen.getByRole("dialog", { name: "Book settings" })).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(1);

    storageWriteErrorKey = "kdp-editor.activeProjectId";
    fireEvent.click(screen.getByRole("button", { name: "Duplicate book" }));

    expect(screen.queryByRole("dialog", { name: "Book settings" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText("Copy of Copy Source")).toBeInTheDocument();
    expect(localStorage.getItem("kdp-editor.activeProjectId")).toBe(initialActiveProject);
  });

  it("requires the exact book title before deleting from book settings", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Delete This Draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete book" }));
    const dialog = screen.getByRole("dialog", { name: "Delete book" });
    const deleteButton = within(dialog).getByRole("button", { name: "Delete" });
    expect(deleteButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Confirm book title"), { target: { value: "Wrong title" } });
    expect(deleteButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Confirm book title"), { target: { value: "Delete This Draft" } });
    expect(deleteButton).toBeEnabled();
    fireEvent.click(deleteButton);

    expect(screen.queryByText("Delete This Draft")).not.toBeInTheDocument();
    expect(screen.getByText("Untitled Book")).toBeInTheDocument();
  });

  it("closes delete confirmation with Escape and keeps focus on confirm input", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Escape Draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete book" }));

    const confirmInput = screen.getByLabelText("Confirm book title");
    expect(confirmInput).toBeInTheDocument();
    expect(confirmInput).toHaveFocus();

    fireEvent.keyDown(confirmInput, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Delete book" })).not.toBeInTheDocument();
    expect(screen.getByText("Escape Draft")).toBeInTheDocument();
  });

  it("keeps delete confirmation open when storage fails and allows a safe retry", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Delete Failure" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete book" }));
    fireEvent.change(screen.getByLabelText("Confirm book title"), { target: { value: "Delete Failure" } });

    storageWriteError = new DOMException("Delete storage failed", "QuotaExceededError");
    storageWriteErrorKey = "kdp-editor.projects";
    fireEvent.click(within(screen.getByRole("dialog", { name: "Delete book" })).getByRole("button", { name: "Delete" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Delete storage failed");
    expect(screen.getByRole("dialog", { name: "Delete book" })).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm book title")).toHaveValue("Delete Failure");
    expect(screen.getByText("Delete Failure")).toBeInTheDocument();

    storageWriteErrorKey = "kdp-editor.activeProjectId";
    fireEvent.click(within(screen.getByRole("dialog", { name: "Delete book" })).getByRole("button", { name: "Delete" }));

    expect(screen.queryByRole("dialog", { name: "Delete book" })).not.toBeInTheDocument();
    expect(screen.queryByText("Delete Failure")).not.toBeInTheDocument();
    expect(screen.getByText("Untitled Book")).toBeInTheDocument();
  });

  it("does not crash rendering dirty scalar bookshelf metadata", () => {
    const book = createBlankBook();
    book.title = null as never;
    book.subtitle = null as never;
    book.author = null as never;

    render(
      <BookshelfPage
        projects={[{ id: "dirty-project", book, createdAt: book.updatedAt, updatedAt: book.updatedAt }]}
        onCreate={() => "dirty-project"}
        onCreateFromManuscript={() => "dirty-project"}
        onManage={() => undefined}
        onWrite={() => undefined}
        onReplaceBook={() => undefined}
        onDuplicate={() => undefined}
        onDelete={() => undefined}
      />
    );

    expect(screen.getByText("Untitled Book")).toBeInTheDocument();
  });

  it("exports a book as Markdown from the bookshelf export window", async () => {
    const { createObjectUrl, clickSpy } = mockDownload();

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const dialog = screen.getByRole("dialog", { name: "Export book" });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Markdown/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Export Markdown" }));

    expect(await within(dialog).findByText(/Saved .*\.md to your downloads/)).toBeInTheDocument();
    expect(clickSpy).toHaveBeenCalled();
    expect((createObjectUrl.mock.calls[0][0] as Blob).type).toBe("text/markdown");
  });

  it("offers screen sizes such as 16:9 and 4:3 when exporting a PDF", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const pageSize = within(screen.getByRole("dialog", { name: "Export book" })).getByLabelText("Page size");
    fireEvent.change(pageSize, { target: { value: "16x9" } });

    expect(pageSize).toHaveValue("16x9");
    expect(within(pageSize).getByRole("option", { name: /4:3/ })).toBeInTheDocument();
    expect(screen.queryByText(/backup/i)).not.toBeInTheDocument();
  });

  it("does not crash importing into a dirty scalar starter paragraph", async () => {
    const book = createBlankBook();
    book.title = "Dirty Starter";
    book.chapters[0].content = [{ id: "dirty-block", type: "paragraph", text: null }] as never;
    const onReplaceBook = vi.fn();

    render(
      <BookshelfPage
        projects={[{ id: "dirty-project", book, createdAt: book.updatedAt, updatedAt: book.updatedAt }]}
        onCreate={() => "dirty-project"}
        onCreateFromManuscript={() => "dirty-project"}
        onManage={() => undefined}
        onWrite={() => undefined}
        onReplaceBook={onReplaceBook}
        onDuplicate={() => undefined}
        onDelete={() => undefined}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    const file = new File(["# Imported Shelf Chapter\n\nImported body"], "shelf.md", { type: "text/markdown" });
    fireEvent.change(screen.getByLabelText("Import manuscript"), { target: { files: [file] } });

    expect(await screen.findByText("Imported shelf.md: 1 section.")).toBeInTheDocument();
    expect(onReplaceBook).toHaveBeenCalled();
  });

  it("does not crash importing into dirty bookshelf book collections", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ html: "<h1>Imported Shelf Chapter</h1><p>Imported body</p>", messages: [] })
    });
    vi.stubGlobal("fetch", fetchMock);
    const book = createBlankBook();
    book.title = "Dirty Shelf Book";
    book.chapters = null as never;
    book.assets = null as never;
    book.importBatches = null as never;
    const project: BookProject = {
      id: "dirty-project",
      book,
      createdAt: "2026-07-30T00:00:00.000Z",
      updatedAt: "2026-07-30T00:00:00.000Z"
    };

    render(
      <BookshelfPage
        projects={[project]}
        onCreate={() => "dirty-project"}
        onCreateFromManuscript={() => "dirty-project"}
        onManage={() => undefined}
        onWrite={() => undefined}
        onReplaceBook={() => undefined}
        onDuplicate={() => undefined}
        onDelete={() => undefined}
      />
    );

    expect(screen.getByText("Dirty Shelf Book")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    expect(screen.getByRole("dialog", { name: "Book settings" })).toBeInTheDocument();

    const file = new File(["# Imported Shelf Chapter\n\nImported body"], "shelf.md", { type: "text/markdown" });
    fireEvent.change(screen.getByLabelText("Import manuscript"), { target: { files: [file] } });

    expect(await screen.findByText("Imported shelf.md: 1 section.")).toBeInTheDocument();
  });
});
