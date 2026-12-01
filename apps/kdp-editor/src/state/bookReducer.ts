import type {
  Book,
  Bookmark,
  Chapter,
  ChapterPlanning,
  ContentBlock,
  ExportSettings,
  FrontMatterItem,
  ImageAsset,
  ImportBatch,
  ImportDiagnosticIssue,
  ManuscriptNote,
  ManualVersion,
  TextMessageEntry
} from "../domain/types";

export type BookAction =
  | {
      type: "rename-book";
      title: string;
      subtitle: string;
      author: string;
      description?: string;
      language?: string;
      publisher?: string;
      imprint?: string;
      exportBaseName?: string;
    }
  | { type: "rename-chapter"; chapterId: string; title: string }
  | { type: "update-chapter-planning"; chapterId: string; planning: ChapterPlanning }
  | { type: "select-content"; chapterId: string; content: ContentBlock[]; assets?: ImageAsset[] }
  | { type: "rename-front-matter"; frontMatterId: string; title: string }
  | { type: "select-front-matter-content"; frontMatterId: string; content: ContentBlock[]; assets?: ImageAsset[] }
  | { type: "toggle-front-matter-export"; frontMatterId: string }
  | { type: "delete-front-matter"; frontMatterId: string }
  | { type: "add-chapter"; afterChapterId?: string }
  | { type: "duplicate-chapter"; chapterId: string }
  | { type: "delete-chapter"; chapterId: string }
  | { type: "merge-chapter-down"; chapterId: string }
  | { type: "split-chapter"; chapterId: string; blockId: string; newChapterId?: string; newTitle?: string }
  | { type: "split-chapter-at-block"; chapterId: string; blockId: string; newChapterId?: string; newTitle?: string }
  | { type: "reorder-chapter"; chapterId: string; targetIndex: number }
  | { type: "add-bookmark"; bookmark: Bookmark }
  | { type: "resolve-bookmark"; bookmarkId: string }
  | { type: "save-version"; name: string; note?: string }
  | { type: "restore-version"; versionId: string }
  | { type: "restore-version-chapter"; versionId: string; chapterId: string }
  | { type: "upsert-image-asset"; asset: ImageAsset }
  | { type: "append-import"; chapters: Chapter[]; assets: ImageAsset[]; batch: ImportBatch }
  | { type: "delete-import-batch"; batchId: string }
  | { type: "replace-book"; book: Book }
  | { type: "update-settings"; settings: ExportSettings };

const id = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
const contentBlockTypes = new Set<ContentBlock["type"]>([
  "paragraph",
  "heading",
  "blockquote",
  "ordered-list",
  "unordered-list",
  "image",
  "page-break",
  "divider",
  "scene-break",
  "ornamental-break",
  "verse",
  "written-note",
  "table",
  "text-message"
]);

function nextTimestamp(previous: string): string {
  const current = new Date();
  const previousTime = Date.parse(previous);
  if (Number.isFinite(previousTime) && current.getTime() <= previousTime) {
    current.setTime(previousTime + 1);
  }
  return current.toISOString();
}

function touch(book: Book, previousUpdatedAt = book.updatedAt): Book {
  return { ...book, updatedAt: nextTimestamp(previousUpdatedAt) };
}

function cleanPlanning(planning: ChapterPlanning): ChapterPlanning | undefined {
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);
  const next: ChapterPlanning = {};
  if (text(planning.synopsis)) next.synopsis = planning.synopsis;
  if (planning.status && planning.status !== "todo") next.status = planning.status;
  if (text(planning.pov)) next.pov = planning.pov;
  if (text(planning.location)) next.location = planning.location;
  if (text(planning.storyDate)) next.storyDate = planning.storyDate;
  if (text(planning.notes)) next.notes = planning.notes;
  return Object.keys(next).length ? next : undefined;
}

