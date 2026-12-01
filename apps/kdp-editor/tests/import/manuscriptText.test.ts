import { describe, expect, it } from "vitest";
import { isChapterHeading, isPageNumberLine, paragraphsToMarkdown, plainTextToMarkdown } from "../../server/manuscriptText";
import { importMarkdown } from "../../src/import/markdownImport";

describe("manuscriptText", () => {
  it("recognises common chapter headings", () => {
    expect(isChapterHeading("Chapter 12")).toBe(true);
    expect(isChapterHeading("CHAPTER ONE: Rain")).toBe(true);
    expect(isChapterHeading("Prologue")).toBe(true);
    expect(isChapterHeading("第三章 雨夜")).toBe(true);
    expect(isChapterHeading("It was the kind of rain.")).toBe(false);
  });

  it("turns legacy Word text into Markdown chapters and paragraphs", () => {
    const markdown = plainTextToMarkdown("Chapter 1\n\nIt was raining and every-\nthing was grey.\n\n12\n\n# not a heading\n");
    expect(markdown).toBe("# Chapter 1\n\nIt was raining and everything was grey.\n\n\\# not a heading\n");
  });

  it("keeps scene-break markers unescaped for the Markdown importer", () => {
    const markdown = paragraphsToMarkdown([
      { text: "Chapter 1", heading: true },
      { text: "First scene." },
      { text: "* * *" },
      { text: "Second scene." },
      { text: "***" },
      { text: "Third scene." },
      { text: "---" },
      { text: "Fourth scene." },
      { text: "# # #" },
      { text: "Fifth scene." },
      { text: "~ ~ ~" },
      { text: "* ordinary bullet-like line" }
    ]);

    expect(markdown).toContain("\n\n* * *\n\n");
    expect(markdown).toContain("\n\n***\n\n");
    expect(markdown).toContain("\n\n---\n\n");
    expect(markdown).toContain("\n\n# # #\n\n");
    expect(markdown).toContain("\n\n~ ~ ~\n\n");
    expect(markdown).toContain("\\* ordinary bullet-like line");

    const imported = importMarkdown(markdown, "scene-breaks.md");
    const blockTypes = imported.chapters[0].content.map((block) => block.type);
    expect(blockTypes).toContain("scene-break");
    expect(blockTypes).toContain("divider");
  });

  it("drops bare numeric page numbers while keeping roman numerals and words like Civil or I", () => {
    expect(isPageNumberLine("12")).toBe(true);
    expect(isPageNumberLine("- 12 -")).toBe(true);
    expect(isPageNumberLine("Page 12")).toBe(true);
    expect(isPageNumberLine("I")).toBe(false);
    expect(isPageNumberLine("Civil")).toBe(false);
    expect(isPageNumberLine("IV")).toBe(false);

    const markdown = plainTextToMarkdown("Chapter 1\n\nI\n\nCivil\n\nIV\n\n- 12 -\n\nPage 13\n\n14\n\nClosing line.");
    expect(markdown).toBe("# Chapter 1\n\nI\n\nCivil\n\nIV\n\nClosing line.\n");
  });
});