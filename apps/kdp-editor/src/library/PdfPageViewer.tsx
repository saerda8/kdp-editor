import { useEffect, useRef, useState } from "react";

/**
 * Shows a finished PDF page by page inside the app, so "Preview pages" displays exactly
 * what will be downloaded instead of relying on the browser's PDF tab.
 */
export function PdfPageViewer({ pdf, onClose, onDownload }: { pdf: Blob; onClose: () => void; onDownload: () => void }) {
  const pagesRef = useRef<HTMLDivElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<{ kind: "loading" | "ready" | "error"; pageCount: number; message?: string }>({
    kind: "loading",
    pageCount: 0
  });

  useEffect(() => {
    backButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | null = null;
    let currentRender: { cancel: () => void } | null = null;

    async function renderPages() {
      // Loaded on demand: the PDF reader is large and only needed when previewing.
      const pdfjs = await import("pdfjs-dist");
      const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      const data = new Uint8Array(await pdf.arrayBuffer());
      if (cancelled) return;
      const task = pdfjs.getDocument({ data });
      destroy = () => void task.destroy();
      const document = await task.promise;
      if (cancelled || !pagesRef.current) return;
      const container = pagesRef.current;
      container.replaceChildren();
      setStatus({ kind: "ready", pageCount: document.numPages });
      // Two pages side by side, like an open book; wide pages get a full row each.
      const firstPage = await document.getPage(1);
      const firstViewport = firstPage.getViewport({ scale: 1 });
      const available = container.clientWidth - 70 || 900;
      const targetWidth = firstViewport.width > firstViewport.height ? Math.min(760, available) : Math.min(380, available / 2);
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        if (cancelled) return;
        const page = await document.getPage(pageNumber);
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = targetWidth / baseViewport.width;
        const viewport = page.getViewport({ scale: scale * window.devicePixelRatio });
        const figure = window.document.createElement("figure");
        figure.className = "pdf-viewer-page";
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.style.width = `${Math.round(baseViewport.width * scale)}px`;
        canvas.style.height = `${Math.round(baseViewport.height * scale)}px`;
        const caption = window.document.createElement("figcaption");
        caption.textContent = `Page ${pageNumber}`;
        figure.append(canvas, caption);
        container.append(figure);
        const context = canvas.getContext("2d");
        if (!context) continue;
        const renderTask = page.render({ canvas, canvasContext: context, viewport });
        currentRender = renderTask;
        await renderTask.promise;
        currentRender = null;
      }
    }

    renderPages().catch((error: unknown) => {
      if (!cancelled) setStatus({ kind: "error", pageCount: 0, message: error instanceof Error ? error.message : "Could not show the pages." });
    });
    return () => {
      cancelled = true;
      currentRender?.cancel();
      destroy?.();
    };
  }, [pdf]);

  return (
    <div className="pdf-viewer" role="dialog" aria-modal="true" aria-label="Page preview">
      <div className="pdf-viewer-bar">
        <div>
          <strong>Page preview</strong>
          <span>{status.kind === "ready" ? `${status.pageCount} pages, exactly as they will print` : status.kind === "loading" ? "Laying out pages..." : ""}</span>
        </div>
        <div className="pdf-viewer-actions">
          <button ref={backButtonRef} type="button" onClick={onClose}>
            Back to options
          </button>
          <button type="button" className="primary" onClick={onDownload}>
            Download this PDF
          </button>
        </div>
      </div>
      {status.kind === "error" ? (
        <p className="panel-status error" role="alert">
          {status.message}
        </p>
      ) : null}
      <div className="pdf-viewer-pages" ref={pagesRef} />
    </div>
  );
}
