import { describe, expect, it } from "vitest";
import { importTxt } from "../../src/import/txtImport";

describe("importTxt", () => {
  it("splits English chapter headings", () => {
    const result = importTxt("Chapter 1\nThe opening.\n\nChapter 2\nThe turn.", "draft.txt");

    expect(result.chapters.map((chapter) => chapter.title)).toEqual(["Chapter 1", "Chapter 2"]);
  });

  it("detects Chinese and Japanese style chapter headings", () => {
    const result = importTxt("序章\n开始\n\n第一章 屋顶\n冲突\n\n第2話 再会\n挨拶", "novel.txt");

    expect(result.chapters.map((chapter) => chapter.title)).toEqual(["序章", "第一章 屋顶", "第2話 再会"]);
    expect(result.chapters[1].content[0]).toMatchObject({ type: "paragraph", text: "冲突" });
  });

  it("reports text import summary and very short chapters", () => {
    const result = importTxt("Chapter 1\nHi\n\nChapter 2\nA proper second section.", "draft.txt");

    expect(result.batch.diagnostics?.summary).toEqual({
      chapterCount: 2,
      imageCount: 0,
      tableCount: 0,
      wordCount: 5
    });
    expect(result.batch.diagnostics?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: "info",
          type: "short-chapter",
          chapterId: result.chapters[0].id
        })
      ])
    );
  });
});
