import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { VersionHistoryPanel } from "../../src/rightRail/VersionHistoryPanel";
import { BookProvider } from "../../src/state/BookProvider";
import { openEditorFromShelf } from "../helpers/openEditor";

describe("VersionHistoryPanel", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key)
    });
  });

  it("saves a named version with a note, compares it, and only restores from the explicit restore button", () => {
    render(<App />);
    openEditorFromShelf();

    fireEvent.click(screen.getByTitle("Versions"));
    fireEvent.change(screen.getByLabelText("Version name"), { target: { value: "Before rewrite" } });
    fireEvent.change(screen.getByLabelText("Version note"), { target: { value: "Saved before chapter edits" } });
    fireEvent.click(screen.getByText("Save version"));

    fireEvent.change(screen.getByLabelText("Chapter title"), { target: { value: "Changed Chapter" } });

    const versionList = screen.getByLabelText("Saved versions");
    fireEvent.click(within(versionList).getByText("Before rewrite"));

    expect(screen.getByLabelText("Chapter title")).toHaveValue("Changed Chapter");
    expect(screen.getByText("Saved before chapter edits")).toBeInTheDocument();
    expect(screen.getByText("Current title: Changed Chapter")).toBeInTheDocument();
    expect(screen.getByText("Version title: Chapter 1")).toBeInTheDocument();
    expect(screen.getByText("Current chapters: 1")).toBeInTheDocument();
    expect(screen.getByText("Version chapters: 1")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Restore selected version"));

    expect(screen.getByLabelText("Chapter title")).toHaveValue("Chapter 1");
  });

  it("does not crash on dirty version collections", () => {
    const book = createBlankBook();
    book.versions = null as never;

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <VersionHistoryPanel />
      </BookProvider>
    );

    expect(screen.getByText("No saved versions yet.")).toBeInTheDocument();
  });

  it("does not crash on dirty version collection entries", () => {
    const book = createBlankBook();
    book.versions = [null] as never;

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <VersionHistoryPanel />
      </BookProvider>
    );

    expect(screen.getByText("No saved versions yet.")).toBeInTheDocument();
  });

  it("does not crash on dirty version chapter collections", () => {
    const book = createBlankBook();
    const snapshot = createBlankBook();
    book.chapters = null as never;
    snapshot.chapters = null as never;
    book.versions = [
      {
        id: "dirty-version",
        name: "Dirty version",
        createdAt: "2026-07-30T00:00:00.000Z",
        snapshot
      }
    ];

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <VersionHistoryPanel />
      </BookProvider>
    );

    fireEvent.click(screen.getByText("Dirty version"));

    expect(screen.getByText("Current chapters: 0")).toBeInTheDocument();
    expect(screen.getByText("Version chapters: 0")).toBeInTheDocument();
  });

  it("does not count dirty scalar version chapters", () => {
    const book = createBlankBook();
    const snapshot = createBlankBook();
    book.chapters = ["dirty-current"] as never;
    snapshot.chapters = ["dirty-version"] as never;
    book.versions = [
      {
        id: "dirty-version",
        name: "Dirty version",
        createdAt: "2026-07-30T00:00:00.000Z",
        snapshot
      }
    ];

    render(
      <BookProvider initialBook={book} onBookChange={() => undefined}>
        <VersionHistoryPanel />
      </BookProvider>
    );

    fireEvent.click(screen.getByText("Dirty version"));

    expect(screen.getByText("Current chapters: 0")).toBeInTheDocument();
    expect(screen.getByText("Version chapters: 0")).toBeInTheDocument();
  });
});
