import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { countWords, summarizeBookWords } from "../../src/domain/wordCount";
import type { ContentBlock } from "../../src/domain/types";

describe("wordCount", () => {
  it("counts English words and CJK characters", () => {
    expect(countWords("Hello world")).toBe(2);
    expect(countWords("你好世界")).toBe(4);
    expect(countWords("Hello 世界")).toBe(3);
  });

  it("summarizes chapter and whole book word counts", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      { id: "p1", type: "paragraph", text: "Hello world" },
      { id: "p2", type: "paragraph", text: "你好" }
    ];

    const summary = summarizeBookWords(book);
    expect(summary.totalWords).toBe(4);
    expect(summary.chapters[0]).toEqual({
      chapterId: book.chapters[0].id,
      title: "Chapter 1",
      words: 4
    });
  });

  it("counts text-message entry text without counting sender labels", () => {
    const book = createBlankBook();
    const blocks: ContentBlock[] = [
      {
        id: "tm1",
        type: "text-message",
        entries: [
          { id: "msg-1", sender: "A", direction: "incoming", text: "Where are you?" },
          { id: "msg-2", sender: "B", direction: "outgoing", text: "Outside now." }
        ]
      }
    ];
    book.chapters[0].content = blocks;

    expect(summarizeBookWords(book).totalWords).toBe(5);
  });

  it("does not crash on dirty list items", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "list-1",
        type: "unordered-list",
        items: null
      } as never
    ];

    expect(summarizeBookWords(book).totalWords).toBe(0);
  });

  it("does not crash on dirty table rows", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "table-1",
        type: "table",
        rows: null
      } as never
    ];

    expect(summarizeBookWords(book).totalWords).toBe(0);
  });

  it("does not crash on dirty chapter content", () => {
    const book = createBlankBook();
    book.chapters[0].content = ["dirty-block"] as never;

    expect(summarizeBookWords(book).totalWords).toBe(0);
  });

  it("does not crash on dirty object content blocks", () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "dirty-block" }] as never;

    expect(summarizeBookWords(book).totalWords).toBe(0);
  });

  it("does not crash on dirty book chapters", () => {
    const book = createBlankBook();
    book.chapters = [null, "dirty-chapter"] as never;

    expect(summarizeBookWords(book)).toEqual({ totalWords: 0, chapters: [] });
  });

  it("does not summarize dirty chapter identity fields", () => {
    const book = createBlankBook();
    book.chapters = [
      { id: null, title: "Dirty chapter", content: [{ id: "p1", type: "paragraph", text: "Hidden words" }] },
      { id: "valid-chapter", title: null, content: [{ id: "p2", type: "paragraph", text: "Visible words" }] }
    ] as never;

    expect(summarizeBookWords(book)).toEqual({
      totalWords: 2,
      chapters: [{ chapterId: "valid-chapter", title: "Untitled", words: 2 }]
    });
  });

  it("does not crash on dirty paragraph notes", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "p1",
        type: "paragraph",
        text: "Main sentence.",
        notes: {}
      } as never
    ];

    expect(summarizeBookWords(book).totalWords).toBe(2);
  });

  it("does not count dirty image metadata as words", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "image-1",
        type: "image",
        src: "data:image/png;base64,qa",
        alt: 123,
        caption: "Visible caption"
      } as never
    ];

    expect(summarizeBookWords(book).totalWords).toBe(2);
  });

  it("does not crash on dirty text-message entries", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "tm1",
        type: "text-message",
        entries: [null, { id: "msg-1", sender: "A", direction: "incoming", text: "Visible words" }]
      } as never
    ];

    expect(summarizeBookWords(book).totalWords).toBe(2);
  });

  it("counts paragraph footnote text as manuscript text", () => {
    const book = createBlankBook();
    const blocks: ContentBlock[] = [
      {
        id: "p1",
        type: "paragraph",
        text: "Main sentence.",
        html: 'Main sentence.<sup data-type="footnote-ref" data-note-id="note-1"></sup>',
        notes: [{ id: "note-1", kind: "footnote", text: "Hidden note words." }]
      }
    ];
    book.chapters[0].content = blocks;

    expect(summarizeBookWords(book).totalWords).toBe(5);
  });
});
