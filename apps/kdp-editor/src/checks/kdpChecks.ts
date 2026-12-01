import type { Book, Chapter, ContentBlock, FrontMatterItem, ImageAsset, ManuscriptNote } from "../domain/types";
import { isSafeEditorUrl } from "../editor/urlSafety";
import { importDiagnosticsToReviewIssues } from "./importReviewIssues";

export type KdpCheckSeverity = "error" | "warning" | "info";

export type KdpCheckGroup =
  | "book-basics"
  | "structure"
  | "manuscript-formatting"
  | "images-and-tables"
  | "links-and-imports"
  | "print-settings"
  | "revision-reminders";

export type KdpCheckTarget =
  | { type: "book-settings" }
  | { type: "chapter"; chapterId: string; blockId?: string }
  | { type: "front-matter"; frontMatterId: string; blockId?: string }
  | { type: "export-settings" };

export interface KdpCheckResult {
  id: string;
  severity: KdpCheckSeverity;
  group: KdpCheckGroup;
  title: string;
  message: string;
  fixHint: string;
  locationLabel: string;
  target?: KdpCheckTarget;
}

function notesText(notes?: ManuscriptNote[]): string {
  return Array.isArray(notes) ? notes.map((note) => stringValue(note?.text)).filter(Boolean).join("\n") : "";
}

