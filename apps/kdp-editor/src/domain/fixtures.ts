import { createBlankBook } from "./createBlankBook";
import type { Book } from "./types";

export function createDemoBook(): Book {
  const book = createBlankBook();
  book.title = "A Rooftop Confrontation";
  book.author = "Demo Author";
  book.description = "A short demo manuscript for preview and export testing.";
  book.chapters[0].title = "Chapter 1";
  book.chapters[0].content = [
    { id: "demo-h1", type: "heading", level: 1, text: "Chapter 1" },
    { id: "demo-p1", type: "paragraph", text: "The city lights trembled below the roofline." },
    { id: "demo-q1", type: "blockquote", text: "Some promises sound different at midnight." }
  ];
  return book;
}