function referencedImageAssetIds(book: Book): Set<string> {
  const assetIds = new Set<string>();
  const collect = (content: ContentBlock[]) => {
    for (const block of contentBlocks(content)) {
      if (block.type === "image" && typeof block.assetId === "string") {
        assetIds.add(block.assetId);
      }
    }
  };

  const frontMatter = frontMatterItems(book.frontMatter);
  const chapters = chapterItems(book.chapters);
  for (const item of frontMatter) collect(Array.isArray(item.content) ? item.content : []);
  for (const chapter of chapters) collect(Array.isArray(chapter.content) ? chapter.content : []);
  return assetIds;
}

function pruneUnreferencedImageAssets(book: Book): Book {
  const currentAssets = imageAssets(book.assets);
  if (!currentAssets.length) return { ...book, assets: currentAssets };
  const referencedIds = referencedImageAssetIds(book);
  const assets = currentAssets.filter((asset) => referencedIds.has(asset.id));
  return assets.length === currentAssets.length ? book : { ...book, assets };
}

function pruneInvalidBookmarks(book: Book): Book {
  const validBlocks = new Map(
    chapterItems(book.chapters).map((chapter) => [
      chapter.id,
      new Set(contentBlocks(chapter.content).map((block) => block.id))
    ])
  );
  return {
    ...book,
    bookmarks: bookmarks(book.bookmarks).filter((bookmark) =>
      validBlocks.get(bookmark.chapterId)?.has(bookmark.blockId)
    )
  };
}

function pruneInvalidImportReferences(book: Book): Book {
  const validBlocks = new Map(
    chapterItems(book.chapters).map((chapter) => [
      chapter.id,
      new Set(contentBlocks(chapter.content).map((block) => block.id))
    ])
  );
  const validAssets = new Set(imageAssets(book.assets).map((asset) => asset.id));
  return {
    ...book,
    importBatches: importBatches(book.importBatches).map((batch) => ({
      ...batch,
      chapterIds: stringIds(batch.chapterIds).filter((chapterId) => validBlocks.has(chapterId)),
      assetIds: stringIds(batch.assetIds).filter((assetId) => validAssets.has(assetId)),
      diagnostics: batch.diagnostics
        ? {
            ...batch.diagnostics,
            issues: importDiagnosticIssues(batch.diagnostics.issues).filter((issue) => {
              if (!issue.chapterId) return true;
              const blockIds = validBlocks.get(issue.chapterId);
              return Boolean(blockIds && (!issue.blockId || blockIds.has(issue.blockId)));
            })
          }
        : undefined
    }))
  };
}

function mergeImageAssets(current: ImageAsset[], incoming: ImageAsset[] | undefined): ImageAsset[] {
  const currentAssets = imageAssets(current);
  const incomingAssets = imageAssets(incoming);
  if (!incomingAssets.length) return currentAssets;
  const byId = new Map(currentAssets.map((asset) => [asset.id, asset]));
  for (const asset of incomingAssets) {
    if (!byId.has(asset.id)) byId.set(asset.id, asset);
  }
  return [...byId.values()];
}

function cloneContentBlock(block: ContentBlock): ContentBlock {
  const blockId = id("block");
  switch (block.type) {
    case "paragraph":
      return {
        ...block,
        id: blockId,
        notes: cloneManuscriptNotes(block.notes)
      };
    case "heading":
      return {
        ...block,
        id: blockId,
        notes: cloneManuscriptNotes(block.notes)
      };
    case "ordered-list":
    case "unordered-list":
      return {
        ...block,
        id: blockId,
        items: stringIds(block.items),
        htmlItems: Array.isArray(block.htmlItems) ? stringIds(block.htmlItems) : undefined
      };
    case "table":
      return {
        ...block,
        id: blockId,
        rows: Array.isArray(block.rows) ? block.rows.map((row) => stringIds(row)) : []
      };
    case "text-message":
      return {
        ...block,
        id: blockId,
        entries: textMessageEntries(block.entries).map((entry) => ({ ...entry, id: id("message") }))
      };
    case "blockquote":
    case "image":
    case "page-break":
    case "divider":
    case "scene-break":
    case "ornamental-break":
    case "verse":
    case "written-note":
      return { ...block, id: blockId };
  }
}

