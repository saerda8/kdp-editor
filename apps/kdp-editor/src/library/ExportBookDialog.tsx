import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { Book, BookTheme, ChapterTitleStyle, PdfSettings, SceneBreakStyle, TrimSize } from "../domain/types";
import { summarizeBookWords } from "../domain/wordCount";
import { estimatePageCount, resolveLayout, themeOptions, trimSizeGroups, trimSizeOptions } from "../export/bookLayout";
import { renderPagePreviewHtml, renderPrintBookHtml } from "../export/printBook";
import { PdfPageViewer } from "./PdfPageViewer";
import "./exportDialog.css";
import { exportDocxBlob } from "../export/docxExport";
import { exportEpubBlob } from "../export/epubExport";
import { exportMarkdown } from "../export/markdownExport";
import { errorMessageFromResponse } from "../import/importFile";

export type ExportFormat = "pdf" | "docx" | "epub" | "markdown";

const formats: { id: ExportFormat; label: string; detail: string }[] = [
  { id: "pdf", label: "PDF", detail: "Typeset pages for print or screen" },
  { id: "docx", label: "Word", detail: "Editable .docx with the same layout" },
  { id: "epub", label: "E-book", detail: "EPUB for Kindle and e-readers" },
  { id: "markdown", label: "Markdown", detail: "Plain .md text with # and ** marks" }
];

const formatExtension: Record<ExportFormat, string> = { pdf: "pdf", docx: "docx", epub: "epub", markdown: "md" };

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Give the browser time to start the download before the file data is released.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function safeFileName(book: Book): string {
  const name = stringValue(book.exportBaseName).trim() || stringValue(book.title).trim() || "book";
  return name.replace(/[\\/:*?"<>|]+/g, "-");
}

function formatInches(value: number): string {
  return `${Number(value.toFixed(2))} in`;
}

async function renderPdf(book: Book): Promise<Blob> {
  const response = await fetch("/api/export/pdf", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ html: renderPrintBookHtml(book), paginate: true })
  });
  if (!response.ok) throw new Error(await errorMessageFromResponse(response, "PDF export failed"));
  return response.blob();
}

/**
 * Export window opened from the bookshelf. Every export picks its own size and design;
 * the last choices are remembered only as a starting point for the next export.
 */
