import { describe, expect, it } from "vitest";
import { converterMessagesToDiagnosticIssues, createImportDiagnostics } from "../../src/import/importDiagnostics";

describe("createImportDiagnostics", () => {
  it("does not crash on dirty text-message entries", () => {
    const diagnostics = createImportDiagnostics([
      {
        id: "chapter-1",
        title: "Imported Chapter",
        content: [
          {
            id: "tm1",
            type: "text-message",
            entries: [null, { id: "msg-1", sender: "A", direction: "incoming", text: "Visible words" }]
          } as never
        ]
      }
    ]);

    expect(diagnostics.summary.wordCount).toBe(2);
    expect(diagnostics.issues).toEqual([]);
  });

  it("does not crash on dirty list, table, and image block fields", () => {
    expect(() =>
      createImportDiagnostics([
        {
          id: "chapter-1",
          title: "Imported Chapter",
          content: [
            "dirty-block",
            { id: "list-1", type: "unordered-list", items: null },
            { id: "table-1", type: "table", rows: null },
            { id: "image-1", type: "image", assetId: "asset-1", alt: 123, caption: null }
          ]
        } as never
      ])
    ).not.toThrow();
  });

  it("reports dirty image asset ids as missing assets", () => {
    const diagnostics = createImportDiagnostics(
      [
        {
          id: "chapter-1",
          title: "Imported Chapter",
          content: [{ id: "image-1", type: "image", assetId: null, alt: "Cover image", caption: "" }]
        } as never
      ],
      [{ id: null, name: "dirty.png", mimeType: "image/png", dataUrl: "data:image/png;base64,abc" } as never]
    );

    expect(diagnostics.issues.some((issue) => issue.type === "missing-image-asset")).toBe(true);
  });

  it("does not crash on dirty chapter content", () => {
    expect(() =>
      createImportDiagnostics([{ id: "chapter-1", title: null, content: null } as never])
    ).not.toThrow();
  });

  it("does not crash on dirty top-level diagnostic collections", () => {
    expect(() => createImportDiagnostics(null as never, null as never, null as never)).not.toThrow();
  });

  it("does not crash on dirty converter messages", () => {
    expect(() => converterMessagesToDiagnosticIssues([null as never])).not.toThrow();
  });
});
