import { renderEpubPreviewHtml } from "../preview/epubPreview";
import { renderPdfPreviewHtml } from "../preview/pdfPreview";
import { useBook } from "../state/BookProvider";
import { useEffect, useState } from "react";

const devices = [
  { id: "reader", label: "Reader", width: "100%" },
  { id: "tablet", label: "Tablet", width: "720px" },
  { id: "phone", label: "Phone", width: "390px" }
] as const;

export function PreviewPanel() {
  const { book, selectedContent } = useBook();
  const [device, setDevice] = useState<(typeof devices)[number]["id"]>("reader");
  const [scope, setScope] = useState<"book" | "chapter">("book");
  const selected = devices.find((item) => item.id === device) ?? devices[0];
  const selectedChapter = selectedContent?.type === "chapter" && Array.isArray(book.chapters)
    ? book.chapters.find((chapter) => chapter.id === selectedContent.id) ?? null
    : null;
  const canPreviewChapter = Boolean(selectedChapter);

  useEffect(() => {
    if (!canPreviewChapter && scope === "chapter") setScope("book");
  }, [canPreviewChapter, scope]);

  const previewBook = scope === "chapter" && selectedChapter
    ? { ...book, chapters: [selectedChapter] }
    : book;

  return (
    <div className="rail-panel">
      <h2>Preview</h2>
      <div className="preview-scope-picker" role="group" aria-label="Preview scope">
        <button type="button" className={scope === "book" ? "active" : ""} aria-pressed={scope === "book"} onClick={() => setScope("book")}>Book</button>
        <button type="button" className={scope === "chapter" ? "active" : ""} aria-pressed={scope === "chapter"} disabled={!canPreviewChapter} onClick={() => setScope("chapter")}>Current chapter</button>
      </div>
      <div className="preview-device-picker" role="group" aria-label="Preview device">
        {devices.map((item) => <button key={item.id} type="button" className={item.id === device ? "active" : ""} aria-pressed={item.id === device} onClick={() => setDevice(item.id)}>{item.label}</button>)}
      </div>
      <details>
        <summary>EPUB Preview</summary>
        <div className="preview-device-frame" style={{ maxWidth: selected.width }}><iframe title="EPUB preview" sandbox="" srcDoc={renderEpubPreviewHtml(previewBook)} /></div>
      </details>
      <details>
        <summary>PDF Preview</summary>
        <div className="preview-device-frame" style={{ maxWidth: selected.width }}><iframe title="PDF preview" sandbox="" srcDoc={renderPdfPreviewHtml(previewBook)} /></div>
      </details>
    </div>
  );
}
