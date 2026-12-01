import { beforeEach, describe, expect, it, vi } from "vitest";

const getDocumentMock = vi.fn();

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  getDocument: (...args: unknown[]) => getDocumentMock(...args)
}));

import { importPdfBuffer, shouldSkipFrontMatter } from "../../server/importPdf";

interface MockPageSpec {
  lines: Array<{ text: string; y: number; x?: number; height?: number }>;
}

function mockPdfPages(pages: MockPageSpec[], options?: { failOnPage?: number; destroySpy?: ReturnType<typeof vi.fn> }) {
  const destroy = options?.destroySpy ?? vi.fn().mockResolvedValue(undefined);
  getDocumentMock.mockReturnValue({
    promise: Promise.resolve({
      numPages: pages.length,
      getPage: async (pageNumber: number) => {
        if (options?.failOnPage === pageNumber) {
          throw new Error(`Corrupt page ${pageNumber}`);
        }
        const spec = pages[pageNumber - 1];
        return {
          getTextContent: async () => ({
            items: spec.lines.map((line) => ({
              str: line.text,
              transform: [1, 0, 0, line.height ?? 11, line.x ?? 72, line.y],
              width: line.text.length * 5,
              height: line.height ?? 11
            }))
          })
        };
      }
    }),
    destroy
  });
  return destroy;
}

describe("importPdf", () => {
  beforeEach(() => {
    getDocumentMock.mockReset();
  });

  it("always destroys the pdfjs loadingTask when parsing fails", async () => {
    const destroy = mockPdfPages(
      [
        { lines: [{ text: "Chapter 1", y: 700, height: 20 }, { text: "Opening paragraph with enough selectable text.", y: 660 }] },
        { lines: [{ text: "Unreachable", y: 700 }] }
      ],
      { failOnPage: 2 }
    );

    await expect(importPdfBuffer(Buffer.from("fake-pdf"))).rejects.toThrow("Corrupt page 2");
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("skips title and copyright front matter before the first chapter", async () => {
    const destroy = mockPdfPages([
      {
        lines: [
          { text: "The Harbor Light", y: 680, height: 22 },
          { text: "A Novel", y: 645, height: 11 },
          { text: "Clara Vance", y: 625, height: 11 }
        ]
      },
      {
        lines: [
          { text: "Copyright 2026 Clara Vance. All rights reserved.", y: 660, height: 11 },
          { text: "ISBN 978-1-4028-9462-6", y: 644, height: 11 },
          { text: "No part of this book may be reproduced without written permission.", y: 628, height: 11 }
        ]
      },
      {
        lines: [
          { text: "Chapter 1", y: 700, height: 20 },
          { text: "The fog rolled in from the channel before dawn", y: 660, height: 11 },
          { text: "and stayed over the harbor until noon.", y: 644, height: 11 },
          { text: "Nobody on the pier spoke above a whisper.", y: 628, height: 11 }
        ]
      }
    ]);

    const result = await importPdfBuffer(Buffer.from("fake-pdf"));
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(result.markdown).toBe(
      "# Chapter 1\n\nThe fog rolled in from the channel before dawn and stayed over the harbor until noon. Nobody on the pier spoke above a whisper.\n"
    );
  });

  it("skips a short bare title page under 60 words when no dedication is present", () => {
    expect(
      shouldSkipFrontMatter([
        { text: "The Harbor Light", heading: true },
        { text: "A Novel" },
        { text: "Clara Vance" }
      ])
    ).toBe(true);
  });

  it("keeps dedications and epigraphs before the first chapter", async () => {
    mockPdfPages([
      {
        lines: [
          { text: "For my grandmother, who kept every letter in a cedar box.", y: 660, height: 11 }
        ]
      },
      {
        lines: [
          { text: "Chapter 1", y: 700, height: 20 },
          { text: "We found the key under the loose plank", y: 660, height: 11 },
          { text: "on the back porch after the storm cleared.", y: 644, height: 11 },
          { text: "The brass was still warm from the sun.", y: 628, height: 11 }
        ]
      }
    ]);

    const dedicationResult = await importPdfBuffer(Buffer.from("fake-pdf"));
    expect(dedicationResult.markdown).toContain("For my grandmother, who kept every letter in a cedar box.");
    expect(dedicationResult.markdown).toContain("# Chapter 1");

    expect(
      shouldSkipFrontMatter([
        {
          text: "“It is a curious thing, the death of a loved one. It is like walking up the stairs to your bedroom in the dark.”"
        },
        { text: "— Lemony Snicket" }
      ])
    ).toBe(false);
  });
});