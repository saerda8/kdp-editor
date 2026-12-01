import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { renderPrintBookHtml } from "../../src/export/printBook";

describe("renderPrintBookHtml", () => {
  it("uses the chosen trim size, chapter running heads and drop caps", () => {
    const book = createBlankBook();
    book.title = "The Rain Book";
    book.author = "Arthur Crow";
    book.settings = { ...book.settings, pdf: { ...book.settings.pdf, trimSize: "5x8", showHeaders: true, dropCaps: true } };
    book.chapters = [{ ...book.chapters[0], title: "The Long Way Home", content: [{ id: "p1", type: "paragraph", text: "It was raining." }] }];

    const html = renderPrintBookHtml(book);

    expect(html).toMatch(/size:\s*5in 8in/);
    expect(html).toContain("The Long Way Home");
    expect(html).toContain("Arthur Crow");
    expect(html).toMatch(/drop-cap|first-letter/);
  });
});
