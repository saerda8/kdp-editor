import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Book } from "../../src/domain/types";

const { mockLoadBook, mockSaveBook } = vi.hoisted(() => ({
  mockLoadBook: vi.fn<() => Book | null>(() => null),
  mockSaveBook: vi.fn()
}));

vi.mock("../../src/state/persistence", () => ({
  loadBook: () => mockLoadBook(),
  saveBook: (book: Book) => mockSaveBook(book)
}));

import App from "../../src/App";
import { openEditorFromShelf } from "../helpers/openEditor";

function createKdpTargetBook(): Book {
  return {
    id: "kdp-target-book",
    title: "KDP Target Book",
    subtitle: "",
    author: "Test Author",
    description: "A local proof cockpit test book.",
    frontMatter: [
      {
        id: "toc",
        kind: "toc",
        title: "Table of Contents",
        includeInExport: true,
        content: []
      }
    ],
    chapters: [
      {
        id: "chapter-1",
        title: "Clean Chapter",
        content: [{ id: "clean-block", type: "paragraph", text: "Clean paragraph" }]
      },
      {
        id: "chapter-2",
        title: "Problem Chapter",
        content: [
          {
            id: "bad-link",
            type: "paragraph",
            text: "Bad link",
            html: 'Bad <a href="javascript:alert(1)">link</a>'
          }
        ]
      }
    ],
    assets: [],
    bookmarks: [],
    versions: [],
    importBatches: [],
    settings: {
      pdf: {
        trimSize: "6x9",
        marginInches: 1,
        readingDirection: "ltr",
        showPageNumbers: true,
        showHeaders: false
      }
    },
    updatedAt: new Date().toISOString()
  };
}

function createReadyBook(): Book {
  return {
    ...createKdpTargetBook(),
    id: "ready-book",
    title: "Ready Book",
    chapters: [
      {
        id: "chapter-ready",
        title: "Chapter One",
        content: [{ id: "body", type: "paragraph", text: "Clean manuscript text.", html: "Clean manuscript text." }]
      }
    ]
  };
}

function createImportReviewBook(): Book {
  const book = createReadyBook();
  return {
    ...book,
    id: "import-review-book",
    chapters: [
      {
        id: "chapter-import",
        title: "Imported Chapter",
        content: [{ id: "short-block", type: "paragraph", text: "Brief note", html: "Brief note" }]
      }
    ],
    importBatches: [
      {
        id: "batch-1",
        sourceName: "draft.docx",
        sourceType: "docx",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: ["chapter-import"],
        assetIds: [],
        diagnostics: {
          summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 2 },
          issues: [
            {
              id: "short-1",
              severity: "info",
              type: "short-chapter",
              title: "Short imported chapter",
              message: "This imported chapter is very short.",
              chapterId: "chapter-import",
              blockId: "short-block"
            }
          ]
        }
      }
    ]
  };
}