export function ExportBookDialog({
  book,
  onClose,
  onRememberChoices
}: {
  book: Book;
  onClose: () => void;
  onRememberChoices: (pdf: PdfSettings) => void;
}) {
  const savedPdf = (book.settings?.pdf ?? {}) as Partial<PdfSettings>;
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [choices, setChoices] = useState<PdfSettings>({
    trimSize: "6x9",
    marginInches: 0.75,
    readingDirection: "ltr",
    showPageNumbers: true,
    showHeaders: true,
    dropCaps: true,
    ...savedPdf
  } as PdfSettings);
  const [previewPdf, setPreviewPdf] = useState<Blob | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [previewPageIndex, setPreviewPageIndex] = useState<0 | 1>(0);
  const [status, setStatus] = useState<{ kind: "idle" | "working" | "success" | "error"; message: string }>({ kind: "idle", message: "" });
  const wordCount = useMemo(() => summarizeBookWords(book).totalWords, [book]);
  const layout = resolveLayout(choices, wordCount);
  const pages = estimatePageCount(wordCount, layout.trim, layout.fontSizePt);
  const isPrintSize = layout.trim.kind === "print";
  const usesPages = format === "pdf" || format === "docx";
  const busy = status.kind === "working";

  // Put keyboard focus inside the window so Tab starts here, and let Esc close it from anywhere.
  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || busy) return;
      event.preventDefault();
      if (previewPdf) setPreviewPdf(null);
      else onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, onClose, previewPdf]);
  const update = (patch: Partial<PdfSettings>) => setChoices((current) => ({ ...current, ...patch }));

  // Exports read layout from the book, so build a copy that carries this export's choices.
  const bookForExport = (): Book => ({ ...book, settings: { ...book.settings, pdf: choices } });
  // Rebuilding the page preview on every click would stutter; let React catch up after quick changes.
  const deferredChoices = useDeferredValue(choices);
  const previewPages = useMemo(() => {
    const previewBook: Book = { ...book, settings: { ...book.settings, pdf: deferredChoices } };
    return [renderPagePreviewHtml(previewBook, 0), renderPagePreviewHtml(previewBook, 1)];
  }, [book, deferredChoices]);
  // Scale the page to fit the preview column; the frame keeps the real width-to-height ratio.
  const previewPage = previewPages[previewPageIndex];
  const previewScale = Math.min(280 / previewPage.widthPx, 360 / previewPage.heightPx);

  async function runExport(preview: boolean) {
    setStatus({ kind: "working", message: preview ? "Laying out the pages..." : "Preparing your file..." });
    try {
      const exportBook = bookForExport();
      // Only a real download becomes the starting point for next time; a preview changes nothing.
      if (!preview) onRememberChoices(choices);
      const fileName = `${safeFileName(book)}.${formatExtension[format]}`;
      if (format === "pdf") {
        const blob = await renderPdf(exportBook);
        if (preview) {
          setPreviewPdf(blob);
          setStatus({ kind: "idle", message: "" });
          return;
        }
        downloadBlob(blob, fileName);
      } else if (format === "docx") {
        downloadBlob(await exportDocxBlob(exportBook), fileName);
      } else if (format === "epub") {
        downloadBlob(await exportEpubBlob(exportBook), fileName);
      } else {
        downloadBlob(new Blob([exportMarkdown(exportBook)], { type: "text/markdown" }), fileName);
      }
      setStatus({ kind: "success", message: `Saved ${fileName} to your downloads.` });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error && error.message ? error.message : "Export failed. Try again." });
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        className="book-settings-modal export-book-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Export book"
      >
        <div className="modal-header">
          <div>
            <h2>Export “{stringValue(book.title).trim() || "Untitled Book"}”</h2>
            <p>Choose a file type, page size and design. Each export can use different choices — your manuscript stays the same.</p>
          </div>
          <button ref={closeButtonRef} type="button" className="modal-close-button" aria-label="Close export" title="Close" disabled={busy} onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="modal-body export-dialog-body" inert={previewPdf ? true : undefined}>
          <div className="export-dialog-options">
            <div className="export-field">
              <span className="export-field-label">File type</span>
              <div className="export-format-grid" role="radiogroup" aria-label="File type">
                {formats.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={format === item.id}
                    className={format === item.id ? "active" : ""}
                    onClick={() => setFormat(item.id)}
                  >
                    <strong>{item.label}</strong>
                    <small>{item.detail}</small>
                  </button>
                ))}
              </div>
            </div>

            {format === "markdown" ? (
              <p className="export-meta">Markdown is plain text: headings, bold and lists keep their # and ** marks so any text editor can open it.</p>
            ) : (
              <>
                {usesPages ? (
                  <label className="export-field">
                    <span className="export-field-label">Page size</span>
                    <select aria-label="Page size" value={layout.trim.id} onChange={(event) => update({ trimSize: event.currentTarget.value as TrimSize })}>
                      {trimSizeGroups.map((group) => (
                        <optgroup key={group.kind} label={group.label}>
                          {trimSizeOptions
                            .filter((option) => option.kind === group.kind)
                            .map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.label} — {option.note}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                ) : null}

                <div className="export-field">
                  <span className="export-field-label">Design</span>
                  <div className="theme-grid" role="radiogroup" aria-label="Design">
                    {themeOptions.map((theme) => (
                      <button
                        key={theme.id}
                        type="button"
                        role="radio"
                        aria-checked={layout.theme.id === theme.id}
                        className={`theme-card theme-card-${theme.id} ${layout.theme.id === theme.id ? "active" : ""}`}
                        title={theme.description}
                        onClick={() => update({ theme: theme.id as BookTheme })}
                      >
                        <span className="theme-sample" style={{ fontFamily: theme.headingFont }}>
                          <em>{theme.chapterLabelCase === "uppercase" ? "CHAPTER ONE" : "Chapter One"}</em>
                          <b>Aa</b>
                        </span>
                        <span className="theme-name">{theme.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="export-two-col">
                  <label className="export-field">
                    <span className="export-field-label">Text size</span>
                    <select aria-label="Text size" value={String(layout.fontSizePt)} onChange={(event) => update({ fontSizePt: Number(event.currentTarget.value) })}>
                      {[9, 10, 10.5, 11, 11.5, 12, 13, 14].map((size) => (
                        <option key={size} value={size}>{size} pt</option>
                      ))}
                    </select>
                  </label>
                  <label className="export-field">
                    <span className="export-field-label">Line spacing</span>
                    <select aria-label="Line spacing" value={String(layout.lineSpacing)} onChange={(event) => update({ lineSpacing: Number(event.currentTarget.value) })}>
                      {[1.2, 1.3, 1.4, 1.5, 1.6, 1.8].map((spacing) => (
                        <option key={spacing} value={spacing}>{spacing}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="export-two-col">
                  <label className="export-field">
                    <span className="export-field-label">Chapter titles</span>
                    <select aria-label="Chapter titles" value={layout.chapterTitleStyle} onChange={(event) => update({ chapterTitleStyle: event.currentTarget.value as ChapterTitleStyle })}>
                      <option value="number-and-title">Chapter One + title</option>
                      <option value="title-only">Title only</option>
                      <option value="number-only">Chapter One only</option>
                    </select>
                  </label>
                  <label className="export-field">
                    <span className="export-field-label">Scene breaks</span>
                    <select aria-label="Scene breaks" value={layout.sceneBreakStyle} onChange={(event) => update({ sceneBreakStyle: event.currentTarget.value as SceneBreakStyle })}>
                      <option value="theme">Design ornament</option>
                      <option value="asterisks">* * *</option>
                      <option value="ornament">Fleuron ❦</option>
                      <option value="blank">Blank line</option>
                    </select>
                  </label>
                </div>

                <div className="export-toggles">
                  <label className="checkbox-label toggle-label">
                    <input type="checkbox" className="toggle-switch" checked={layout.dropCaps} onChange={(event) => update({ dropCaps: event.currentTarget.checked })} />
                    Large first letter in each chapter
                  </label>
                  {usesPages ? (
                    <>
                      <label className="checkbox-label toggle-label">
                        <input type="checkbox" className="toggle-switch" checked={layout.showHeaders} onChange={(event) => update({ showHeaders: event.currentTarget.checked })} />
                        Header (author and chapter name)
                      </label>
                      <label className="checkbox-label toggle-label">
                        <input type="checkbox" className="toggle-switch" checked={layout.showPageNumbers} onChange={(event) => update({ showPageNumbers: event.currentTarget.checked })} />
                        Page numbers in the footer
                      </label>
                    </>
                  ) : null}
                  {format === "pdf" && isPrintSize ? (
                    <label className="checkbox-label toggle-label">
                      <input type="checkbox" className="toggle-switch" checked={layout.chaptersStartOnRight} onChange={(event) => update({ chaptersStartOnRight: event.currentTarget.checked })} />
                      Start chapters on a right-hand page
                    </label>
                  ) : null}
                  <label className="checkbox-label toggle-label">
                    <input type="checkbox" className="toggle-switch" checked={layout.justify} onChange={(event) => update({ justify: event.currentTarget.checked })} />
                    Even text edges (justified)
                  </label>
                </div>
              </>
            )}
          </div>

          {format !== "markdown" ? (
            <aside className="export-page-preview" aria-label="Page preview">
              <div className="export-preview-tabs" role="tablist" aria-label="Preview page">
                {(["Chapter opening", "Next page"] as const).map((label, index) => (
                  <button
                    key={label}
                    type="button"
                    role="tab"
                    aria-selected={previewPageIndex === index}
                    className={previewPageIndex === index ? "active" : ""}
                    onClick={() => setPreviewPageIndex(index as 0 | 1)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="export-spread">
                <div
                  className="export-page-frame"
                  style={{ width: Math.round(previewPage.widthPx * previewScale), height: Math.round(previewPage.heightPx * previewScale) }}
                >
                  <iframe
                    title={previewPageIndex === 0 ? "Chapter opening page" : "Next page"}
                    srcDoc={previewPage.html}
                    sandbox=""
                    tabIndex={-1}
                    style={{ width: previewPage.widthPx, height: previewPage.heightPx, transform: `scale(${previewScale})` }}
                  />
                </div>
              </div>
              <p className="export-preview-caption">
                <strong>{usesPages ? layout.trim.label : "E-book"}</strong>
                {usesPages ? (
                  <>
                    {layout.trim.kind === "screen" ? `${layout.trim.widthIn} × ${layout.trim.heightIn} in paper · ` : ""}about {pages} pages
                    <br />
                    The dashed box is where text goes; the space around it is the margin.
                    <br />
                    Inside {formatInches(layout.gutterIn)} · outside {formatInches(layout.outsideMarginIn)}
                    {isPrintSize ? " · meets Amazon KDP minimums" : ""}
                  </>
                ) : (
                  <>Readers can change the text size; the design, chapter openings and first letters are kept.</>
                )}
              </p>
            </aside>
          ) : null}
        </div>

        {status.kind !== "idle" ? (
          <p className={`panel-status export-dialog-status ${status.kind}`} role={status.kind === "error" ? "alert" : "status"}>
            {status.message}
          </p>
        ) : null}

        {previewPdf ? (
          <PdfPageViewer
            pdf={previewPdf}
            onClose={() => setPreviewPdf(null)}
            onDownload={() => {
              onRememberChoices(choices);
              downloadBlob(previewPdf, `${safeFileName(book)}.pdf`);
              setPreviewPdf(null);
              setStatus({ kind: "success", message: `Saved ${safeFileName(book)}.pdf to your downloads.` });
            }}
          />
        ) : null}

        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {format === "pdf" ? (
            <button type="button" disabled={busy} onClick={() => void runExport(true)}>
              Preview pages
            </button>
          ) : null}
          <button type="button" className="primary" disabled={busy} onClick={() => void runExport(false)}>
            {busy ? "Working..." : `Export ${formats.find((item) => item.id === format)?.label}`}
          </button>
        </div>
      </section>
    </div>
  );
}