function contentBlocks(value: ContentBlock[]): ContentBlock[] {
  return Array.isArray(value)
    ? value.filter(
        (block): block is ContentBlock =>
          Boolean(
            block &&
              typeof block === "object" &&
              contentBlockTypes.has((block as { type?: ContentBlock["type"] }).type as ContentBlock["type"])
          )
      )
    : [];
}

function manuscriptNotes(value: ManuscriptNote[] | undefined): ManuscriptNote[] {
  return Array.isArray(value)
    ? value.filter(
        (note): note is ManuscriptNote =>
          Boolean(note && typeof note === "object" && (note.kind === "footnote" || note.kind === "endnote") && typeof note.text === "string")
      )
    : [];
}

function cloneManuscriptNotes(value: ManuscriptNote[] | undefined): ManuscriptNote[] | undefined {
  return Array.isArray(value) ? manuscriptNotes(value).map((note) => ({ ...note, id: id("note") })) : undefined;
}

function dedupe(ids: string[]): string[] {
  return [...new Set(ids)];
}

function stringIds(value: string[] | undefined): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function textMessageEntries(value: TextMessageEntry[] | undefined): TextMessageEntry[] {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is TextMessageEntry =>
          Boolean(
            entry &&
              typeof entry === "object" &&
              typeof entry.sender === "string" &&
              (entry.direction === "incoming" || entry.direction === "outgoing") &&
              typeof entry.text === "string"
          )
      )
    : [];
}

function bookmarks(value: Bookmark[]): Bookmark[] {
  return Array.isArray(value) ? value.filter((bookmark): bookmark is Bookmark => Boolean(bookmark && typeof bookmark === "object")) : [];
}

function frontMatterItems(value: FrontMatterItem[]): FrontMatterItem[] {
  return Array.isArray(value)
    ? value.filter((item): item is FrontMatterItem => Boolean(item && typeof item === "object" && typeof item.id === "string"))
    : [];
}

function chapterItems(value: Chapter[]): Chapter[] {
  return Array.isArray(value)
    ? value.filter((chapter): chapter is Chapter => Boolean(chapter && typeof chapter === "object" && typeof chapter.id === "string"))
    : [];
}

function imageAssets(value: ImageAsset[] | undefined): ImageAsset[] {
  return Array.isArray(value)
    ? value.filter((asset): asset is ImageAsset => Boolean(asset && typeof asset === "object" && typeof asset.id === "string"))
    : [];
}

function manualVersions(value: ManualVersion[]): ManualVersion[] {
  return Array.isArray(value)
    ? value.filter(
        (version): version is ManualVersion =>
          Boolean(version && typeof version === "object" && typeof version.id === "string" && version.snapshot)
      )
    : [];
}

function importBatches(value: ImportBatch[]): ImportBatch[] {
  return Array.isArray(value)
    ? value.filter((batch): batch is ImportBatch => Boolean(batch && typeof batch === "object" && typeof batch.id === "string"))
    : [];
}

function importDiagnosticIssues(value: ImportDiagnosticIssue[] | undefined): ImportDiagnosticIssue[] {
  return Array.isArray(value)
    ? value.filter((issue): issue is ImportDiagnosticIssue => Boolean(issue && typeof issue === "object" && typeof issue.id === "string"))
    : [];
}

function retargetChapterReferences(book: Book, fromChapterId: string, toChapterId: string): Book {
  const currentBookmarks = bookmarks(book.bookmarks);
  const currentImportBatches = importBatches(book.importBatches);
  return {
    ...book,
    bookmarks: currentBookmarks.map((bookmark) =>
      bookmark.chapterId === fromChapterId ? { ...bookmark, chapterId: toChapterId } : bookmark
    ),
    importBatches: currentImportBatches.map((batch) => {
      const chapterIds = stringIds(batch.chapterIds);
      const issues = importDiagnosticIssues(batch.diagnostics?.issues);
      return {
        ...batch,
        chapterIds: dedupe(chapterIds.map((chapterId) => (chapterId === fromChapterId ? toChapterId : chapterId))),
        diagnostics: batch.diagnostics
          ? {
              ...batch.diagnostics,
              issues: issues.map((issue) =>
                issue.chapterId === fromChapterId ? { ...issue, chapterId: toChapterId } : issue
              )
            }
          : undefined
      };
    })
  };
}