describe("RightRail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    mockLoadBook.mockReturnValue(null);
  });

  afterEach(() => {
    cleanup();
  });

  it("opens statistics and KDP cockpit panels", () => {
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Stats"));
    expect(screen.getByRole("heading", { name: "Statistics" })).toBeInTheDocument();
    expect(screen.getByText(/Book words:/)).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("KDP"));
    expect(screen.getByRole("heading", { name: "KDP Proof Cockpit" })).toBeInTheDocument();
    expect(screen.getByLabelText("KDP readiness status")).toHaveTextContent("Blocked for export");
    expect(screen.getByText("Missing author")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Book basics" })).toBeInTheDocument();
    expect(screen.getByText("Add the author name in book settings.")).toBeInTheDocument();
  });

  it("shows cautious ready copy when local checks find no issues", () => {
    mockLoadBook.mockReturnValue(createReadyBook());
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("KDP"));

    expect(screen.getByRole("heading", { name: "KDP Proof Cockpit" })).toBeInTheDocument();
    expect(screen.getByText("Looks ready for export")).toBeInTheDocument();
    expect(screen.getByText("No local KDP issues found.")).toBeInTheDocument();
    expect(screen.queryByText("KDP approved")).not.toBeInTheDocument();
  });

  it("does not crash front matter editor or status bar on dirty text-message entries", () => {
    const book = createReadyBook();
    book.frontMatter[0].content = [
      {
        id: "tm-front",
        type: "text-message",
        entries: [null, { id: "msg-1", sender: "A", direction: "incoming", text: "Visible words" }]
      } as never
    ];
    mockLoadBook.mockReturnValue(book);
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByRole("button", { name: "Table of Contents" }));

    expect(screen.getByText(/Front matter words:/)).toHaveTextContent("Front matter words: 2");
  });

  it("does not crash status bar on dirty front matter list items", () => {
    const book = createReadyBook();
    book.frontMatter[0].content = [
      {
        id: "dirty-list",
        type: "unordered-list",
        items: null
      } as never
    ];
    mockLoadBook.mockReturnValue(book);
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByRole("button", { name: "Table of Contents" }));

    expect(screen.getByText(/Front matter words:/)).toHaveTextContent("Front matter words: 0");
  });

  it("selects and highlights a targeted KDP issue block", async () => {
    mockLoadBook.mockReturnValue(createKdpTargetBook());
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    expect(screen.getByLabelText("Chapter title")).toHaveValue("Clean Chapter");

    fireEvent.click(screen.getByTitle("KDP"));
    const unsafeLinkIssue = screen.getByRole("button", { name: /Unsafe or empty link/i });
    expect(unsafeLinkIssue).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(unsafeLinkIssue);
    expect(unsafeLinkIssue).toHaveAttribute("aria-pressed", "true");

    await waitFor(() => {
      expect(screen.getByLabelText("Chapter title")).toHaveValue("Problem Chapter");
    });

    await waitFor(() => {
      const editor = screen.getByLabelText("Chapter editor");
      const targetBlock = editor.querySelector('[data-block-id="bad-link"]');
      expect(targetBlock).not.toBeNull();
      expect(targetBlock!).toHaveAttribute("data-active-proof", "true");
    });
  });

  it("opens settings from KDP book and export setting issues", async () => {
    const book = createKdpTargetBook();
    book.author = "";
    book.description = "";
    book.settings.pdf.marginInches = 0.25;
    mockLoadBook.mockReturnValue(book);
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("KDP"));
    fireEvent.click(screen.getByRole("button", { name: /Missing author/i }));

    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByLabelText("Author")).toHaveValue("");
    expect(screen.getByLabelText("Book description")).toHaveValue("");
    expect(screen.getByLabelText("Reading direction")).toBeInTheDocument();
  });

  it("filters KDP cockpit issues by severity", () => {
    const book = createKdpTargetBook();
    book.author = "";
    book.description = "";
    book.settings.pdf.readingDirection = "rtl";
    mockLoadBook.mockReturnValue(book);
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("KDP"));

    expect(screen.getByText("Missing author")).toBeInTheDocument();
    expect(screen.getByText("Missing book description")).toBeInTheDocument();
    expect(screen.getByText("RTL paperback support is limited")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter KDP issues"), { target: { value: "warning" } });
    expect(screen.queryByText("Missing author")).not.toBeInTheDocument();
    expect(screen.getByText("Missing book description")).toBeInTheDocument();
    expect(screen.queryByText("RTL paperback support is limited")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter KDP issues"), { target: { value: "info" } });
    expect(screen.queryByText("Missing book description")).not.toBeInTheDocument();
    expect(screen.getByText("RTL paperback support is limited")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter KDP issues"), { target: { value: "error" } });
    expect(screen.getByText("Missing author")).toBeInTheDocument();
    expect(screen.queryByText("Missing book description")).not.toBeInTheDocument();
  });

  it("clears the active KDP issue when changing severity filters", async () => {
    mockLoadBook.mockReturnValue(createKdpTargetBook());
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");
    fireEvent.click(screen.getByTitle("KDP"));

    const unsafeLinkIssue = screen.getByRole("button", { name: /Unsafe or empty link/i });
    fireEvent.click(unsafeLinkIssue);
    expect(unsafeLinkIssue).toHaveAttribute("aria-pressed", "true");

    await waitFor(() => {
      const editor = screen.getByLabelText("Chapter editor");
      expect(editor.querySelector('[data-block-id="bad-link"]')).toHaveAttribute("data-active-proof", "true");
    });

    fireEvent.change(screen.getByLabelText("Filter KDP issues"), { target: { value: "warning" } });
    fireEvent.change(screen.getByLabelText("Filter KDP issues"), { target: { value: "all" } });

    expect(screen.getByRole("button", { name: /Unsafe or empty link/i })).toHaveAttribute("aria-pressed", "false");
    const editor = screen.getByLabelText("Chapter editor");
    expect(editor.querySelector('[data-block-id="bad-link"]')).not.toHaveAttribute("data-active-proof", "true");
  });

  it("keeps KDP filter shortcuts from undoing Book history", () => {
    const book = createKdpTargetBook();
    book.author = "";
    book.description = "";
    mockLoadBook.mockReturnValue(book);
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Settings"));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Updated KDP title" } });
    fireEvent.click(screen.getByTitle("KDP"));

    const issueFilter = screen.getByLabelText("Filter KDP issues");
    fireEvent.change(issueFilter, { target: { value: "warning" } });
    issueFilter.focus();
    fireEvent.keyDown(issueFilter, { key: "z", code: "KeyZ", ctrlKey: true });

    expect(issueFilter).toHaveValue("warning");
    fireEvent.click(screen.getByTitle("Settings"));
    const titleInput = screen.getByLabelText("Main title");
    expect(titleInput).toHaveValue("Updated KDP title");
    fireEvent.keyDown(titleInput, { key: "z", code: "KeyZ", ctrlKey: true });
    expect(titleInput).toHaveValue("KDP Target Book");

    fireEvent.click(screen.getByTitle("KDP"));
    const reopenedFilter = screen.getByLabelText("Filter KDP issues");
    fireEvent.change(reopenedFilter, { target: { value: "warning" } });
    reopenedFilter.focus();
    fireEvent.keyDown(reopenedFilter, { key: "y", code: "KeyY", ctrlKey: true });
    fireEvent.click(screen.getByTitle("Settings"));
    expect(screen.getByLabelText("Main title")).toHaveValue("KDP Target Book");
  });

  it("keeps import report filter shortcuts from undoing Book history", () => {
    mockLoadBook.mockReturnValue(createImportReviewBook());
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Settings"));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Updated import title" } });
    fireEvent.click(screen.getByTitle("Files"));

    const issueFilter = screen.getByLabelText("Filter import report issues");
    fireEvent.change(issueFilter, { target: { value: "info" } });
    issueFilter.focus();
    fireEvent.keyDown(issueFilter, { key: "z", code: "KeyZ", ctrlKey: true });

    expect(issueFilter).toHaveValue("info");
    fireEvent.click(screen.getByTitle("Settings"));
    const titleInput = screen.getByLabelText("Main title");
    expect(titleInput).toHaveValue("Updated import title");
    fireEvent.keyDown(titleInput, { key: "z", code: "KeyZ", ctrlKey: true });
    expect(titleInput).toHaveValue("Ready Book");

    fireEvent.click(screen.getByTitle("Files"));
    const reopenedFilter = screen.getByLabelText("Filter import report issues");
    fireEvent.change(reopenedFilter, { target: { value: "info" } });
    reopenedFilter.focus();
    fireEvent.keyDown(reopenedFilter, { key: "y", code: "KeyY", ctrlKey: true });
    fireEvent.click(screen.getByTitle("Settings"));
    expect(screen.getByLabelText("Main title")).toHaveValue("Ready Book");
  });

  it("keeps manuscript file chooser shortcuts from changing Book history", () => {
    mockLoadBook.mockReturnValue(createReadyBook());
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Settings"));
    fireEvent.change(screen.getByLabelText("Main title"), { target: { value: "Updated file title" } });
    fireEvent.click(screen.getByTitle("Files"));

    const fileInput = screen.getByLabelText("Import manuscript");
    fileInput.focus();
    fireEvent.keyDown(fileInput, { key: "z", code: "KeyZ", ctrlKey: true });
    fireEvent.click(screen.getByTitle("Settings"));
    const titleInput = screen.getByLabelText("Main title");
    expect(titleInput).toHaveValue("Updated file title");

    fireEvent.keyDown(titleInput, { key: "z", code: "KeyZ", ctrlKey: true });
    expect(titleInput).toHaveValue("Ready Book");
    fireEvent.click(screen.getByTitle("Files"));
    const reopenedFileInput = screen.getByLabelText("Import manuscript");
    reopenedFileInput.focus();
    fireEvent.keyDown(reopenedFileInput, { key: "y", code: "KeyY", ctrlKey: true });
    fireEvent.click(screen.getByTitle("Settings"));
    expect(screen.getByLabelText("Main title")).toHaveValue("Ready Book");
  });

  it("shows import review issues in the KDP cockpit and navigates to their target", async () => {
    mockLoadBook.mockReturnValue(createImportReviewBook());
    render(<App />);
    openEditorFromShelf();

    await screen.findByLabelText("Chapter editor");

    fireEvent.click(screen.getByTitle("KDP"));
    expect(screen.getByRole("region", { name: "Links and imports" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Short imported chapter/i }));

    await waitFor(() => {
      expect(screen.getByLabelText("Chapter title")).toHaveValue("Imported Chapter");
    });

    await waitFor(() => {
      const editor = screen.getByLabelText("Chapter editor");
      const targetBlock = editor.querySelector('[data-block-id="short-block"]');
      expect(targetBlock).not.toBeNull();
      expect(targetBlock!).toHaveAttribute("data-active-proof", "true");
    });
  });
});

