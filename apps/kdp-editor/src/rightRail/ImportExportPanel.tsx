import { useState } from "react";
import { FileDropField } from "../app/FileDropField";
import { ExportBookDialog } from "../library/ExportBookDialog";
import { importDiagnosticsToReviewIssues } from "../checks/importReviewIssues";
import { importManuscriptFile, manuscriptImportAccept } from "../import/importFile";
import { useBook } from "../state/BookProvider";
import type { ImportBatch } from "../domain/types";
import { useEditorBridge } from "../editor/EditorBridge";
import { historyShortcutAction } from "../editor/historyShortcuts";

type PanelStatus = {
  kind: "idle" | "working" | "success" | "error";
  message: string;
};

type ImportReportFilter = "all" | "warning" | "info";

function plural(count: number, label: string): string {
  return `${count} ${label}${count === 1 ? "" : "s"}`;
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" && value ? value : fallback;
}

function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function isImportBatch(value: unknown): value is ImportBatch {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function reportIssues(value: unknown): { id: string }[] {
  return Array.isArray(value) ? value.filter((issue): issue is { id: string } => Boolean(issue && typeof issue === "object" && typeof issue.id === "string")) : [];
}

function reportSummary(value: unknown) {
  const summary = value && typeof value === "object" ? (value as { chapterCount?: unknown; imageCount?: unknown; tableCount?: unknown; wordCount?: unknown }) : {};
  return {
    chapterCount: numberValue(summary.chapterCount),
    imageCount: numberValue(summary.imageCount),
    tableCount: numberValue(summary.tableCount),
    wordCount: numberValue(summary.wordCount)
  };
}

type ImportReviewIssue = ReturnType<typeof importDiagnosticsToReviewIssues>[number];

function ImportReportList({
  batches,
  reviewIssueById,
  onNavigate,
  onClearActiveIssue
}: {
  batches: ImportBatch[];
  reviewIssueById: Map<string, ImportReviewIssue>;
  onNavigate: (issue: ImportReviewIssue) => void;
  onClearActiveIssue: () => void;
}) {
  const [issueFilter, setIssueFilter] = useState<ImportReportFilter>("all");
  const [activeIssueId, setActiveIssueId] = useState<string | null>(null);
  const [expandedBatchIds, setExpandedBatchIds] = useState<Set<string>>(() => new Set());
  const reportBatches = batches
    .filter((batch) => batch.diagnostics && typeof batch.diagnostics === "object")
    .sort((a, b) => new Date(stringValue(b.createdAt)).getTime() - new Date(stringValue(a.createdAt)).getTime())
    .slice(0, 3);
  if (!reportBatches.length) return null;

  return (
    <div className="import-report-list" aria-label="Import reports">
      <h3>Import report</h3>
      <label className="import-report-filter">
        <span>Filter import report issues</span>
        <select
          aria-label="Filter import report issues"
          value={issueFilter}
          onKeyDown={(event) => {
            if (historyShortcutAction(event)) event.preventDefault();
          }}
          onChange={(event) => {
            setIssueFilter(event.currentTarget.value as ImportReportFilter);
            setActiveIssueId(null);
            onClearActiveIssue();
          }}
        >
          <option value="all">All issues</option>
          <option value="warning">Warnings only</option>
          <option value="info">Info only</option>
        </select>
      </label>
      {reportBatches.map((batch) => {
        const diagnostics = batch.diagnostics;
        if (!diagnostics || typeof diagnostics !== "object") return null;
        const sourceName = stringValue(batch.sourceName, "Imported file");
        const summary = reportSummary(diagnostics.summary);
        const reviewIssues = reportIssues(diagnostics.issues)
          .map((issue) => reviewIssueById.get(`import-${batch.id}-${issue.id}`))
          .filter((issue): issue is ImportReviewIssue => Boolean(issue));
        const warningCount = reviewIssues.filter((issue) => issue.severity === "warning").length;
        const infoCount = reviewIssues.filter((issue) => issue.severity === "info").length;
        const filteredIssues = reviewIssues.filter((issue) => issueFilter === "all" || issue.severity === issueFilter);
        const isExpanded = expandedBatchIds.has(batch.id);
        const visibleIssues = isExpanded ? filteredIssues : filteredIssues.slice(0, 5);
        const hasHiddenIssues = filteredIssues.length > 5;
        return (
          <article className="import-report" key={batch.id}>
            <div className="import-report-header">
              <strong>{sourceName}</strong>
              <div className="import-report-counts">
                <span>{plural(warningCount, "warning")}</span>
                <span>{plural(infoCount, "info")}</span>
              </div>
            </div>
            <dl className="import-report-summary">
              <div>
                <dt>Chapters</dt>
                <dd>{plural(summary.chapterCount, "chapter")}</dd>
              </div>
              <div>
                <dt>Images</dt>
                <dd>{plural(summary.imageCount, "image")}</dd>
              </div>
              <div>
                <dt>Tables</dt>
                <dd>{plural(summary.tableCount, "table")}</dd>
              </div>
              <div>
                <dt>Words</dt>
                <dd>{plural(summary.wordCount, "word")}</dd>
              </div>
            </dl>
            {visibleIssues.length ? (
              <ul className="import-report-issues">
                {visibleIssues.map((issue) => {
                  const isActiveIssue = activeIssueId === issue.id;
                  return (
                    <li key={issue.id}>
                      {issue.target ? (
                        <button
                          aria-pressed={isActiveIssue}
                          className={`import-report-issue-button ${isActiveIssue ? "selected" : ""}`}
                          type="button"
                          onClick={() => {
                            setActiveIssueId(issue.id);
                            onNavigate(issue);
                          }}
                        >
                          <strong>{issue.title}</strong>
                          <span>{issue.message}</span>
                        </button>
                      ) : (
                        <>
                          <strong>{issue.title}</strong>
                          <span>{issue.message}</span>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>{issueFilter === "all" ? "No import issues found." : "No import issues match this filter."}</p>
            )}
            {hasHiddenIssues ? (
              <button
                type="button"
                className="import-report-expand-button"
                aria-label={isExpanded ? `Show fewer issues for ${sourceName}` : `Show all ${filteredIssues.length} issues for ${sourceName}`}
                onClick={() =>
                  setExpandedBatchIds((current) => {
                    const next = new Set(current);
                    if (next.has(batch.id)) {
                      next.delete(batch.id);
                    } else {
                      next.add(batch.id);
                    }
                    return next;
                  })
                }
              >
                {isExpanded ? "Show fewer" : `Show all ${filteredIssues.length}`}
              </button>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}

export function ImportExportPanel() {
  const { book, dispatch, setMode, setSelectedChapterId } = useBook();
  const { setActiveProofBlockId } = useEditorBridge();
  const [status, setStatus] = useState<PanelStatus>({ kind: "idle", message: "" });
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const importBatches = Array.isArray(book.importBatches) ? book.importBatches.filter(isImportBatch) : [];
  const importReviewIssues = importDiagnosticsToReviewIssues(book);
  const importReviewIssueById = new Map(importReviewIssues.map((issue) => [issue.id, issue]));

  function navigateToImportIssue(issue: ReturnType<typeof importDiagnosticsToReviewIssues>[number]) {
    if (!issue.target) return;
    setMode("chapter");
    setSelectedChapterId(issue.target.chapterId);
    setActiveProofBlockId(issue.target.blockId ?? null);
  }

  async function runPanelTask(label: string, task: () => Promise<string>) {
    setBusyLabel(label);
    setStatus({ kind: "working", message: `${label}...` });
    try {
      setStatus({ kind: "success", message: await task() });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : `${label} failed` });
    } finally {
      setBusyLabel(null);
    }
  }

  async function importFile(file: File): Promise<string> {
    const imported = await importManuscriptFile(file);
    dispatch({ type: "append-import", chapters: imported.chapters, assets: imported.assets, batch: imported.batch });
    return imported.message;
  }

  return (
    <div className="rail-panel">
      <h2>Import &amp; Export</h2>
      <section className="rail-panel-section">
        <h3>Import a manuscript</h3>
        <FileDropField
          inputLabel="Import manuscript"
          accept={manuscriptImportAccept}
          disabled={Boolean(busyLabel)}
          title="Add chapters from a file"
          hint="Word (.docx, .doc), PDF, EPUB, Markdown or plain text"
          onInputKeyDown={(event) => {
            if (historyShortcutAction(event)) event.preventDefault();
          }}
          onFile={(file) => void runPanelTask(`Importing ${file.name}`, () => importFile(file))}
        />
        {status.kind !== "idle" && (
          <p className={`panel-status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
            {status.message}
          </p>
        )}
        <ImportReportList
          batches={importBatches}
          reviewIssueById={importReviewIssueById}
          onNavigate={navigateToImportIssue}
          onClearActiveIssue={() => setActiveProofBlockId(null)}
        />
        {importBatches.map((batch) => (
          <button
            key={batch.id}
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() => dispatch({ type: "delete-import-batch", batchId: batch.id })}
          >
            Delete import: {stringValue(batch.sourceName, "Imported file")}
          </button>
        ))}
      </section>
      <section className="rail-panel-section export-launch">
        <h3>Export the book</h3>
        <p>Save as PDF, Word, EPUB or Markdown. You choose the page size and design each time you export.</p>
        <button type="button" className="primary" disabled={Boolean(busyLabel)} onClick={() => setExportOpen(true)}>
          Export book...
        </button>
      </section>
      {exportOpen ? (
        <ExportBookDialog
          book={book}
          onClose={() => setExportOpen(false)}
          onRememberChoices={(pdf) => dispatch({ type: "update-settings", settings: { ...book.settings, pdf } })}
        />
      ) : null}
    </div>
  );
}
