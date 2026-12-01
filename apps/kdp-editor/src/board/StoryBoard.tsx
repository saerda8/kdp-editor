import { useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Chapter, ChapterDraftStatus, ChapterPlanning } from "../domain/types";
import { countChapterWords, summarizeBookWords } from "../domain/wordCount";
import { historyShortcutAction } from "../editor/historyShortcuts";
import { useBook } from "../state/BookProvider";

const statuses: { value: ChapterDraftStatus; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "drafting", label: "Drafting" },
  { value: "revision", label: "Revision" },
  { value: "done", label: "Done" }
];

type BoardStatusFilter = ChapterDraftStatus | "all";

function chapterStatus(chapter: Chapter): ChapterDraftStatus {
  return chapter.planning?.status ?? "todo";
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function planningValue(chapter: Chapter, key: keyof ChapterPlanning): string {
  return String(chapter.planning?.[key] ?? "");
}

function searchableChapterText(chapter: Chapter): string {
  return [
    chapter.title,
    chapter.planning?.synopsis,
    chapter.planning?.pov,
    chapter.planning?.location,
    chapter.planning?.storyDate,
    chapter.planning?.notes
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}

export function StoryBoard() {
  const { book, canUndoBook, canRedoBook, dispatch, undoBook, redoBook, setMode, setSelectedChapterId } = useBook();
  const [view, setView] = useState<"sequence" | "status">("sequence");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<BoardStatusFilter>("all");
  const chapters = Array.isArray(book.chapters) ? book.chapters.filter((chapter): chapter is Chapter => hasStringId(chapter)) : [];
  const wordSummary = useMemo(() => summarizeBookWords(book), [book]);
  const statusCounts = useMemo(
    () =>
      statuses.map((status) => ({
        ...status,
        count: chapters.filter((chapter) => chapterStatus(chapter) === status.value).length
      })),
    [chapters]
  );
  const filteredChapters = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return chapters.filter((chapter) => {
      const matchesStatus = statusFilter === "all" || chapterStatus(chapter) === statusFilter;
      const matchesSearch = query === "" || searchableChapterText(chapter).includes(query);
      return matchesStatus && matchesSearch;
    });
  }, [chapters, searchQuery, statusFilter]);

  const updatePlanning = (chapter: Chapter, planning: ChapterPlanning) => {
    dispatch({ type: "update-chapter-planning", chapterId: chapter.id, planning });
  };

  const handlePlanningHistoryKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const action = historyShortcutAction(event);
    if (!action) return;
    event.preventDefault();
    if (action === "undo" && canUndoBook) undoBook();
    if (action === "redo" && canRedoBook) redoBook();
  };

  const handleLocalControlHistoryKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (historyShortcutAction(event)) event.preventDefault();
  };

  const openChapter = (chapter: Chapter) => {
    setSelectedChapterId(chapter.id);
    setMode("chapter");
  };

  const moveChapter = (chapter: Chapter, targetIndex: number) => {
    dispatch({ type: "reorder-chapter", chapterId: chapter.id, targetIndex });
  };

  const renderCard = (chapter: Chapter, index: number) => {
    const status = statuses.find((item) => item.value === chapterStatus(chapter)) ?? statuses[0];
    const title = stringValue(chapter.title);
    return (
      <article className="story-card" key={chapter.id}>
        <div className="story-card-header">
          <button type="button" className="story-card-title" onClick={() => openChapter(chapter)} aria-label={`Open ${title}`}>
            {title}
          </button>
          <span className={`story-status ${status.value}`}>{status.label}</span>
        </div>
        <p className="story-card-words">{countChapterWords(chapter)} words</p>
        <label>
          <span>Synopsis</span>
          <textarea
            aria-label={`Synopsis for ${chapter.title}`}
            value={planningValue(chapter, "synopsis")}
            onKeyDown={handlePlanningHistoryKeyDown}
            onChange={(event) => updatePlanning(chapter, { synopsis: event.currentTarget.value })}
            rows={3}
            placeholder="What changes in this chapter?"
          />
        </label>
        <div className="story-card-grid">
          <label>
            <span>Status</span>
            <select
              aria-label={`Status for ${chapter.title}`}
              value={chapterStatus(chapter)}
              onKeyDown={handlePlanningHistoryKeyDown}
              onChange={(event) => updatePlanning(chapter, { status: event.currentTarget.value as ChapterDraftStatus })}
            >
              {statuses.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>POV</span>
            <input
              aria-label={`POV for ${chapter.title}`}
              value={planningValue(chapter, "pov")}
              onKeyDown={handlePlanningHistoryKeyDown}
              onChange={(event) => updatePlanning(chapter, { pov: event.currentTarget.value })}
            />
          </label>
          <label>
            <span>Location</span>
            <input
              aria-label={`Location for ${chapter.title}`}
              value={planningValue(chapter, "location")}
              onKeyDown={handlePlanningHistoryKeyDown}
              onChange={(event) => updatePlanning(chapter, { location: event.currentTarget.value })}
            />
          </label>
          <label>
            <span>Story date</span>
            <input
              aria-label={`Story date for ${chapter.title}`}
              value={planningValue(chapter, "storyDate")}
              onKeyDown={handlePlanningHistoryKeyDown}
              onChange={(event) => updatePlanning(chapter, { storyDate: event.currentTarget.value })}
            />
          </label>
        </div>
        <label>
          <span>Notes</span>
          <textarea
            aria-label={`Notes for ${chapter.title}`}
            value={planningValue(chapter, "notes")}
            onKeyDown={handlePlanningHistoryKeyDown}
            onChange={(event) => updatePlanning(chapter, { notes: event.currentTarget.value })}
            rows={2}
          />
        </label>
        {view === "sequence" ? (
          <div className="story-card-actions">
            <button type="button" disabled={index === 0} onClick={() => moveChapter(chapter, index - 1)}>
              Move up
            </button>
            <button type="button" disabled={index === chapters.length - 1} onClick={() => moveChapter(chapter, index + 1)}>
              Move down
            </button>
          </div>
        ) : null}
      </article>
    );
  };

  return (
    <section className="story-board" aria-label="Story board">
      <header className="story-board-header">
        <div>
          <h1>Story Board</h1>
          <p>
            {chapters.length} chapters · {wordSummary.totalWords} words
          </p>
        </div>
        <div className="story-board-summary" aria-label="Draft status summary">
          {statusCounts.map((status) => (
            <span key={status.value}>
              {status.label}: {status.count}
            </span>
          ))}
        </div>
      </header>
      <div className="story-board-filters">
        <label>
          <span>Search board</span>
          <input
            aria-label="Search board"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            placeholder="Search title, POV, location, notes..."
          />
        </label>
        <label>
          <span>Status filter</span>
          <select
            aria-label="Status filter"
            value={statusFilter}
            onKeyDown={handleLocalControlHistoryKeyDown}
            onChange={(event) => setStatusFilter(event.currentTarget.value as BoardStatusFilter)}
          >
            <option value="all">All</option>
            {statuses.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="story-board-tabs" role="group" aria-label="Board view">
        <button type="button" className={view === "sequence" ? "active" : ""} onClick={() => setView("sequence")}>
          Sequence
        </button>
        <button type="button" className={view === "status" ? "active" : ""} onClick={() => setView("status")}>
          Status
        </button>
      </div>
      {filteredChapters.length === 0 ? (
        <p className="story-board-empty">No matching chapters.</p>
      ) : view === "sequence" ? (
        <div className="story-card-grid-view">
          {filteredChapters.map((chapter) => renderCard(chapter, chapters.findIndex((candidate) => candidate.id === chapter.id)))}
        </div>
      ) : (
        <div className="story-status-lanes">
          {statuses.map((status) => (
            <section className="story-status-lane" key={status.value} aria-label={`${status.label} chapters`}>
              <h2>{status.label}</h2>
              {filteredChapters
                .filter((chapter) => chapterStatus(chapter) === status.value)
                .map((chapter) => renderCard(chapter, chapters.findIndex((candidate) => candidate.id === chapter.id)))}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