function stripHtmlTags(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function hasStringId(value: unknown): value is { id: string } {
  return Boolean(value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string");
}

function tableRows(block: Extract<ContentBlock, { type: "table" }>): string[][] {
  return Array.isArray(block.rows) ? block.rows.filter(Array.isArray).map((row) => row.filter((cell) => typeof cell === "string")) : [];
}

function isContentBlock(value: unknown): value is ContentBlock {
  return hasStringId(value) && typeof (value as { type?: unknown }).type === "string";
}

function blockPlainText(block: ContentBlock): string {
  switch (block.type) {
    case "paragraph":
    case "heading":
      return [stringValue(block.text), notesText(block.notes)].filter(Boolean).join("\n");
    case "blockquote":
      return stringValue(block.text);
    case "ordered-list":
    case "unordered-list":
      return Array.isArray(block.items) ? block.items.filter((item) => typeof item === "string").join(" ") : "";
    case "table":
      return stripHtmlTags(tableRows(block).flat().join(" "));
    case "image":
      return stringValue(block.alt);
    case "page-break":
    case "divider":
    case "scene-break":
    case "ornamental-break":
      return "";
    case "verse":
      return stringValue(block.text);
    case "written-note":
      return [stringValue(block.title), stringValue(block.text)].filter(Boolean).join(" ");
    case "text-message":
      return Array.isArray(block.entries)
        ? block.entries.flatMap((entry) => (entry && typeof entry === "object" && typeof entry.text === "string" ? [entry.text] : [])).join("\n")
        : "";
  }
}

function chapterContent(chapter: Chapter): ContentBlock[] {
  return Array.isArray(chapter.content) ? chapter.content.filter(isContentBlock) : [];
}

function chapterText(chapter: Chapter): string {
  return chapterContent(chapter).map(blockPlainText).join("\n");
}

function chapterLocation(chapter: Chapter): string {
  return stringValue(chapter.title).trim() || "Untitled chapter";
}

function blockHtmlSnippets(block: ContentBlock): string[] {
  if ("html" in block && typeof block.html === "string") return [block.html];
  if ("htmlItems" in block && Array.isArray(block.htmlItems)) return block.htmlItems.filter((item) => typeof item === "string");
  if (block.type === "table") return tableRows(block).flat().filter((cell) => /<\/?[a-z][\s\S]*>/i.test(cell));
  return [];
}

function hasUnsafeOrEmptyLink(html: string): boolean {
  const links = [...html.matchAll(/<a\b[^>]*\bhref\s*=\s*(['"])([\s\S]*?)\1/gi)];
  return links.some((match) => {
    const href = match[2].trim();
    return !href || !isSafeEditorUrl(href);
  });
}

function looksLikePageArtifact(text: string): boolean {
  const normalized = text.trim();
  return /^page\s+\d+$/i.test(normalized) || /^-\s*\d+\s*-$/.test(normalized);
}

function importIssueToKdpResult(issue: ReturnType<typeof importDiagnosticsToReviewIssues>[number]): KdpCheckResult {
  return {
    id: issue.id,
    severity: issue.severity,
    group: "links-and-imports",
    title: issue.title,
    message: `${issue.message} Imported from ${issue.sourceName}.`,
    fixHint: issue.fixHint,
    locationLabel: issue.locationLabel,
    target: issue.target
  };
}

export function runKdpChecks(book: Book): KdpCheckResult[] {
  const results: KdpCheckResult[] = [];
  const assets = Array.isArray(book.assets) ? book.assets.filter((asset): asset is ImageAsset => hasStringId(asset)) : [];
  const frontMatter = Array.isArray(book.frontMatter)
    ? book.frontMatter.filter((item): item is FrontMatterItem => hasStringId(item))
    : [];
  const chapters = Array.isArray(book.chapters) ? book.chapters.filter((chapter): chapter is Chapter => hasStringId(chapter)) : [];
  const assetIds = new Set(assets.map((asset) => asset.id));

  if (!stringValue(book.title).trim()) {
    results.push({
      id: "missing-title",
      severity: "error",
      group: "book-basics",
      title: "Missing title",
      message: "Add a book title on the title page.",
      fixHint: "Add the book title in book settings.",
      locationLabel: "Book settings",
      target: { type: "book-settings" }
    });
  }

  if (!stringValue(book.author).trim()) {
    results.push({
      id: "missing-author",
      severity: "error",
      group: "book-basics",
      title: "Missing author",
      message: "Add an author name on the title page.",
      fixHint: "Add the author name in book settings.",
      locationLabel: "Book settings",
      target: { type: "book-settings" }
    });
  }

  if (!stringValue(book.description).trim()) {
    results.push({
      id: "missing-description",
      severity: "warning",
      group: "book-basics",
      title: "Missing book description",
      message: "A book description helps keep project metadata ready for publishing.",
      fixHint: "Add a concise description in book settings.",
      locationLabel: "Book settings",
      target: { type: "book-settings" }
    });
  }

  const toc = frontMatter.find((item) => item.kind === "toc");
  if (!toc) {
    results.push({
      id: "toc-missing",
      severity: "warning",
      group: "structure",
      title: "Table of contents is missing",
      message: "KDP books should have clear navigation and table of contents structure.",
      fixHint: "Restore or add the table of contents front matter.",
      locationLabel: "Front matter"
    });
  } else if (!toc.includeInExport) {
    results.push({
      id: "toc-excluded",
      severity: "warning",
      group: "structure",
      title: "Table of contents is excluded",
      message: "The table of contents front matter is currently excluded from export.",
      fixHint: "Open the table of contents front matter and include it in export.",
      locationLabel: stringValue(toc.title).trim() || "Front matter",
      target: { type: "front-matter", frontMatterId: toc.id }
    });
  }

  // Margins are no longer a manual setting: every export applies Amazon KDP's minimum margins automatically.
  const pdfSettings = book.settings?.pdf;

  if (pdfSettings?.readingDirection === "rtl") {
    results.push({
      id: "rtl-paperback-language-limits",
      severity: "info",
      group: "print-settings",
      title: "RTL paperback support is limited",
      message: "KDP paperback RTL printing is limited to supported languages such as Hebrew, Yiddish, and Japanese.",
      fixHint: "Confirm the selected reading direction matches a supported KDP language.",
      locationLabel: "PDF settings",
      target: { type: "export-settings" }
    });
  }

  const titles = new Set<string>();
  for (const chapter of chapters) {
    const chapterTitle = stringValue(chapter.title);
    const normalizedTitle = chapterTitle.trim().toLowerCase();

    if (!normalizedTitle) {
      results.push({
        id: "missing-chapter-title",
        severity: "error",
        group: "structure",
        title: "Missing chapter title",
        message: "Each body chapter needs a title.",
        fixHint: "Open the chapter and add a title.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id }
      });
    }

    if (normalizedTitle && titles.has(normalizedTitle)) {
      results.push({
        id: "duplicate-chapter-title",
        severity: "warning",
        group: "structure",
        title: "Duplicate chapter title",
        message: `More than one chapter is named "${chapterTitle}".`,
        fixHint: "Rename one of the duplicate chapters so the outline and TOC are clear.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id }
      });
    }
    titles.add(normalizedTitle);

    const text = chapterText(chapter);
    const content = chapterContent(chapter);
    if (content.length === 0 || !text.trim()) {
      results.push({
        id: "empty-chapter",
        severity: "warning",
        group: "structure",
        title: "Empty chapter",
        message: `${chapterTitle || "Untitled chapter"} has no manuscript content.`,
        fixHint: "Add manuscript content or remove the empty chapter.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id }
      });
    }

    if (/\n{4,}/.test(text)) {
      results.push({
        id: "hard-returns",
        severity: "warning",
        group: "manuscript-formatting",
        title: "Many hard returns",
        message: "This chapter has repeated hard returns that may create bad ebook spacing.",
        fixHint: "Replace repeated blank lines with paragraph spacing or semantic breaks.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id }
      });
    }

    if (/(^\t| {4,})/m.test(text)) {
      results.push({
        id: "manual-indent",
        severity: "warning",
        group: "manuscript-formatting",
        title: "Manual indentation",
        message: "Use paragraph styles instead of tabs or repeated spaces for indentation.",
        fixHint: "Use the editor indent controls instead of tabs or repeated spaces.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id }
      });
    }

    let hasMissingImageAsset = false;
    let hasImageMissingAlt = false;
    let hasComplexTable = false;
    let missingImageAssetBlockId: string | null = null;
    let imageMissingAltBlockId: string | null = null;
    let complexTableBlockId: string | null = null;
    let pageArtifactBlockId: string | null = null;
    let unsafeLinkBlockId: string | null = null;

    for (const block of content) {
      if (!pageArtifactBlockId && looksLikePageArtifact(blockPlainText(block))) {
        pageArtifactBlockId = block.id;
      }

      if (!unsafeLinkBlockId && blockHtmlSnippets(block).some(hasUnsafeOrEmptyLink)) {
        unsafeLinkBlockId = block.id;
      }

      if (block.type === "image") {
        if (!assetIds.has(block.assetId)) {
          hasMissingImageAsset = true;
          missingImageAssetBlockId ??= block.id;
        }
        if (!stringValue(block.alt).trim()) {
          hasImageMissingAlt = true;
          imageMissingAltBlockId ??= block.id;
        }
      }

      if (block.type === "table") {
        const rows = tableRows(block);
        const widestRow = Math.max(0, ...rows.map((row) => row.length));
        const tableTextLength = rows.flat().join(" ").length;
        if (widestRow > 4 || tableTextLength > 240) {
          hasComplexTable = true;
          complexTableBlockId ??= block.id;
        }
      }
    }

    if (hasMissingImageAsset) {
      results.push({
        id: "missing-image-asset",
        severity: "error",
        group: "images-and-tables",
        title: "Missing image asset",
        message: "This chapter references an image that is not available for preview or export.",
        fixHint: "Replace or remove the missing image block.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id, blockId: missingImageAssetBlockId ?? undefined }
      });
    }

    if (hasImageMissingAlt) {
      results.push({
        id: "image-missing-alt",
        severity: "info",
        group: "images-and-tables",
        title: "Image missing alt text",
        message: "Add short alt text so image blocks remain understandable across ebook readers and exports.",
        fixHint: "Add short descriptive alt text to the image.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id, blockId: imageMissingAltBlockId ?? undefined }
      });
    }

    if (hasComplexTable) {
      results.push({
        id: "complex-table",
        severity: "info",
        group: "images-and-tables",
        title: "Complex table",
        message: "Large or dense tables can be difficult to read on Kindle screens; consider simplifying the table.",
        fixHint: "Simplify the table or confirm it previews well on small screens.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id, blockId: complexTableBlockId ?? undefined }
      });
    }

    if (pageArtifactBlockId) {
      results.push({
        id: "page-artifact",
        severity: "warning",
        group: "manuscript-formatting",
        title: "Possible page artifact",
        message: "This chapter contains text that looks like an imported page number, header, or footer.",
        fixHint: "Review the highlighted block and remove print-only artifacts from manuscript text.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id, blockId: pageArtifactBlockId }
      });
    }

    if (unsafeLinkBlockId) {
      results.push({
        id: "unsafe-link",
        severity: "error",
        group: "links-and-imports",
        title: "Unsafe or empty link",
        message: "A stored link is empty or uses a protocol that should not be exported.",
        fixHint: "Open the highlighted block and replace the link with http, https, mailto, tel, or an anchor link.",
        locationLabel: chapterLocation(chapter),
        target: { type: "chapter", chapterId: chapter.id, blockId: unsafeLinkBlockId }
      });
    }
  }

  const unresolvedBookmarks = Array.isArray(book.bookmarks)
    ? book.bookmarks.filter((bookmark) => hasStringId(bookmark) && bookmark.resolved === false)
    : [];
  if (unresolvedBookmarks.length > 0) {
    results.push({
      id: "unresolved-bookmarks",
      severity: "info",
      group: "revision-reminders",
      title: "Unresolved bookmarks",
      message: `${unresolvedBookmarks.length} bookmark(s) are still unresolved. They will not be exported.`,
      fixHint: "Resolve or remove bookmarks that are no longer needed.",
      locationLabel: "Bookmarks"
    });
  }

  results.push(
    ...importDiagnosticsToReviewIssues(book)
      .filter((issue) => issue.includeInKdpCockpit)
      .map(importIssueToKdpResult)
  );

  return results;
}
