import type { Book, FrontMatterItem } from "./types";

const now = () => new Date().toISOString();
const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

function frontMatter(kind: FrontMatterItem["kind"], title: string): FrontMatterItem {
  return {
    id: id(kind),
    kind,
    title,
    content: [],
    includeInExport: true
  };
}

export function createBlankBook(): Book {
  const createdAt = now();

  return {
    id: id("book"),
    title: "Untitled Book",
    subtitle: "",
    author: "",
    description: "",
    language: "en",
    publisher: "",
    imprint: "",
    exportBaseName: "",
    frontMatter: [
      frontMatter("title-page", "Title Page"),
      frontMatter("copyright", "Copyright"),
      frontMatter("toc", "Table of Contents"),
      frontMatter("description", "Content Synopsis")
    ],
    chapters: [
      {
        id: id("chapter"),
        title: "Chapter 1",
        content: [{ id: id("block"), type: "paragraph", text: "" }]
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
    updatedAt: createdAt
  };
}
