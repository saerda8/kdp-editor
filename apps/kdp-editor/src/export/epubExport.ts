import JSZip from "jszip";
import type { Book, Chapter, ContentBlock, FrontMatterItem, ImageAsset } from "../domain/types";
import { chapterBlocksToHtml, escapeHtml } from "../render/contentHtml";
import { exportedFrontMatterItems } from "./frontMatter";
import { chapterHeading, resolveLayout, sceneBreakGlyph, type ResolvedLayout } from "./bookLayout";

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function chapters(book: Book): Chapter[] {
  return Array.isArray(book.chapters) ? book.chapters.filter((chapter): chapter is Chapter => hasStringId(chapter)) : [];
}

function assets(book: Book): ImageAsset[] {
  return Array.isArray(book.assets) ? book.assets.filter((asset): asset is ImageAsset => Boolean(asset)) : [];
}

function contentBlocks(blocks: ContentBlock[]): ContentBlock[] {
  return Array.isArray(blocks) ? blocks.filter((block): block is ContentBlock => Boolean(block)) : [];
}

function escapeXml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

type EpubPackageFile = string | Uint8Array;

interface PackagedAsset {
  asset: ImageAsset;
  href: string;
  mediaType: string;
  bytes: Uint8Array;
}

const IMAGE_MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"]);

function mediaTypeExtension(mediaType: string): string {
  if (mediaType === "image/jpeg") return "jpg";
  if (mediaType === "image/svg+xml") return "svg";
  return mediaType.replace("image/", "");
}

function normalizeImageMediaType(value: string): string | null {
  const mediaType = value.toLowerCase().trim();
  if (mediaType === "image/jpg") return "image/jpeg";
  if (IMAGE_MEDIA_TYPES.has(mediaType)) return mediaType;
  return null;
}

function dataUrlToBytes(dataUrl: string): { mediaType: string; bytes: Uint8Array } | null {
  const base64Match = dataUrl.match(/^data:([^;,]+)(?:;[^,]*)?;base64,([a-z0-9+/=\s]+)$/i);
  if (base64Match) {
    const mediaType = normalizeImageMediaType(base64Match[1]);
    if (!mediaType) return null;

    try {
      const binary = atob(base64Match[2].replace(/\s/g, ""));
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      return { mediaType, bytes };
    } catch {
      return null;
    }
  }

  const textMatch = dataUrl.match(/^data:(image\/svg\+xml)(?:;[^,]*)?,([\s\S]+)$/i);
  if (!textMatch) return null;

  try {
    return { mediaType: "image/svg+xml", bytes: new TextEncoder().encode(decodeURIComponent(textMatch[2])) };
  } catch {
    return null;
  }
}

function assetFileName(asset: ImageAsset, mediaType: string, usedNames: Set<string>): string {
  const extension = mediaTypeExtension(mediaType);
  const fallbackName = `${stringValue(asset.id) || "image"}.${extension}`;
  const sanitized = (stringValue(asset.name) || fallbackName)
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    ?.replace(/[^a-z0-9._-]/gi, "-")
    .replace(/^-+|-+$/g, "");
  const baseName = sanitized || fallbackName;
  const dotIndex = baseName.lastIndexOf(".");
  const name = dotIndex > 0 ? baseName.slice(0, dotIndex) : baseName;
  const ext = `.${extension}`;
  const withExtension = `${name}${ext}`;
  let candidate = withExtension;
  let suffix = 2;

  while (usedNames.has(candidate)) {
    candidate = `${name}-${suffix}${ext}`;
    suffix += 1;
  }

  usedNames.add(candidate);
  return candidate;
}

function packageImageAssets(assets: ImageAsset[]): PackagedAsset[] {
  const usedNames = new Set<string>();
  return assets.flatMap((asset) => {
    const decoded = dataUrlToBytes(stringValue(asset.dataUrl));
    if (!decoded) return [];

    const mediaType = decoded.mediaType;
    const fileName = assetFileName(asset, mediaType, usedNames);
    return [{ asset, href: `assets/${fileName}`, mediaType, bytes: decoded.bytes }];
  });
}

function replacePackagedImageSources(html: string, packagedAssets: PackagedAsset[]): string {
  return packagedAssets.reduce(
    (nextHtml, packagedAsset) =>
      nextHtml.replaceAll(`src="${escapeXml(stringValue(packagedAsset.asset.dataUrl))}"`, `src="${escapeXml(packagedAsset.href)}"`),
    html
  );
}

function frontMatterAnchorId(item: FrontMatterItem): string {
  return escapeXml(`fm-${stringValue(item.id)}`);
}

function renderFrontMatterContentHtml(book: Book): string {
  return exportedFrontMatterItems(book)
    .map(
      (item) => `
    <section class="epub-frontmatter" id="${frontMatterAnchorId(item)}">
      <h1>${escapeHtml(stringValue(item.title))}</h1>
      ${chapterBlocksToHtml(book, contentBlocks(item.content))}
    </section>
  `
    )
    .join("");
}