function splitChapter(book: Book, chapterId: string, blockId: string, newChapterId?: string, newTitle?: string): Book {
  const chapters = chapterItems(book.chapters);
  const index = chapters.findIndex((chapter) => chapter.id === chapterId);
  if (index < 0) return book;
  const source = chapters[index];
  const content = contentBlocks(source.content);
  const splitAt = content.findIndex((block) => block.id === blockId);
  if (splitAt <= 0 || splitAt >= content.length) return book;
  const nextId = newChapterId || id("chapter");
  if (chapters.some((chapter) => chapter.id === nextId)) return book;
  const nextChapter: Chapter = {
    ...source,
    id: nextId,
    title: newTitle?.trim() || `${source.title || "Untitled chapter"} (Part 2)`,
    content: content.slice(splitAt)
  };
  const nextChapters = chapters.map((chapter) =>
    chapter.id === chapterId ? { ...chapter, content: content.slice(0, splitAt) } : chapter
  );
  nextChapters.splice(index + 1, 0, nextChapter);
  const movedBlockIds = new Set(nextChapter.content.map((block) => block.id));
  const currentBookmarks = bookmarks(book.bookmarks);
  const currentImportBatches = importBatches(book.importBatches);
  const next = {
    ...book,
    chapters: nextChapters,
    bookmarks: currentBookmarks.map((bookmark) =>
      bookmark.chapterId === chapterId && movedBlockIds.has(bookmark.blockId)
        ? { ...bookmark, chapterId: nextId }
        : bookmark
    ),
    importBatches: currentImportBatches.map((batch) => {
      const chapterIds = stringIds(batch.chapterIds);
      const ownsSource = chapterIds.includes(chapterId);
      const issues = importDiagnosticIssues(batch.diagnostics?.issues);
      return {
        ...batch,
        chapterIds: ownsSource ? dedupe([...chapterIds, nextId]) : chapterIds,
        diagnostics: batch.diagnostics
          ? {
              ...batch.diagnostics,
              issues: issues.map((issue) =>
                issue.chapterId === chapterId && issue.blockId && movedBlockIds.has(issue.blockId)
                  ? { ...issue, chapterId: nextId }
                  : issue
              )
            }
          : undefined
      };
    })
  };
  return touch(next, book.updatedAt);
}

