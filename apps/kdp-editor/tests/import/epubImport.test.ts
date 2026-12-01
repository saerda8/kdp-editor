import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { exportEpubBlob } from "../../src/export/epubExport";
import { importEpub, resolvePath } from "../../src/import/epubImport";

describe("importEpub", () => {
  it("reads back chapters and dc:title from an EPUB this app exported", async () => {
    const book = createBlankBook();
    book.title = "Round Trip";
    book.chapters = [
      { ...book.chapters[0], id: "c1", title: "The Long Way Home", content: [{ id: "p1", type: "paragraph", text: "It was raining." }] },
      { ...book.chapters[0], id: "c2", title: "Static", content: [{ id: "p2", type: "paragraph", text: "The trams kept running." }] }
    ];

    const imported = await importEpub(await exportEpubBlob(book), "round-trip.epub");
    const text = JSON.stringify(imported.chapters);

    expect(imported.title).toBe("Round Trip");
    expect(imported.chapters.length).toBeGreaterThanOrEqual(2);
    expect(text).toContain("It was raining.");
    expect(text).toContain("The trams kept running.");
    expect(text.indexOf("It was raining.")).toBeLessThan(text.indexOf("The trams kept running."));
  });

  it("strips query and hash suffixes and decodes percent-encoded paths", () => {
    expect(resolvePath("OEBPS/My%20Book/content.opf", "Text/Chapter%201.xhtml?rev=2#start")).toBe(
      "OEBPS/My Book/Text/Chapter 1.xhtml"
    );
    expect(resolvePath("OEBPS/Text/Chapter 1.xhtml", "../Images/fig%201.png?w=200#img")).toBe("OEBPS/Images/fig 1.png");
  });

  it("handles encoded OPF/spine paths, XHTML parsererror fallback, and DOM h2/h3 promotion", async () => {
    const zip = new JSZip();
    zip.file(
      "META-INF/container.xml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
        <rootfiles>
          <rootfile full-path="OEBPS/My%20Book/package.opf" media-type="application/oebps-package+xml" />
        </rootfiles>
      </container>`
    );
    zip.file(
      "OEBPS/My Book/package.opf",
      `<?xml version="1.0" encoding="UTF-8"?>
      <package version="3.0" xmlns="http://www.idpf.org/2007/opf">
        <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
          <dc:title>Harbor &amp; Sky</dc:title>
        </metadata>
        <manifest>
          <item id="ch1" href="Text/Chapter%201.xhtml?version=1#top" media-type="application/xhtml+xml" />
          <item id="ch2" href="Text/Broken%20XHTML.xhtml?draft=true#body" media-type="application/xhtml+xml" />
        </manifest>
        <spine>
          <itemref idref="ch1" />
          <itemref idref="ch2" />
        </spine>
      </package>`
    );
    zip.file(
      "OEBPS/My Book/Text/Chapter 1.xhtml",
      `<?xml version="1.0" encoding="UTF-8"?>
      <html xmlns="http://www.w3.org/1999/xhtml">
        <body>
          <h2><span>Part I:</span> Cost $&amp; Value</h2>
          <p>First chapter paragraph.</p>
        </body>
      </html>`
    );
    // Undeclared &nbsp; entity triggers an XML <parsererror> in XHTML mode and must fall back to text/html.
    zip.file(
      "OEBPS/My Book/Text/Broken XHTML.xhtml",
      `<html><body><h3>Second&nbsp;Chapter</h3><p>Recovered after XHTML parsererror.</p></body></html>`
    );

    const blob = await zip.generateAsync({ type: "blob" });
    const imported = await importEpub(blob, "encoded.epub");

    expect(imported.title).toBe("Harbor & Sky");
    expect(imported.chapters).toHaveLength(2);
    expect(imported.chapters[0].title).toBe("Part I: Cost $& Value");
    expect(JSON.stringify(imported.chapters[0].content)).toContain("First chapter paragraph.");
    expect(imported.chapters[1].title).toContain("Second");
    expect(JSON.stringify(imported.chapters[1].content)).toContain("Recovered after XHTML parsererror.");
  });
});