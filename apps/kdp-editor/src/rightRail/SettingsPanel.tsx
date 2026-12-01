import { isMacOS } from "@tiptap/core";
import type { KeyboardEvent } from "react";
import type { PdfSettings, ReadingDirection, TrimSize } from "../domain/types";
import { useBook } from "../state/BookProvider";
import { trimSizeOptions } from "../export/bookLayout";

const DEFAULT_PDF: PdfSettings = {
  trimSize: "6x9",
  marginInches: 1,
  readingDirection: "ltr",
  showPageNumbers: true,
  showHeaders: false
};

function textValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function pdfSettings(value: unknown): PdfSettings {
  const pdf = value && typeof value === "object" ? (value as Partial<PdfSettings>) : {};
  return {
    ...pdf,
    trimSize: trimSizeOptions.some((option) => option.id === pdf.trimSize) ? (pdf.trimSize as TrimSize) : "6x9",
    marginInches: typeof pdf.marginInches === "number" && Number.isFinite(pdf.marginInches) && pdf.marginInches > 0 ? pdf.marginInches : 1,
    readingDirection: pdf.readingDirection === "rtl" ? "rtl" : "ltr",
    showPageNumbers: typeof pdf.showPageNumbers === "boolean" ? pdf.showPageNumbers : true,
    showHeaders: typeof pdf.showHeaders === "boolean" ? pdf.showHeaders : false
  };
}

export function SettingsPanel() {
  const { book, canUndoBook, canRedoBook, dispatch, undoBook, redoBook } = useBook();
  const settings = book.settings && typeof book.settings === "object" ? book.settings : { pdf: DEFAULT_PDF };
  const pdf = pdfSettings(settings.pdf);
  const title = textValue(book.title);
  const subtitle = textValue(book.subtitle);
  const author = textValue(book.author);
  const description = textValue(book.description);
  const language = textValue(book.language) || "en";
  const publisher = textValue(book.publisher);
  const imprint = textValue(book.imprint);
  const exportBaseName = textValue(book.exportBaseName);
  const updatePdf = (nextPdf: typeof pdf) => dispatch({ type: "update-settings", settings: { ...settings, pdf: nextPdf } });
  const updateBookMetadata = (next: Partial<Pick<typeof book, "title" | "subtitle" | "author" | "description" | "language" | "publisher" | "imprint" | "exportBaseName">>) => {
    dispatch({
      type: "rename-book",
      title: next.title ?? title,
      subtitle: next.subtitle ?? subtitle,
      author: next.author ?? author,
      description: next.description ?? description,
      language: next.language ?? language,
      publisher: next.publisher ?? publisher,
      imprint: next.imprint ?? imprint,
      exportBaseName: next.exportBaseName ?? exportBaseName
    });
  };
  const handleBookHistoryKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    const macOS = isMacOS();
    const platformMod = macOS ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!platformMod || event.altKey || event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    const shouldUndo = key === "z" && !event.shiftKey;
    const shouldRedo = (key === "z" && event.shiftKey) || (!macOS && key === "y" && !event.shiftKey);
    if (shouldUndo) {
      event.preventDefault();
      if (canUndoBook) undoBook();
      return;
    }
    if (shouldRedo) {
      event.preventDefault();
      if (canRedoBook) redoBook();
    }
  };

  return (
    <div className="rail-panel">
      <h2>Settings</h2>
      <h3>Book details</h3>
      <label>
        Main title
        <input value={title} onChange={(event) => updateBookMetadata({ title: event.target.value })} onKeyDown={handleBookHistoryKeyDown} />
      </label>
      <label>
        Subtitle
        <input value={subtitle} onChange={(event) => updateBookMetadata({ subtitle: event.target.value })} onKeyDown={handleBookHistoryKeyDown} />
      </label>
      <label>
        Author
        <input value={author} onChange={(event) => updateBookMetadata({ author: event.target.value })} onKeyDown={handleBookHistoryKeyDown} />
      </label>
      <label>
        Language
        <input value={language} onChange={(event) => updateBookMetadata({ language: event.target.value })} onKeyDown={handleBookHistoryKeyDown} />
      </label>
      <label>
        Publisher
        <input value={publisher} onChange={(event) => updateBookMetadata({ publisher: event.target.value })} onKeyDown={handleBookHistoryKeyDown} />
      </label>
      <label>
        Imprint
        <input value={imprint} onChange={(event) => updateBookMetadata({ imprint: event.target.value })} onKeyDown={handleBookHistoryKeyDown} />
      </label>
      <label>
        Default export name
        <input value={exportBaseName} onChange={(event) => updateBookMetadata({ exportBaseName: event.target.value })} onKeyDown={handleBookHistoryKeyDown} />
      </label>
      <label>
        Book description
        <textarea value={description} onChange={(event) => updateBookMetadata({ description: event.target.value })} onKeyDown={handleBookHistoryKeyDown} />
      </label>
      <label>
        Reading direction
        <select
          value={pdf.readingDirection}
          onKeyDown={handleBookHistoryKeyDown}
          onChange={(event) =>
            updatePdf({ ...pdf, readingDirection: event.target.value as ReadingDirection })
          }
        >
          <option value="ltr">Left to right</option>
          <option value="rtl">Right to left</option>
        </select>
      </label>
      <p className="settings-hint">Page size, design, headers and page numbers are chosen when you export the book.</p>
    </div>
  );
}