function restoreVersionChapter(book: Book, versionId: string, chapterId: string): Book {
  const version = manualVersions(book.versions).find((item) => item.id === versionId);
  const snapshotChapter = version && chapterItems(version.snapshot.chapters).find((chapter) => chapter.id === chapterId);
  if (!snapshotChapter) return book;
  const chapters = chapterItems(book.chapters);
  if (!chapters.some((chapter) => chapter.id === chapterId)) return book;
  const snapshot = version.snapshot;
  const referencedIds = new Set(
    contentBlocks(snapshotChapter.content)
      .filter((block): block is Extract<ContentBlock, { type: "image" }> => block.type === "image")
      .map((block) => block.assetId)
  );
  const assets = mergeImageAssets(
    imageAssets(book.assets),
    imageAssets(snapshot.assets).filter((asset) => referencedIds.has(asset.id))
  );
  const validAssetIds = new Set(assets.map((asset) => asset.id));
  const currentBookmarks = bookmarks(book.bookmarks).filter((bookmark) => bookmark.chapterId !== chapterId);
  const snapshotBookmarks = bookmarks(snapshot.bookmarks).filter((bookmark) => bookmark.chapterId === chapterId);
  const currentBatches = importBatches(book.importBatches);
  const snapshotBatches = importBatches(snapshot.importBatches);
  const batches = currentBatches.map((batch) => {
    const saved = snapshotBatches.find((candidate) => candidate.id === batch.id);
    if (!saved) return batch;
    const chapterIds = stringIds(batch.chapterIds).filter((id) => id !== chapterId);
    if (stringIds(saved.chapterIds).includes(chapterId)) chapterIds.push(chapterId);
    const currentIssues = importDiagnosticIssues(batch.diagnostics?.issues).filter((issue) => issue.chapterId !== chapterId);
    const savedIssues = importDiagnosticIssues(saved.diagnostics?.issues).filter((issue) => issue.chapterId === chapterId);
    return {
      ...batch,
      chapterIds: dedupe(chapterIds),
      assetIds: dedupe([...stringIds(batch.assetIds), ...stringIds(saved.assetIds)]).filter((assetId) => validAssetIds.has(assetId)),
      diagnostics: batch.diagnostics || saved.diagnostics
        ? {
            summary: batch.diagnostics?.summary ?? saved.diagnostics?.summary ?? { chapterCount: 0, imageCount: 0, tableCount: 0, wordCount: 0 },
            issues: [...currentIssues, ...savedIssues]
          }
        : undefined
    };
  });
  for (const saved of snapshotBatches) {
    if (!batches.some((batch) => batch.id === saved.id) && stringIds(saved.chapterIds).includes(chapterId)) {
      batches.push({ ...saved, assetIds: stringIds(saved.assetIds).filter((assetId) => validAssetIds.has(assetId)) });
    }
  }
  return touch(
    {
      ...book,
      chapters: chapters.map((chapter) => (chapter.id === chapterId ? snapshotChapter : chapter)),
      assets,
      bookmarks: [...currentBookmarks, ...snapshotBookmarks],
      importBatches: batches
    },
    book.updatedAt
  );
}