function renderNavXhtml(book: Book): string {
  const frontMatterItems = exportedFrontMatterItems(book);
  const bookChapters = chapters(book);
  const hasLandmarks = frontMatterItems.length > 0 || bookChapters.length > 0;

  const tocItems = [
    ...frontMatterItems.map(
      (item) =>
        `        <li><a href="content.xhtml#${frontMatterAnchorId(item)}">${escapeXml(stringValue(item.title))}</a></li>`
    ),
    ...bookChapters.map(
      (chapter) =>
        `        <li><a href="content.xhtml#${escapeXml(stringValue(chapter.id))}">${escapeXml(stringValue(chapter.title))}</a></li>`
    )
  ].join("\n");

  let landmarksItems = "";
  if (hasLandmarks) {
    const titlePageItem = frontMatterItems.find((item) => item.kind === "title-page");
    const landmarksEntries: string[] = [];
    if (titlePageItem) {
      landmarksEntries.push(
        `        <li><a epub:type="titlepage" href="content.xhtml#${frontMatterAnchorId(titlePageItem)}">Title Page</a></li>`
      );
    }
    const bodyChapter = bookChapters[0];
    if (bodyChapter) {
      landmarksEntries.push(
        `        <li><a epub:type="bodymatter" href="content.xhtml#${escapeXml(stringValue(bodyChapter.id))}">Start of Content</a></li>`
      );
    }
    landmarksItems = `
      <nav epub:type="landmarks" id="landmarks" hidden="">
        <h2>Guide</h2>
        <ol>
${landmarksEntries.join("\n")}
        </ol>
      </nav>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(stringValue(book.language).trim() || "en")}" lang="${escapeXml(stringValue(book.language).trim() || "en")}">
  <head>
    <title>Table of Contents</title>
  </head>
  <body>
    <nav epub:type="toc" id="toc">
      <h2>Table of Contents</h2>
      <ol>
${tocItems}
      </ol>
    </nav>${landmarksItems}
  </body>
</html>`;
}

function renderContentXhtml(book: Book, contentHtml: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(stringValue(book.language).trim() || "en")}" lang="${escapeXml(stringValue(book.language).trim() || "en")}">
  <head>
    <title>${escapeXml(stringValue(book.title))}</title>
    <link rel="stylesheet" type="text/css" href="styles.css"/>
  </head>
  <body>
    <article class="epub-preview">
      <header>
        <h1>${escapeXml(stringValue(book.title))}</h1>
        <p>${escapeXml(stringValue(book.author))}</p>
      </header>
      ${contentHtml}
    </article>
  </body>
</html>`;
}

/** Reflowable e-book styles: Kindle and Apple Books honor these basics; readers keep control of font size. */
function renderEpubChapterBody(book: Book, blocks: ContentBlock[], layout: ResolvedLayout): string {
  const html = chapterBlocksToHtml(book, blocks);
  return html.replace(/<div class="scene-break">([\s\S]*?)<\/div>/g, (_match, marker: string) => {
    const glyph = sceneBreakGlyph(layout, marker.replace(/&amp;/g, "&"));
    return glyph ? `<div class="scene-break" aria-hidden="true">${escapeHtml(glyph)}</div>` : '<div class="scene-break blank-break"></div>';
  });
}

function epubStylesheet(book: Book): string {
  const layout = resolveLayout(book.settings?.pdf);
  const theme = layout.theme;
  const centered = theme.id === "modern" || theme.id === "thriller" ? "left" : "center";
  return `body { font-family: ${theme.bodyFont}; line-height: ${layout.lineSpacing}; margin: 0 5%; }
header { text-align: center; margin: 3em 0; page-break-after: always; }
header h1 { font-family: ${theme.headingFont}; font-weight: normal; font-size: 2em; margin: 0 0 0.6em; }
.epub-frontmatter, .epub-chapter { page-break-before: always; break-before: page; }
.epub-chapter > .chapter-label { font-family: ${theme.headingFont}; text-align: ${centered}; font-size: 0.85em; letter-spacing: 0.2em; margin: 2.5em 0 0.4em; text-indent: 0; color: ${theme.accent}; }
.epub-chapter > h1, .epub-frontmatter > h1 { font-family: ${theme.headingFont}; text-align: ${centered}; font-weight: ${theme.id === "thriller" ? "bold" : "normal"}; margin: 2.5em 0 1.5em; ${theme.id === "thriller" ? "text-transform: uppercase;" : ""}${theme.id === "romance" || theme.id === "literary" ? "font-style: italic;" : ""} }
.epub-chapter > .chapter-label + h1 { margin-top: 0.2em; }
p { margin: 0; text-indent: 1.5em; text-align: ${layout.justify ? "justify" : "left"}; }
h1 + p, h2 + p, h3 + p, .scene-break + p, .ornamental-break + p, hr + p, blockquote + p, figure + p { text-indent: 0; }
${layout.dropCaps ? `.epub-chapter > h1 + p::first-letter { float: left; font-size: 3.2em; line-height: 0.85; padding: 0.05em 0.08em 0 0; font-family: ${theme.headingFont}; }` : ""}
.epub-chapter > h1 + p::first-line { font-variant: small-caps; }
.scene-break, .ornamental-break { text-align: center; text-indent: 0; margin: 1em 0; letter-spacing: 0.3em; }
blockquote { margin: 1em 2em; font-style: italic; }
.verse-block { margin: 1em 0 1em 2em; font-style: italic; }
.verse-block p { text-indent: 0; }
.written-note { margin: 1em; padding: 0.6em 1em; border: 1px solid #999; }
.text-message-row { margin: 0.3em 0; padding: 0.3em 0.6em; border: 1px solid #bbb; border-radius: 0.5em; max-width: 75%; }
.text-message-row.outgoing { margin-left: auto; }
.text-message-row p { text-indent: 0; }
figure { margin: 1em 0; text-align: center; }
img { max-width: 100%; }
.footnote-ref { font-size: 0.7em; vertical-align: super; }
.chapter-notes { margin-top: 2em; font-size: 0.9em; }
`;
}

function manifestImageItems(packagedAssets: PackagedAsset[]): string {
  return packagedAssets
    .map(
      (packagedAsset) =>
        `    <item id="${escapeXml(`asset-${stringValue(packagedAsset.asset.id)}`)}" href="${escapeXml(packagedAsset.href)}" media-type="${escapeXml(packagedAsset.mediaType)}"/>`
    )
    .join("\n");
}

function collectImageAssetIds(content: ContentBlock[], assetIds: Set<string>): void {
  for (const block of contentBlocks(content)) {
    if (block.type === "image" && typeof block.assetId === "string") assetIds.add(block.assetId);
  }
}

function exportedImageAssetIds(book: Book): Set<string> {
  const assetIds = new Set<string>();
  for (const item of exportedFrontMatterItems(book)) collectImageAssetIds(item.content, assetIds);
  for (const chapter of chapters(book)) collectImageAssetIds(chapter.content, assetIds);
  return assetIds;
}

export function createEpubPackageFiles(book: Book): Record<string, EpubPackageFile> {
  const layout = resolveLayout(book.settings?.pdf);
  const bookChapters = chapters(book);
  const chaptersHtml = bookChapters
    .map((chapter, index) => {
      const heading = chapterHeading(stringValue(chapter.title), index, layout.chapterTitleStyle);
      const labelHtml = heading.label ? `\n      <p class="chapter-label">${escapeXml(heading.label)}</p>` : "";
      const h1Text = heading.title || stringValue(chapter.title).trim();
      return `
    <section class="epub-chapter" id="${escapeXml(stringValue(chapter.id))}">${labelHtml}
      <h1>${escapeXml(h1Text)}</h1>
      ${renderEpubChapterBody(book, contentBlocks(chapter.content), layout)}
    </section>
  `;
    })
    .join("");

  const rawContentHtml = `${renderFrontMatterContentHtml(book)}${chaptersHtml}`;
  const usedImageAssetIds = exportedImageAssetIds(book);
  const referencedAssets = assets(book).filter((asset) => usedImageAssetIds.has(asset.id));

  const packagedAssets = packageImageAssets(referencedAssets);
  const imageManifestItems = manifestImageItems(packagedAssets);

  const contentHtml = replacePackagedImageSources(rawContentHtml, packagedAssets);

  const files: Record<string, EpubPackageFile> = {
    mimetype: "application/epub+zip",
    "META-INF/container.xml": `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
    "OEBPS/content.opf": `<?xml version="1.0" encoding="UTF-8"?>
<package version="3.0" unique-identifier="book-id" xmlns="http://www.idpf.org/2007/opf">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">${escapeXml(stringValue(book.id))}</dc:identifier>
    <dc:title>${escapeXml(stringValue(book.title))}</dc:title>
    <dc:creator>${escapeXml(stringValue(book.author))}</dc:creator>
    <dc:language>${escapeXml(stringValue(book.language).trim() || "en")}</dc:language>
    ${stringValue(book.publisher) ? `<dc:publisher>${escapeXml(stringValue(book.publisher))}</dc:publisher>` : ""}
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="content" href="content.xhtml" media-type="application/xhtml+xml"/>
    <item id="css" href="styles.css" media-type="text/css"/>
${imageManifestItems}
  </manifest>
  <spine>
    <itemref idref="content"/>
  </spine>
</package>`,
    "OEBPS/nav.xhtml": renderNavXhtml(book),
    "OEBPS/content.xhtml": renderContentXhtml(book, contentHtml),
    "OEBPS/styles.css": epubStylesheet(book)
  };

  for (const packagedAsset of packagedAssets) {
    files[`OEBPS/${packagedAsset.href}`] = packagedAsset.bytes;
  }

  return files;
}

export async function exportEpubBlob(book: Book): Promise<Blob> {
  const zip = new JSZip();
  const files = createEpubPackageFiles(book);
  for (const [path, content] of Object.entries(files)) {
    zip.file(path, content);
  }
  const bytes = await zip.generateAsync({ type: "uint8array", mimeType: "application/epub+zip" });
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buffer], { type: "application/epub+zip" });
}
