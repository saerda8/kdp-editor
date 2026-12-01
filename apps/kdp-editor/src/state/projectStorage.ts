import { createBlankBook } from "../domain/createBlankBook";
import type { Book } from "../domain/types";
import { importBackupProjectsAsCopies, parseLocalBackup, type ImportBackupResult } from "../backup/localBackup";
import { loadBook } from "./persistence";

const projectsKey = "kdp-editor.projects";
const activeProjectKey = "kdp-editor.activeProjectId";

export interface BookProject {
  id: string;
  book: Book;
  createdAt: string;
  updatedAt: string;
}

function getStorage(): Storage | null {
  if (typeof localStorage === "undefined") return null;
  if (typeof localStorage.getItem !== "function") return null;
  if (typeof localStorage.setItem !== "function") return null;
  return localStorage;
}

function now(): string {
  return new Date().toISOString();
}

function projectFromBook(book: Book): BookProject {
  const createdAt = book.updatedAt || now();
  return {
    id: `project-${book.id}`,
    book,
    createdAt,
    updatedAt: book.updatedAt || createdAt
  };
}

function readStoredProjects(): BookProject[] | null {
  const storage = getStorage();
  if (!storage) return null;
  const raw = storage.getItem(projectsKey);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as BookProject[];
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    storage.removeItem(projectsKey);
    return null;
  }
}

function writeProjects(projects: BookProject[]): void {
  getStorage()?.setItem(projectsKey, JSON.stringify(projects));
}

export function saveProjects(projects: BookProject[]): void {
  writeProjects(projects);
}

export function listProjects(): BookProject[] {
  const stored = readStoredProjects();
  if (stored && stored.length > 0) return stored;

  const initial = projectFromBook(loadBook() ?? createBlankBook());
  writeProjects([initial]);
  setActiveProjectId(initial.id);
  return [initial];
}

export function getActiveProjectId(): string | null {
  return getStorage()?.getItem(activeProjectKey) ?? null;
}

export function setActiveProjectId(projectId: string): void {
  getStorage()?.setItem(activeProjectKey, projectId);
}

export function updateProjectBook(projectId: string, book: Book): BookProject[] {
  return replaceProjectBook(listProjects(), projectId, book);
}

export function replaceProjectBook(projects: BookProject[], projectId: string, book: Book): BookProject[] {
  const updatedProjects = projects.map((project) =>
    project.id === projectId ? { ...project, book, updatedAt: book.updatedAt || now() } : project
  );
  writeProjects(updatedProjects);
  return updatedProjects;
}

export function updateProjectMetadata(projectId: string, metadata: Pick<Book, "title" | "subtitle" | "author">): BookProject[] {
  return replaceProjectMetadata(listProjects(), projectId, metadata);
}

export function replaceProjectMetadata(
  projects: BookProject[],
  projectId: string,
  metadata: Pick<Book, "title" | "subtitle" | "author">
): BookProject[] {
  const updatedAt = now();
  const updatedProjects = projects.map((project) =>
    project.id === projectId
      ? {
          ...project,
          updatedAt,
          book: {
            ...project.book,
            ...metadata,
            updatedAt
          }
        }
      : project
  );
  writeProjects(updatedProjects);
  return updatedProjects;
}

export function createProject(metadata: Partial<Pick<Book, "title" | "subtitle" | "author">> = {}): { project: BookProject; projects: BookProject[] } {
  const book = { ...createBlankBook(), ...metadata };
  const project = projectFromBook(book);
  const projects = [project, ...listProjects()];
  writeProjects(projects);
  return { project, projects };
}

export function duplicateProject(projectId: string, projects: BookProject[] = listProjects()): { project: BookProject; projects: BookProject[] } | null {
  const source = projects.find((project) => project.id === projectId);
  if (!source) return null;

  const updatedAt = now();
  const sourceTitle = typeof source.book.title === "string" ? source.book.title.trim() : "";
  const copyTitle = sourceTitle ? `Copy of ${sourceTitle}` : "Copy of Untitled Book";
  const book: Book = {
    ...structuredClone(source.book),
    id: `book-${crypto.randomUUID()}`,
    title: copyTitle,
    updatedAt
  };
  const project = projectFromBook(book);
  const sourceIndex = projects.findIndex((item) => item.id === projectId);
  const nextProjects = [...projects];
  nextProjects.splice(sourceIndex + 1, 0, project);
  writeProjects(nextProjects);
  return { project, projects: nextProjects };
}

export function deleteProject(projectId: string): BookProject[] {
  let projects = listProjects().filter((project) => project.id !== projectId);
  if (projects.length === 0) {
    projects = [projectFromBook(createBlankBook())];
  }
  writeProjects(projects);
  return projects;
}

export function importProjectsFromBackupJson(json: string, importedAt?: string): ImportBackupResult {
  const backup = parseLocalBackup(json);
  const existingProjects = listProjects();
  const result = importBackupProjectsAsCopies({ backup, existingProjects, importedAt });
  writeProjects(result.projects);
  return result;
}
