import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { openEditorFromShelf } from "../helpers/openEditor";
import { BookProvider } from "../../src/state/BookProvider";
import { ImportExportPanel } from "../../src/rightRail/ImportExportPanel";
import { createBlankBook } from "../../src/domain/createBlankBook";
import type { ImportBatch, Book } from "../../src/domain/types";
import { WorkspaceLayout } from "../../src/app/WorkspaceLayout";
import { EditorBridgeProvider } from "../../src/editor/EditorBridge";

describe("ImportExportPanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockDownload() {
    const createObjectUrl = vi.fn().mockReturnValue("blob:project-backup");
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectUrl
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn()
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    return createObjectUrl;
  }


  it("uploads DOCX files and appends the parsed import batch", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        html: "<h1>Imported Chapter</h1><p>From DOCX</p>",
        messages: ["Unrecognized paragraph style: Mystery"]
      })
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Files"));
    const input = screen.getByLabelText("Import manuscript");
    const file = new File(["fake docx"], "draft.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText("Delete import: draft.docx")).toBeInTheDocument();
    expect(screen.getByText("Import report")).toBeInTheDocument();
    expect(screen.getByText("draft.docx")).toBeInTheDocument();
    expect(screen.getByText("1 chapter")).toBeInTheDocument();
    expect(screen.getByText("0 images")).toBeInTheDocument();
    expect(screen.getByText("0 tables")).toBeInTheDocument();
    expect(screen.getByText("2 words")).toBeInTheDocument();
    expect(screen.getByText("1 warning")).toBeInTheDocument();
    expect(screen.getByText("DOCX conversion note")).toBeInTheDocument();
    expect(screen.getByText("Unrecognized paragraph style: Mystery")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/import/docx", expect.objectContaining({ method: "POST" }));
  });

  it("shows DOCX import API errors without appending an import batch", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ error: "The file could not be parsed" })
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Files"));
    const input = screen.getByLabelText("Import manuscript");
    const file = new File(["bad docx"], "broken.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("DOCX import failed: The file could not be parsed");
    expect(screen.queryByText("Delete import: broken.docx")).not.toBeInTheDocument();
  });

  it("shows PDF export API errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ error: "PDF renderer is unavailable" })
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Files"));
    fireEvent.click(screen.getByRole("button", { name: "Export book..." }));
    expect(screen.getByRole("dialog", { name: "Export book" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("PDF export failed: PDF renderer is unavailable");
    expect(fetchMock).toHaveBeenCalledWith("/api/export/pdf", expect.objectContaining({ method: "POST" }));
  });

  it("uses a safe export filename when the book title is dirty", async () => {
    mockDownload();
    const anchors: HTMLAnchorElement[] = [];
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName, options) => {
      const element = createElement(tagName, options);
      if (tagName === "a") anchors.push(element as HTMLAnchorElement);
      return element;
    });
    const book = createBlankBook();
    book.title = { dirty: true } as never;

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ImportExportPanel />
        </EditorBridgeProvider>
      </BookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Export book..." }));
    expect(screen.getByRole("dialog", { name: "Export book" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Markdown/ }));
    fireEvent.click(screen.getByRole("button", { name: "Export Markdown" }));

    expect(await screen.findByText("Saved book.md to your downloads.")).toBeInTheDocument();
    expect(anchors[0].download).toBe("book.md");
  });

  it("does not render a report and remains compatible when a batch has no diagnostics", () => {
    const book: Book = {
      ...createBlankBook(),
      importBatches: [
        {
          id: "old-batch",
          sourceName: "legacy.md",
          sourceType: "markdown",
          createdAt: new Date().toISOString(),
          chapterIds: [],
          assetIds: []
        }
      ]
    };

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ImportExportPanel />
        </EditorBridgeProvider>
      </BookProvider>
    );

    expect(screen.queryByText("Import report")).not.toBeInTheDocument();
    expect(screen.queryByText("legacy.md")).not.toBeInTheDocument();

    const deleteBtn = screen.getByRole("button", { name: "Delete import: legacy.md" });
    expect(deleteBtn).toBeInTheDocument();
    expect(deleteBtn).not.toBeDisabled();
  });

  it("does not crash on dirty import batch collections", () => {
    const book = createBlankBook();
    book.importBatches = null as never;

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ImportExportPanel />
        </EditorBridgeProvider>
      </BookProvider>
    );

    expect(screen.queryByText("Import report")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export book..." })).toBeInTheDocument();
  });

  it("does not crash on dirty import diagnostics", () => {
    const book = createBlankBook();
    book.importBatches = [
      {
        id: "dirty-batch",
        sourceName: null,
        sourceType: "markdown",
        createdAt: "2026-06-21T00:00:00.000Z",
        chapterIds: [],
        assetIds: [],
        diagnostics: { summary: null, issues: null }
      }
    ] as never;

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ImportExportPanel />
        </EditorBridgeProvider>
      </BookProvider>
    );

    expect(screen.getByText("Import report")).toBeInTheDocument();
    expect(screen.getAllByText("Imported file")[0]).toBeInTheDocument();
    expect(screen.getByText("0 chapters")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete import: Imported file" })).toBeInTheDocument();
  });

  it("displays recent diagnostic reports in reverse chronological order", () => {
    const now = new Date();
    const batchOlder: ImportBatch = {
      id: "older-batch",
      sourceName: "older.md",
      sourceType: "markdown",
      createdAt: new Date(now.getTime() - 10000).toISOString(),
      chapterIds: [],
      assetIds: [],
      diagnostics: {
        summary: { chapterCount: 2, imageCount: 1, tableCount: 0, wordCount: 500 },
        issues: [
          {
            id: "issue-older",
            severity: "warning",
            type: "short-chapter",
            title: "Short Chapter in Older",
            message: "Older batch has a short chapter"
          }
        ]
      }
    };

    const batchNewer: ImportBatch = {
      id: "newer-batch",
      sourceName: "newer.md",
      sourceType: "markdown",
      createdAt: now.toISOString(),
      chapterIds: [],
      assetIds: [],
      diagnostics: {
        summary: { chapterCount: 5, imageCount: 2, tableCount: 1, wordCount: 1200 },
        issues: [
          {
            id: "issue-newer",
            severity: "warning",
            type: "complex-table",
            title: "Complex Table in Newer",
            message: "Newer batch has a complex table"
          }
        ]
      }
    };

    const book: Book = {
      ...createBlankBook(),
      importBatches: [batchOlder, batchNewer]
    };

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ImportExportPanel />
        </EditorBridgeProvider>
      </BookProvider>
    );

    expect(screen.getByText("Import report")).toBeInTheDocument();
    expect(screen.getByText("newer.md")).toBeInTheDocument();
    expect(screen.getByText("5 chapters")).toBeInTheDocument();
    expect(screen.getByText("2 images")).toBeInTheDocument();
    expect(screen.getByText("1 table")).toBeInTheDocument();
    expect(screen.getByText("1200 words")).toBeInTheDocument();
    expect(screen.getByText("Complex Table in Newer")).toBeInTheDocument();

    expect(screen.getByText("older.md")).toBeInTheDocument();
    expect(screen.getByText("2 chapters")).toBeInTheDocument();
    expect(screen.getByText("500 words")).toBeInTheDocument();
    expect(screen.getByText("Short Chapter in Older")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Delete import: older.md" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete import: newer.md" })).toBeInTheDocument();
  });

  it("filters import report issues by severity", () => {
    const batch: ImportBatch = {
      id: "mixed-batch",
      sourceName: "mixed.md",
      sourceType: "markdown",
      createdAt: new Date().toISOString(),
      chapterIds: [],
      assetIds: [],
      diagnostics: {
        summary: { chapterCount: 1, imageCount: 1, tableCount: 1, wordCount: 120 },
        issues: [
          {
            id: "warning-issue",
            severity: "warning",
            type: "page-artifact",
            title: "Possible page artifact",
            message: "Page 12 looks like imported page furniture."
          },
          {
            id: "info-issue",
            severity: "info",
            type: "short-chapter",
            title: "Short imported chapter",
            message: "This imported chapter is very short."
          }
        ]
      }
    };

    const book: Book = {
      ...createBlankBook(),
      importBatches: [batch]
    };

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ImportExportPanel />
        </EditorBridgeProvider>
      </BookProvider>
    );

    expect(screen.getByText("Possible page artifact")).toBeInTheDocument();
    expect(screen.getByText("Short imported chapter")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter import report issues"), { target: { value: "warning" } });
    expect(screen.getByText("Possible page artifact")).toBeInTheDocument();
    expect(screen.queryByText("Short imported chapter")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter import report issues"), { target: { value: "info" } });
    expect(screen.queryByText("Possible page artifact")).not.toBeInTheDocument();
    expect(screen.getByText("Short imported chapter")).toBeInTheDocument();
  });

  it("counts only visible import report issues after stale targets are filtered", () => {
    const book: Book = {
      ...createBlankBook(),
      chapters: [
        {
          id: "chapter-live",
          title: "Live Chapter",
          content: [{ id: "block-live", type: "paragraph", text: "Live text" }]
        }
      ],
      importBatches: [
        {
          id: "stale-batch",
          sourceName: "stale.md",
          sourceType: "markdown",
          createdAt: new Date().toISOString(),
          chapterIds: ["missing-chapter"],
          assetIds: [],
          diagnostics: {
            summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 12 },
            issues: [
              {
                id: "stale-warning",
                severity: "warning",
                type: "page-artifact",
                title: "Stale page artifact",
                message: "This target no longer exists.",
                chapterId: "missing-chapter",
                blockId: "missing-block"
              },
              {
                id: "live-info",
                severity: "info",
                type: "short-chapter",
                title: "Short imported chapter",
                message: "This imported chapter is short."
              }
            ]
          }
        }
      ]
    };

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ImportExportPanel />
        </EditorBridgeProvider>
      </BookProvider>
    );

    expect(screen.getByText("stale.md")).toBeInTheDocument();
    expect(screen.getByText("0 warnings")).toBeInTheDocument();
    expect(screen.getByText("1 info")).toBeInTheDocument();
    expect(screen.queryByText("Stale page artifact")).not.toBeInTheDocument();
    expect(screen.getByText("Short imported chapter")).toBeInTheDocument();
  });

  it("expands long import reports beyond the first five issues", () => {
    const issues = Array.from({ length: 6 }, (_, index) => ({
      id: `issue-${index + 1}`,
      severity: "warning" as const,
      type: "page-artifact" as const,
      title: `Imported issue ${index + 1}`,
      message: `Imported issue message ${index + 1}`
    }));

    const book: Book = {
      ...createBlankBook(),
      importBatches: [
        {
          id: "long-batch",
          sourceName: "long.md",
          sourceType: "markdown",
          createdAt: new Date().toISOString(),
          chapterIds: [],
          assetIds: [],
          diagnostics: {
            summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 600 },
            issues
          }
        }
      ]
    };

    render(
      <BookProvider initialBook={book}>
        <EditorBridgeProvider>
          <ImportExportPanel />
        </EditorBridgeProvider>
      </BookProvider>
    );

    expect(screen.getByText("Imported issue 1")).toBeInTheDocument();
    expect(screen.getByText("Imported issue 5")).toBeInTheDocument();
    expect(screen.queryByText("Imported issue 6")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show all 6 issues for long.md" }));
    expect(screen.getByText("Imported issue 6")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show fewer issues for long.md" }));
    expect(screen.queryByText("Imported issue 6")).not.toBeInTheDocument();
  });

  it("navigates targeted import diagnostics to the manuscript block", async () => {
    const book = createBlankBook();
    const reviewBook: Book = {
      ...book,
      chapters: [
        {
          id: "chapter-one",
          title: "Chapter One",
          content: [{ id: "block-one", type: "paragraph", text: "First chapter" }]
        },
        {
          id: "chapter-two",
          title: "Chapter Two",
          content: [{ id: "block-target", type: "paragraph", text: "Page 12" }]
        }
      ],
      importBatches: [
        {
          id: "batch-1",
          sourceName: "diagnostics.md",
          sourceType: "markdown",
          createdAt: "2026-06-21T00:00:00.000Z",
          chapterIds: ["chapter-two"],
          assetIds: [],
          diagnostics: {
            summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 2 },
            issues: [
              {
                id: "issue-page",
                severity: "warning",
                type: "page-artifact",
                title: "Possible page artifact",
                message: "Page 12 looks like imported page furniture.",
                chapterId: "chapter-two",
                blockId: "block-target"
              },
              {
                id: "converter-1",
                severity: "warning",
                type: "converter-message",
                title: "DOCX conversion note",
                message: "Unrecognized paragraph style"
              }
            ]
          }
        }
      ]
    };

    render(
      <BookProvider initialBook={reviewBook}>
        <WorkspaceLayout />
      </BookProvider>
    );

    fireEvent.click(screen.getByTitle("Files"));

    expect(screen.queryByRole("button", { name: /DOCX conversion note/ })).not.toBeInTheDocument();
    const pageArtifactIssue = screen.getByRole("button", { name: /Possible page artifact/ });
    expect(pageArtifactIssue).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(pageArtifactIssue);
    expect(pageArtifactIssue).toHaveAttribute("aria-pressed", "true");

    expect(await screen.findByDisplayValue("Chapter Two")).toBeInTheDocument();
    const editor = await screen.findByLabelText("Chapter editor");
    const targetBlock = editor.querySelector('[data-block-id="block-target"]');
    expect(targetBlock).toHaveAttribute("data-active-proof", "true");
  });

  it("clears the active import report issue when changing severity filters", async () => {
    const book = createBlankBook();
    const reviewBook: Book = {
      ...book,
      chapters: [
        {
          id: "chapter-target",
          title: "Imported Chapter",
          content: [{ id: "block-target", type: "paragraph", text: "Page 12" }]
        }
      ],
      importBatches: [
        {
          id: "batch-1",
          sourceName: "diagnostics.md",
          sourceType: "markdown",
          createdAt: "2026-06-21T00:00:00.000Z",
          chapterIds: ["chapter-target"],
          assetIds: [],
          diagnostics: {
            summary: { chapterCount: 1, imageCount: 0, tableCount: 0, wordCount: 2 },
            issues: [
              {
                id: "issue-page",
                severity: "warning",
                type: "page-artifact",
                title: "Possible page artifact",
                message: "Page 12 looks like imported page furniture.",
                chapterId: "chapter-target",
                blockId: "block-target"
              },
              {
                id: "issue-info",
                severity: "info",
                type: "short-chapter",
                title: "Short imported chapter",
                message: "This imported chapter is very short."
              }
            ]
          }
        }
      ]
    };

    render(
      <BookProvider initialBook={reviewBook}>
        <WorkspaceLayout />
      </BookProvider>
    );

    fireEvent.click(screen.getByTitle("Files"));
    const pageArtifactIssue = screen.getByRole("button", { name: /Possible page artifact/ });
    fireEvent.click(pageArtifactIssue);
    expect(pageArtifactIssue).toHaveAttribute("aria-pressed", "true");

    const editor = await screen.findByLabelText("Chapter editor");
    expect(editor.querySelector('[data-block-id="block-target"]')).toHaveAttribute("data-active-proof", "true");

    fireEvent.change(screen.getByLabelText("Filter import report issues"), { target: { value: "info" } });
    fireEvent.change(screen.getByLabelText("Filter import report issues"), { target: { value: "warning" } });

    expect(screen.getByRole("button", { name: /Possible page artifact/ })).toHaveAttribute("aria-pressed", "false");
    expect(editor.querySelector('[data-block-id="block-target"]')).not.toHaveAttribute("data-active-proof", "true");
  });
});
