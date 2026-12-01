import { useState } from "react";
import type { Chapter, ManualVersion } from "../domain/types";
import { summarizeBookWords } from "../domain/wordCount";
import { useBook } from "../state/BookProvider";

function isManualVersion(value: unknown): value is ManualVersion {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as Partial<ManualVersion>).id === "string" &&
      typeof (value as Partial<ManualVersion>).name === "string" &&
      typeof (value as Partial<ManualVersion>).createdAt === "string" &&
      (value as Partial<ManualVersion>).snapshot &&
      typeof (value as Partial<ManualVersion>).snapshot === "object"
  );
}

function isChapter(value: unknown): value is Chapter {
  return Boolean(value && typeof value === "object" && typeof (value as Partial<Chapter>).id === "string");
}

export function VersionHistoryPanel() {
  const { book, dispatch, selectedContent } = useBook();
  const [name, setName] = useState("Manual save");
  const [note, setNote] = useState("");
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const versions = Array.isArray(book.versions) ? book.versions.filter(isManualVersion) : [];
  const currentChapters = Array.isArray(book.chapters) ? book.chapters.filter(isChapter) : [];
  const selectedVersion = versions.find((version) => version.id === selectedVersionId) ?? null;
  const versionChapters = selectedVersion && Array.isArray(selectedVersion.snapshot.chapters)
    ? selectedVersion.snapshot.chapters.filter(isChapter)
    : [];
  const currentSummary = summarizeBookWords(book);
  const selectedSummary = selectedVersion ? summarizeBookWords(selectedVersion.snapshot) : null;

  const saveVersion = () => {
    const trimmedName = name.trim() || "Manual save";
    const trimmedNote = note.trim();
    dispatch({ type: "save-version", name: trimmedName, note: trimmedNote || undefined });
    setName("Manual save");
    setNote("");
  };

  const restoreSelectedVersion = () => {
    if (!selectedVersion) return;
    dispatch({ type: "restore-version", versionId: selectedVersion.id });
  };

  const restoreSelectedChapter = () => {
    if (!selectedVersion || selectedContent?.type !== "chapter") return;
    dispatch({ type: "restore-version-chapter", versionId: selectedVersion.id, chapterId: selectedContent.id });
  };
  const selectedChapterRestorable = selectedVersion && selectedContent?.type === "chapter"
    ? versionChapters.some((chapter) => chapter.id === selectedContent.id)
    : false;

  return (
    <div className="rail-panel">
      <h2>Version History</h2>
      <input aria-label="Version name" value={name} onChange={(event) => setName(event.target.value)} />
      <textarea aria-label="Version note" placeholder="Optional note about this version…" value={note} onChange={(event) => setNote(event.target.value)} />
      <button type="button" onClick={saveVersion}>
        Save version
      </button>
      {versions.length === 0 ? <p>No saved versions yet.</p> : null}
      <div aria-label="Saved versions">
        {versions.map((version) => (
          <button
            key={version.id}
            type="button"
            className={version.id === selectedVersionId ? "active" : ""}
            onClick={() => setSelectedVersionId(version.id)}
          >
            {version.name}
          </button>
        ))}
      </div>
      {selectedVersion && selectedSummary ? (
        <section aria-label="Version details">
          <h3>{selectedVersion.name}</h3>
          <p>Saved: {new Date(selectedVersion.createdAt).toLocaleString()}</p>
          {selectedVersion.note ? <p>{selectedVersion.note}</p> : null}
          <p>Current title: {currentChapters[0]?.title ?? "Untitled"}</p>
          <p>Version title: {versionChapters[0]?.title ?? "Untitled"}</p>
          <p>Current chapters: {currentChapters.length}</p>
          <p>Version chapters: {versionChapters.length}</p>
          <p>Current words: {currentSummary.totalWords}</p>
          <p>Version words: {selectedSummary.totalWords}</p>
          <button type="button" onClick={restoreSelectedVersion}>
            Restore selected version
          </button>
          <button type="button" onClick={restoreSelectedChapter} disabled={!selectedChapterRestorable}>
            Restore current chapter
          </button>
        </section>
      ) : null}
    </div>
  );
}
