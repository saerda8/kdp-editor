import { afterEach, describe, expect, it, vi } from "vitest";
import { importManuscriptFile } from "../../src/import/importFile";

describe("importManuscriptFile", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("includes DOCX converter messages in diagnostics and import status", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          html: "<h1>Chapter</h1><p>Body text</p>",
          messages: ["Unrecognized paragraph style: Mystery"]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const imported = await importManuscriptFile(
      new File(["fake"], "draft.docx", {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      })
    );

    expect(imported.batch.diagnostics?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "converter-1",
          severity: "warning",
          type: "converter-message",
          message: "Unrecognized paragraph style: Mystery"
        })
      ])
    );
    expect(imported.message).toBe("Imported draft.docx: 1 section, 1 warning.");
  });
});
