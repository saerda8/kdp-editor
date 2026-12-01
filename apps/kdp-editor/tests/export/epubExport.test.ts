import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { createBlankBook } from "../../src/domain/createBlankBook";
import { createEpubPackageFiles, exportEpubBlob } from "../../src/export/epubExport";
import type { Book } from "../../src/domain/types";

describe("createEpubPackageFiles", () => {
  it("writes publishing metadata to the EPUB package", () => {
    const book = createBlankBook();
    book.language = "zh-CN";
    book.publisher = "Example Press";

    const metadata = createEpubPackageFiles(book)["OEBPS/content.opf"] as string;

    expect(metadata).toContain("<dc:language>zh-CN</dc:language>");
    expect(metadata).toContain("<dc:publisher>Example Press</dc:publisher>");
  });

  it("creates required EPUB package files", () => {
    const files = createEpubPackageFiles(createBlankBook());

    expect(files["mimetype"]).toBe("application/epub+zip");
    expect(files["META-INF/container.xml"]).toContain("content.opf");
    expect(files["OEBPS/content.opf"]).toContain("package");
  });

  it("preserves rich inline HTML and packages image sources in EPUB content", () => {
    const book = createBookWithImage();

    const files = createEpubPackageFiles(book);

    expect(files["OEBPS/content.xhtml"]).toContain('<a href="https://example.com">linked</a>');
    expect(files["OEBPS/content.xhtml"]).toContain('src="assets/map.png"');
    expect(files["OEBPS/assets/map.png"]).toBeInstanceOf(Uint8Array);
    expect(files["OEBPS/content.opf"]).toContain('<item id="asset-asset-map" href="assets/map.png" media-type="image/png"/>');
  });

  it("writes packaged image files into the generated EPUB zip", async () => {
    const zip = await JSZip.loadAsync(await exportEpubBlob(createBookWithImage()));
    const imageFile = zip.file("OEBPS/assets/map.png");
    const contentFile = zip.file("OEBPS/content.xhtml");
    const manifestFile = zip.file("OEBPS/content.opf");

    expect(imageFile).toBeTruthy();
    expect(contentFile).toBeTruthy();
    expect(manifestFile).toBeTruthy();
    await expect(imageFile!.async("uint8array")).resolves.toBeInstanceOf(Uint8Array);
    await expect(contentFile!.async("string")).resolves.toContain('src="assets/map.png"');
    await expect(manifestFile!.async("string")).resolves.toContain(
      '<item id="asset-asset-map" href="assets/map.png" media-type="image/png"/>'
    );
  });

  it("packages assetized image blocks and rewrites content to the packaged file", () => {
    const book = createBookWithImage();

    const files = createEpubPackageFiles(book);
    const content = files["OEBPS/content.xhtml"] as string;

    expect(files["OEBPS/assets/map.png"]).toBeInstanceOf(Uint8Array);
    expect(content).toContain('<img src="assets/map.png" alt="Map"');
    expect(content).not.toContain("data:image/png");
  });

  it("packages images with the MIME and extension derived from their data URL", () => {
    const book = createBookWithImage();
    book.assets[0].name = "map.svg";
    book.assets[0].mimeType = "image/svg+xml";

    const files = createEpubPackageFiles(book);

    expect(files["OEBPS/assets/map.png"]).toBeInstanceOf(Uint8Array);
    expect(files["OEBPS/assets/map.svg"]).toBeUndefined();
    expect(files["OEBPS/content.xhtml"]).toContain('src="assets/map.png"');
    expect(files["OEBPS/content.opf"]).toContain(
      '<item id="asset-asset-map" href="assets/map.png" media-type="image/png"/>'
    );
  });

  it("does not package or manifest unused image assets, but keeps those referenced in chapters or exported front matter", () => {
    const book = createBlankBook();
    book.assets = [
      { id: "asset-chapter", name: "chapter.png", mimeType: "image/png", dataUrl: "data:image/png;base64,Y2hhcHRlcg==" },
      { id: "asset-fm", name: "fm.png", mimeType: "image/png", dataUrl: "data:image/png;base64,ZnJvbnRtYXR0ZXI=" },
      { id: "asset-unused", name: "unused.png", mimeType: "image/png", dataUrl: "data:image/png;base64,dW51c2Vk" }
    ];

    // Reference asset-chapter in chapter 1
    book.chapters[0].content = [
      { id: "img-ch", type: "image", assetId: "asset-chapter", alt: "Chapter Image" }
    ];

    // Reference asset-fm in an exported front matter item
    book.frontMatter[0].includeInExport = true;
    book.frontMatter[0].content = [
      { id: "img-fm", type: "image", assetId: "asset-fm", alt: "Front Matter Image" }
    ];

    const files = createEpubPackageFiles(book);

    // Used in chapter should be packaged and in manifest
    expect(files["OEBPS/assets/chapter.png"]).toBeInstanceOf(Uint8Array);
    expect(files["OEBPS/content.opf"]).toContain("asset-chapter");

    // Used in front matter should be packaged and in manifest
    expect(files["OEBPS/assets/fm.png"]).toBeInstanceOf(Uint8Array);
    expect(files["OEBPS/content.opf"]).toContain("asset-fm");

    // Unused asset should NOT be packaged or in manifest
    expect(files["OEBPS/assets/unused.png"]).toBeUndefined();
    expect(files["OEBPS/content.opf"]).not.toContain("asset-unused");
  });

  it("renders header-row tables with th cells in EPUB content", () => {
    const book = createBlankBook();
    book.chapters[0].content = [
      {
        id: "t1",
        type: "table",
        headerRow: true,
        rows: [
          ["Name", "Role"],
          ["Ada", "Author"]
        ]
      }
    ];

    const files = createEpubPackageFiles(book);
    const content = files["OEBPS/content.xhtml"] as string;

    expect(content).toContain("<th>Name</th>");
    expect(content).toContain("<td>Ada</td>");
  });

  it("does not include chapter planning metadata in manuscript EPUB content", () => {
    const book = createBlankBook();
    book.chapters[0].content = [{ id: "p1", type: "paragraph", text: "Manuscript text" }];
    book.chapters[0].planning = {
      synopsis: "Private planning synopsis",
      status: "revision",
      pov: "Hidden POV",
      location: "Hidden location",
      storyDate: "Hidden date",
      notes: "Private board note"
    };

    const files = createEpubPackageFiles(book);
    const content = files["OEBPS/content.xhtml"] as string;

    expect(content).toContain("Manuscript text");
    expect(content).not.toContain("Private planning synopsis");
    expect(content).not.toContain("Hidden POV");
    expect(content).not.toContain("Private board note");
  });

  it("does not export dirty scalar chapters in EPUB nav or content", () => {
    const book = createBlankBook();
    book.frontMatter.forEach((item) => {
      item.includeInExport = false;
    });
    book.chapters = ["dirty"] as never;

    const files = createEpubPackageFiles(book);

    expect(files["OEBPS/nav.xhtml"]).not.toContain('href="content.xhtml#"');
    expect(files["OEBPS/content.xhtml"]).not.toContain('class="epub-chapter" id=""');
  });

  it("does not export dirty front matter entries with missing ids", () => {
    const book = createBlankBook();
    book.frontMatter = [{ id: null, title: null, includeInExport: true, content: null }] as never;
    book.chapters = [];

    const files = createEpubPackageFiles(book);

    expect(files["OEBPS/nav.xhtml"]).not.toContain("content.xhtml#fm-");
    expect(files["OEBPS/content.xhtml"]).not.toContain('id="fm-"');
  });

  it("does not crash on dirty top-level collections and scalar fields", () => {
    const book = createBlankBook();
    book.id = null as never;
    book.title = null as never;
    book.author = null as never;
    book.frontMatter = [null, { id: null, title: null, includeInExport: true, content: null }] as never;
    book.chapters = [null, { id: null, title: null, content: null }] as never;
    book.assets = null as never;

    expect(() => createEpubPackageFiles(book)).not.toThrow();
  });

  it("packages image sources used in exported front matter", () => {
    const book = createBookWithImage();
    book.frontMatter[0].content = [{ id: "fm-img", type: "image", assetId: "asset-map", alt: "Front map" }];

    const files = createEpubPackageFiles(book);

    expect(files["OEBPS/content.xhtml"]).toContain('src="assets/map.png"');
    expect(files["OEBPS/content.xhtml"]).not.toContain("data:image/png;base64");
    expect(files["OEBPS/assets/map.png"]).toBeInstanceOf(Uint8Array);
  });

  describe("nav.xhtml", () => {
    it("is valid XHTML with epub namespace and visible TOC nav", () => {
      const files = createEpubPackageFiles(createBlankBook());
      const nav = files["OEBPS/nav.xhtml"] as string;

      expect(nav).toContain('xmlns="http://www.w3.org/1999/xhtml"');
      expect(nav).toContain('xmlns:epub="http://www.idpf.org/2007/ops"');
      expect(nav).toContain('epub:type="toc"');
      expect(nav).toContain("<h2>Table of Contents</h2>");
    });

    it("includes exported front matter links before chapter links", () => {
      const book = createBlankBook();
      book.frontMatter[0].includeInExport = true;
      book.frontMatter[0].title = "My Title Page";
      book.frontMatter[1].includeInExport = false;
      book.frontMatter[2].includeInExport = true;
      book.frontMatter[3].includeInExport = false;

      const files = createEpubPackageFiles(book);
      const nav = files["OEBPS/nav.xhtml"] as string;

      // Only two exported front matter items should appear
      expect(nav).toContain("My Title Page");
      expect(nav).toContain("Table of Contents");
      expect(nav).not.toContain("Copyright");
      expect(nav).not.toContain("Book Description");

      // Front matter should appear before chapters
      const titlePageIndex = nav.indexOf("My Title Page");
      const tocIndex = nav.indexOf("Table of Contents");
      const chapterIndex = nav.indexOf("Chapter 1");
      expect(titlePageIndex).toBeLessThan(chapterIndex);
      expect(tocIndex).toBeLessThan(chapterIndex);
    });

    it("includes landmarks nav with titlepage and bodymatter entries", () => {
      const book = createBlankBook();
      book.frontMatter[0].includeInExport = true;
      book.frontMatter[1].includeInExport = false;

      const files = createEpubPackageFiles(book);
      const nav = files["OEBPS/nav.xhtml"] as string;

      expect(nav).toContain('epub:type="landmarks"');
      expect(nav).toContain('epub:type="titlepage"');
      expect(nav).toContain("Title Page");
      expect(nav).toContain('epub:type="bodymatter"');
      expect(nav).toContain("Start of Content");
    });

    it("omits landmarks nav when there is no content to link", () => {
      const book = createBlankBook();
      book.frontMatter.forEach((fm) => { fm.includeInExport = false; });
      book.chapters = [];

      const files = createEpubPackageFiles(book);
      const nav = files["OEBPS/nav.xhtml"] as string;

      expect(nav).not.toContain('epub:type="landmarks"');
    });
  });

  describe("content.xhtml", () => {
    it("includes front matter sections with matching anchors for exported items", () => {
      const book = createBlankBook();
      book.frontMatter[0].includeInExport = true;
      book.frontMatter[0].title = "My Title Page";
      book.frontMatter[1].includeInExport = false;

      const files = createEpubPackageFiles(book);
      const content = files["OEBPS/content.xhtml"] as string;

      // Only exported front matter appears
      expect(content).toContain('class="epub-frontmatter"');
      expect(content).toContain("My Title Page");
      expect(content).not.toContain("Copyright");

      // Anchor id matches the nav link pattern fm-{id}
      const anchorId = `id="fm-${book.frontMatter[0].id}"`;
      expect(content).toContain(anchorId);
    });

    it("escapes front matter anchor ids before EPUB content and nav output", () => {
      const book = createBlankBook();
      book.frontMatter[0].includeInExport = true;
      book.frontMatter[0].id = 'title" onclick="x';

      const files = createEpubPackageFiles(book);
      const content = files["OEBPS/content.xhtml"] as string;
      const nav = files["OEBPS/nav.xhtml"] as string;

      expect(content).toContain('id="fm-title&quot; onclick=&quot;x"');
      expect(nav).toContain('href="content.xhtml#fm-title&quot; onclick=&quot;x"');
      expect(content).not.toContain('onclick="x"');
      expect(nav).not.toContain('onclick="x"');
    });

    it("includes chapter sections with matching anchors", () => {
      const book = createBlankBook();
      const files = createEpubPackageFiles(book);
      const content = files["OEBPS/content.xhtml"] as string;

      expect(content).toContain('class="epub-chapter"');
      expect(content).toContain(`id="${book.chapters[0].id}"`);
      expect(content).toContain("Chapter 1");
    });
  });

  describe("content.opf", () => {
    it("has valid EPUB 3 manifest and spine entries", () => {
      const files = createEpubPackageFiles(createBlankBook());
      const opf = files["OEBPS/content.opf"] as string;

      expect(opf).toContain('version="3.0"');
      expect(opf).toContain('xmlns="http://www.idpf.org/2007/opf"');
      expect(opf).toContain('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>');
      expect(opf).toContain('<item id="content" href="content.xhtml" media-type="application/xhtml+xml"/>');
      expect(opf).toContain('<itemref idref="content"/>');
    });
  });

  describe("semantic typesetting blocks", () => {
    it("renders scene-break HTML class in content", () => {
      const book = createBlankBook();
      book.chapters[0].content = [{ id: "sb1", type: "scene-break" }];

      const files = createEpubPackageFiles(book);
      const content = files["OEBPS/content.xhtml"] as string;

      expect(content).toContain('class="scene-break"');
    });

    it("renders ornamental-break HTML class in content", () => {
      const book = createBlankBook();
      book.chapters[0].content = [{ id: "ob1", type: "ornamental-break", ornament: "❧" }];

      const files = createEpubPackageFiles(book);
      const content = files["OEBPS/content.xhtml"] as string;

      expect(content).toContain('class="ornamental-break"');
      expect(content).toContain("❧");
    });

    it("renders verse-block HTML class in content", () => {
      const book = createBlankBook();
      book.chapters[0].content = [{ id: "v1", type: "verse", text: "Roses are red\nViolets are blue" }];

      const files = createEpubPackageFiles(book);
      const content = files["OEBPS/content.xhtml"] as string;

      expect(content).toContain('class="verse-block"');
      expect(content).toContain("Roses are red");
      expect(content).toContain("Violets are blue");
    });

    it("renders written-note HTML class with optional title in content", () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        { id: "wn1", type: "written-note", title: "Reminder", text: "Check references." },
      ];

      const files = createEpubPackageFiles(book);
      const content = files["OEBPS/content.xhtml"] as string;

      expect(content).toContain('class="written-note"');
      expect(content).toContain("Reminder");
      expect(content).toContain("Check references.");
    });

    it("renders text-message HTML class and message text in content", () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "tm1",
          type: "text-message",
          entries: [{ id: "msg-1", sender: "A", direction: "incoming", text: "Where are you?" }]
        }
      ];

      const files = createEpubPackageFiles(book);
      const content = files["OEBPS/content.xhtml"] as string;

      expect(content).toContain('class="text-message-block"');
      expect(content).toContain('class="text-message-row incoming"');
      expect(content).toContain("A");
      expect(content).toContain("Where are you?");
    });

    it("renders footnote markers and chapter notes in content", () => {
      const book = createBlankBook();
      book.chapters[0].content = [
        {
          id: "p1",
          type: "paragraph",
          text: "Sentence.",
          html: 'Sentence.<sup data-type="footnote-ref" data-note-id="note-a"></sup>',
          notes: [{ id: "note-a", kind: "footnote", text: "Footnote body." }]
        }
      ];

      const files = createEpubPackageFiles(book);
      const content = files["OEBPS/content.xhtml"] as string;

      expect(content).toContain('class="footnote-ref"');
      expect(content).toContain('href="#note-note-a"');
      expect(content).toContain('<section class="chapter-notes">');
      expect(content).toContain("Footnote body.");
    });

    it("applies layout lineSpacing, chapterHeading, sceneBreakGlyph, and language consistency", () => {
      const book = createBlankBook();
      book.language = "fr";
      book.settings.pdf = {
        ...book.settings.pdf,
        lineSpacing: 1.75,
        chapterTitleStyle: "number-and-title",
        sceneBreakStyle: "blank",
        theme: "romance"
      };
      book.chapters[0].title = "Chapter 1: Le Départ";
      book.chapters[0].content = [
        { id: "p1", type: "paragraph", text: "Bonjour." },
        { id: "sb1", type: "scene-break", marker: "* * *" }
      ];

      const files = createEpubPackageFiles(book);
      const css = files["OEBPS/styles.css"] as string;
      const content = files["OEBPS/content.xhtml"] as string;
      const nav = files["OEBPS/nav.xhtml"] as string;
      const opf = files["OEBPS/content.opf"] as string;

      expect(css).toContain("line-height: 1.75;");
      expect(css).not.toMatch(/font-size:\s*\d+(?:\.\d+)?pt/);
      expect(content).toContain('<p class="chapter-label">Chapter One</p>');
      expect(content).toContain("<h1>Le Départ</h1>");
      expect(content).toContain('<div class="scene-break blank-break"></div>');
      expect(content).toContain('xml:lang="fr" lang="fr"');
      expect(nav).toContain('xml:lang="fr" lang="fr"');
      expect(opf).toContain("<dc:language>fr</dc:language>");
    });
  });
});

function createBookWithImage(): Book {
  const book = createBlankBook();
  book.assets = [{ id: "asset-map", name: "map.png", mimeType: "image/png", dataUrl: "data:image/png;base64,aGVsbG8=" }];
  book.chapters[0].content = [
    { id: "p1", type: "paragraph", text: "A linked map", html: 'A <a href="https://example.com">linked</a> map' },
    { id: "img1", type: "image", assetId: "asset-map", alt: "Map" }
  ];
  return book;
}