export function bookReducer(book: Book, action: BookAction): Book {
  switch (action.type) {
    case "rename-book":
      return touch(
        {
          ...book,
          title: action.title,
          subtitle: action.subtitle,
          author: action.author,
          description: action.description ?? book.description,
          language: action.language ?? book.language,
          publisher: action.publisher ?? book.publisher,
          imprint: action.imprint ?? book.imprint,
          exportBaseName: action.exportBaseName ?? book.exportBaseName
        },
        book.updatedAt
      );
    case "rename-chapter": {
      const chapters = chapterItems(book.chapters);
      return touch(
        {
          ...book,
          chapters: chapters.map((chapter) =>
            chapter.id === action.chapterId ? { ...chapter, title: action.title } : chapter
          )
        },
        book.updatedAt
      );
    }
    case "update-chapter-planning": {
      const chapters = chapterItems(book.chapters);
      if (!chapters.some((chapter) => chapter.id === action.chapterId)) return book;
      return touch(
        {
          ...book,
          chapters: chapters.map((chapter) =>
            chapter.id === action.chapterId
              ? { ...chapter, planning: cleanPlanning({ ...chapter.planning, ...action.planning }) }
              : chapter
          )
        },
        book.updatedAt
      );
    }
    case "select-content": {
      const chapters = chapterItems(book.chapters);
      const assets = Array.isArray(book.assets) ? book.assets : [];
      return touch(
        pruneInvalidImportReferences(
          pruneInvalidBookmarks(
            pruneUnreferencedImageAssets({
              ...book,
              assets: mergeImageAssets(assets, action.assets),
              chapters: chapters.map((chapter) =>
                chapter.id === action.chapterId ? { ...chapter, content: action.content } : chapter
              )
            })
          )
        ),
        book.updatedAt
      );
    }
    case "rename-front-matter": {
      const frontMatter = frontMatterItems(book.frontMatter);
      return touch(
        {
          ...book,
          frontMatter: frontMatter.map((item) =>
            item.id === action.frontMatterId ? { ...item, title: action.title } : item
          )
        },
        book.updatedAt
      );
    }
    case "select-front-matter-content": {
      const frontMatter = frontMatterItems(book.frontMatter);
      const assets = Array.isArray(book.assets) ? book.assets : [];
      return touch(
        pruneInvalidImportReferences(
          pruneUnreferencedImageAssets({
            ...book,
            assets: mergeImageAssets(assets, action.assets),
            frontMatter: frontMatter.map((item) =>
              item.id === action.frontMatterId ? { ...item, content: action.content } : item
            )
          })
        ),
        book.updatedAt
      );
    }
    case "toggle-front-matter-export": {
      const frontMatter = frontMatterItems(book.frontMatter);
      if (!frontMatter.some((item) => item.id === action.frontMatterId)) return book;
      return touch(
        {
          ...book,
          frontMatter: frontMatter.map((item) =>
            item.id === action.frontMatterId ? { ...item, includeInExport: !item.includeInExport } : item
          )
        },
        book.updatedAt
      );
    }
    case "delete-front-matter": {
      const frontMatter = frontMatterItems(book.frontMatter);
      return touch(
        pruneInvalidImportReferences(
          pruneUnreferencedImageAssets({
            ...book,
            frontMatter: frontMatter.filter((item) => item.id !== action.frontMatterId)
          })
        ),
        book.updatedAt
      );
    }
    case "add-chapter": {
      const chapters = chapterItems(book.chapters);
      const chapter: Chapter = {
        id: id("chapter"),
        title: `Chapter ${chapters.length + 1}`,
        content: [{ id: id("block"), type: "paragraph", text: "" }]
      };
      const insertAt = action.afterChapterId
        ? chapters.findIndex((item) => item.id === action.afterChapterId) + 1
        : chapters.length;
      const nextChapters = [...chapters];
      nextChapters.splice(insertAt < 0 ? chapters.length : insertAt, 0, chapter);
      return touch({ ...book, chapters: nextChapters }, book.updatedAt);
    }
    case "duplicate-chapter": {
      const chapters = chapterItems(book.chapters);
      const sourceIndex = chapters.findIndex((chapter) => chapter.id === action.chapterId);
      if (sourceIndex < 0) return book;
      const source = chapters[sourceIndex];
      const chapter: Chapter = {
        ...source,
        id: id("chapter"),
        title: `${source.title || "Untitled chapter"} Copy`,
        content: contentBlocks(source.content).map(cloneContentBlock)
      };
      const nextChapters = [...chapters];
      nextChapters.splice(sourceIndex + 1, 0, chapter);
      return touch({ ...book, chapters: nextChapters }, book.updatedAt);
    }
    case "delete-chapter": {
      const chapters = chapterItems(book.chapters);
      if (chapters.length <= 1) return book;
      return touch(
        pruneInvalidImportReferences(
          pruneInvalidBookmarks(
            pruneUnreferencedImageAssets({
              ...book,
              chapters: chapters.filter((chapter) => chapter.id !== action.chapterId)
            })
          )
        ),
        book.updatedAt
      );
    }
    case "merge-chapter-down": {
      const chapters = chapterItems(book.chapters);
      const chapterIndex = chapters.findIndex((chapter) => chapter.id === action.chapterId);
      if (chapterIndex < 0 || chapterIndex >= chapters.length - 1) return book;
      const current = chapters[chapterIndex];
      const next = chapters[chapterIndex + 1];
      const nextChapters = chapters.map((chapter, index) =>
        index === chapterIndex ? { ...chapter, content: [...current.content, ...next.content] } : chapter
      );
      nextChapters.splice(chapterIndex + 1, 1);
      return touch(retargetChapterReferences({ ...book, chapters: nextChapters }, next.id, current.id), book.updatedAt);
    }
    case "split-chapter":
    case "split-chapter-at-block":
      return splitChapter(book, action.chapterId, action.blockId, action.newChapterId, action.newTitle);
    case "reorder-chapter": {
      const chapters = [...chapterItems(book.chapters)];
      const currentIndex = chapters.findIndex((chapter) => chapter.id === action.chapterId);
      if (currentIndex < 0) return book;
      const [chapter] = chapters.splice(currentIndex, 1);
      const targetIndex = Math.max(0, Math.min(action.targetIndex, chapters.length));
      chapters.splice(targetIndex, 0, chapter);
      return touch({ ...book, chapters }, book.updatedAt);
    }
    case "add-bookmark": {
      const currentBookmarks = bookmarks(book.bookmarks);
      return touch({ ...book, bookmarks: [...currentBookmarks, action.bookmark] }, book.updatedAt);
    }
    case "resolve-bookmark": {
      const currentBookmarks = bookmarks(book.bookmarks);
      return touch(
        {
          ...book,
          bookmarks: currentBookmarks.map((bookmark) =>
            bookmark.id === action.bookmarkId ? { ...bookmark, resolved: true } : bookmark
          )
        },
        book.updatedAt
      );
    }
    case "save-version": {
      const versions = manualVersions(book.versions);
      const snapshot: Book = { ...book, versions: [] };
      const version: ManualVersion = {
        id: id("version"),
        name: action.name,
        note: action.note,
        createdAt: new Date().toISOString(),
        snapshot
      };
      return touch({ ...book, versions: [version, ...versions] }, book.updatedAt);
    }
    case "restore-version": {
      const versions = manualVersions(book.versions);
      const version = versions.find((item) => item.id === action.versionId);
      return version ? touch({ ...version.snapshot, versions }, book.updatedAt) : book;
    }
    case "restore-version-chapter":
      return restoreVersionChapter(book, action.versionId, action.chapterId);
    case "upsert-image-asset": {
      const assets = imageAssets(book.assets);
      const exists = assets.some((asset) => asset.id === action.asset.id);
      return touch(
        {
          ...book,
          assets: exists
            ? assets.map((asset) => (asset.id === action.asset.id ? action.asset : asset))
            : [...assets, action.asset]
        },
        book.updatedAt
      );
    }
    case "append-import": {
      const chapters = chapterItems(book.chapters);
      const assets = imageAssets(book.assets);
      const currentImportBatches = importBatches(book.importBatches);
      // A brand-new book only has one empty "Chapter 1"; imported chapters replace it instead of piling up behind it.
      const onlyEmptyStarter =
        chapters.length === 1 &&
        currentImportBatches.length === 0 &&
        contentBlocks(chapters[0].content).every((block) => !("text" in block) || String(block.text ?? "").trim() === "");
      return touch(
        {
          ...book,
          chapters: onlyEmptyStarter ? chapterItems(action.chapters) : [...chapters, ...chapterItems(action.chapters)],
          assets: [...assets, ...imageAssets(action.assets)],
          importBatches: [...currentImportBatches, action.batch]
        },
        book.updatedAt
      );
    }
    case "delete-import-batch": {
      const chapters = chapterItems(book.chapters);
      const currentImportBatches = importBatches(book.importBatches);
      const batch = currentImportBatches.find((item) => item.id === action.batchId);
      if (!batch) return book;
      const batchChapterIds = stringIds(batch.chapterIds);
      const remainingBatches = currentImportBatches.filter((item) => item.id !== action.batchId);
      const survivingOwnerByChapter = new Map<string, string>();
      for (const remainingBatch of remainingBatches) {
        for (const chapterId of stringIds(remainingBatch.chapterIds)) {
          if (!survivingOwnerByChapter.has(chapterId)) survivingOwnerByChapter.set(chapterId, remainingBatch.id);
        }
      }
      return touch(
        pruneInvalidImportReferences(
          pruneInvalidBookmarks(
            pruneUnreferencedImageAssets({
              ...book,
              chapters: chapters.flatMap((chapter) => {
                if (!batchChapterIds.includes(chapter.id)) return [chapter];
                const survivingOwner = survivingOwnerByChapter.get(chapter.id);
                if (!survivingOwner) return [];
                return [
                  chapter.importBatchId === action.batchId || !chapter.importBatchId
                    ? { ...chapter, importBatchId: survivingOwner }
                    : chapter
                ];
              }),
              importBatches: remainingBatches
            })
          )
        ),
        book.updatedAt
      );
    }
    case "replace-book":
      return touch(action.book, book.updatedAt);
    case "update-settings":
      return touch({ ...book, settings: action.settings }, book.updatedAt);
  }
}
