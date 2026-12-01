import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Book } from "../../src/domain/types";
import type { BookProject } from "../../src/state/projectStorage";
import { duplicateProject, importProjectsFromBackupJson, listProjects, saveProjects } from "../../src/state/projectStorage";
import { exportProjectBackup } from "../../src/backup/localBackup";

function project(title: string): BookProject {
  const book: Book = {
    id: `book-${title}`,
    title,
    subtitle: "",
    author: "",
    description: "",
    frontMatter: [],
    chapters: [
      {
        id: `chapter-${title}`,
        title: "Chapter 1",
        content: [{ id: `block-${title}`, type: "paragraph", text: "Body" }]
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
    updatedAt: "2026-06-10T00:00:00.000Z"
  };

  return {
    id: `project-${title}`,
    book,
    createdAt: "2026-06-10T00:00:00.000Z",
    updatedAt: "2026-06-10T00:00:00.000Z"
  };
}

describe("projectStorage local backup import", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key)
    });
  });

  it("imports backup projects as append-only copies", () => {
    const existing = project("Existing Book");
    saveProjects([existing]);

    const result = importProjectsFromBackupJson(exportProjectBackup(project("Imported Book")), "2026-06-10T00:00:00.000Z");

    expect(result.importedCount).toBe(1);
    expect(listProjects().map((item) => item.book.title)).toEqual(["Existing Book", "Imported Book"]);
    expect(listProjects()[0]).toEqual(existing);
    expect(listProjects()[1].id).not.toBe("project-Imported Book");
  });

  it("does not mutate existing projects when backup parsing fails", () => {
    const existing = project("Existing Book");
    saveProjects([existing]);

    expect(() => importProjectsFromBackupJson("{bad json")).toThrow("Could not read this backup file");
    expect(listProjects()).toEqual([existing]);
  });

  it("duplicates projects with dirty scalar book titles", () => {
    const existing = project("Existing Book");
    existing.book.title = null as never;
    saveProjects([existing]);

    const result = duplicateProject(existing.id);

    expect(result?.project.book.title).toBe("Copy of Untitled Book");
  });
});
