import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";

describe("createBlankBook", () => {
  it("creates fixed front matter and one body chapter", () => {
    const book = createBlankBook();

    expect(book.title).toBe("Untitled Book");
    expect(book.frontMatter.map((item) => item.title)).toEqual([
      "Title Page",
      "Copyright",
      "Table of Contents",
      "Content Synopsis"
    ]);
    expect(book.frontMatter.map((item) => item.kind)).toEqual([
      "title-page",
      "copyright",
      "toc",
      "description"
    ]);
    expect(book.chapters).toHaveLength(1);
    expect(book.chapters[0].title).toBe("Chapter 1");
    expect(book.settings.pdf.trimSize).toBe("6x9");
    expect(book.settings.pdf.readingDirection).toBe("ltr");
  });
});
