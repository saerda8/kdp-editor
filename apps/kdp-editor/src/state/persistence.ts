import type { Book } from "../domain/types";

const storageKey = "kdp-editor.book";

function getStorage(): Storage | null {
  if (typeof localStorage === "undefined") return null;
  if (typeof localStorage.getItem !== "function") return null;
  if (typeof localStorage.setItem !== "function") return null;
  return localStorage;
}

export function saveBook(book: Book): void {
  getStorage()?.setItem(storageKey, JSON.stringify(book));
}

export function loadBook(): Book | null {
  const storage = getStorage();
  if (!storage) return null;

  const raw = storage.getItem(storageKey);
  if (!raw) return null;

  try {
    return JSON.parse(raw) as Book;
  } catch {
    storage.removeItem(storageKey);
    return null;
  }
}
