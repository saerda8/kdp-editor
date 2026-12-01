import type {
  Book,
  Bookmark,
  Chapter,
  ContentBlock,
  FrontMatterItem,
  ImageAsset,
  ImportBatch,
  ManualVersion
} from "../domain/types";
import type { BookProject } from "../state/projectStorage";

export const localBackupKind = "kdp-editor.local-backup";
export const localBackupVersion = 1;

export interface LocalBackupV1 {
  kind: typeof localBackupKind;
  version: typeof localBackupVersion;
  exportedAt: string;
  app: {
    name: "kdp-editor";
    version: string;
  };
  projects: BookProject[];
}

export interface ImportBackupResult {
  projects: BookProject[];
  importedProjects: BookProject[];
  importedCount: number;
  renamedProjects: Array<{ from: string; to: string }>;
}

const allowedImageMimeTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const allowedContentBlockTypes = new Set<ContentBlock["type"]>([
  "paragraph",
  "heading",
  "blockquote",
  "ordered-list",
  "unordered-list",
  "image",
  "table",
  "page-break",
  "divider",
  "scene-break",
  "ornamental-break",
  "verse",
  "written-note",
  "text-message"
]);
const idPrefixes = {
  project: "project",
  book: "book",
  chapter: "chapter",
  frontMatter: "front",
  block: "block",
  textMessage: "msg",
  asset: "asset",
  bookmark: "bookmark",
  version: "version",
  importBatch: "batch"
} as const;

function now(): string {
  return new Date().toISOString();
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`This backup is missing required project data: ${label}.`);
  }
  return value;
}

function requireArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`This backup is missing required project data: ${label}.`);
  }
  return value;
}

function requireStringArray(value: unknown, label: string): string[] {
  return requireArray(value, label).map((item) => requireString(item, label));
}

function requireObject(value: unknown, label: string): Record<string, unknown> {
  if (!isObject(value)) {
    throw new Error(`This backup is missing required project data: ${label}.`);
  }
  return value;
}

function assertUniqueIds(items: unknown[], label: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (!isObject(item) || typeof item.id !== "string" || !item.id) {
      throw new Error(`This backup is missing required project data: ${label} id.`);
    }
    if (seen.has(item.id)) {
      throw new Error(`This backup has duplicate ${label} ids and cannot be imported.`);
    }
    seen.add(item.id);
  }
}

function normalizedImageMimeType(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const mimeType = value.trim().toLowerCase();
  if (mimeType === "image/jpg") return "image/jpeg";
  return allowedImageMimeTypes.has(mimeType) ? mimeType : null;
}

function validateDataUrl(asset: ImageAsset): void {
  const assetMimeType = normalizedImageMimeType(asset.mimeType);
  if (!assetMimeType) {
    throw new Error(`Unsupported image asset type: ${asset.mimeType}.`);
  }
  const dataMimeType =
    typeof asset.dataUrl === "string"
      ? normalizedImageMimeType(asset.dataUrl.match(/^data:([^;,]+);base64,/i)?.[1])
      : null;
  if (dataMimeType !== assetMimeType) {
    throw new Error(`This backup has an invalid image asset payload: ${asset.name}.`);
  }
}

function validateManuscriptNote(note: unknown): void {
  const record = requireObject(note, "manuscript note");
  if (record.kind !== "footnote" && record.kind !== "endnote") {
    throw new Error(`Unsupported manuscript note kind: ${String(record.kind)}.`);
  }
  requireString(record.text, "manuscript note text");
}

function validateTextMessageEntry(entry: unknown): void {
  const record = requireObject(entry, "text message entry");
  requireString(record.sender, "text message entry sender");
  if (record.direction !== "incoming" && record.direction !== "outgoing") {
    throw new Error(`Unsupported text message direction: ${String(record.direction)}.`);
  }
  requireString(record.text, "text message entry text");
}

function validateBlock(block: ContentBlock): void {
  if (!block.id || typeof block.id !== "string") {
    throw new Error("This backup is missing required project data: content block id.");
  }
  if (!allowedContentBlockTypes.has(block.type)) {
    throw new Error(`Unsupported content block type: ${String(block.type)}.`);
  }
  if (block.type === "image") {
    requireString(block.assetId, "image asset id");
  }
  if (block.type === "text-message") {
    const entries = requireArray(block.entries, "text message entries");
    if (!entries.length) throw new Error("Text message blocks need at least one entry.");
    assertUniqueIds(entries, "text message entry");
    entries.forEach(validateTextMessageEntry);
  }
  if ((block.type === "paragraph" || block.type === "heading") && block.notes !== undefined) {
    const notes = requireArray(block.notes, "manuscript notes");
    assertUniqueIds(notes, "manuscript note");
    notes.forEach(validateManuscriptNote);
  }
}

function validateBookmark(bookmark: Bookmark): void {
  requireString(bookmark.chapterId, "bookmark chapterId");
  requireString(bookmark.blockId, "bookmark blockId");
}

function validateChapter(chapter: Chapter): void {
  if (chapter.importBatchId !== undefined) {
    requireString(chapter.importBatchId, "chapter importBatchId");
  }
  validateContent(chapter.content, `chapter ${chapter.id}`);
}

function validateContent(content: unknown, label: string): void {
  const blocks = requireArray(content, `${label} content`) as ContentBlock[];
  assertUniqueIds(blocks, `${label} block`);
  blocks.forEach(validateBlock);
  const notes = blocks.flatMap((block) =>
    (block.type === "paragraph" || block.type === "heading") && Array.isArray(block.notes) ? block.notes : []
  );
  assertUniqueIds(notes, "manuscript note");
}

function validateImportDiagnosticIssue(issue: unknown): void {
  const record = requireObject(issue, "import batch diagnostics issue");
  requireString(record.id, "import batch diagnostics issue id");
  if ("chapterId" in record && record.chapterId !== undefined) {
    requireString(record.chapterId, "import batch diagnostics issue chapterId");
  }
  if ("blockId" in record && record.blockId !== undefined) {
    requireString(record.blockId, "import batch diagnostics issue blockId");
  }
}

function validateImportBatch(batch: ImportBatch): void {
  requireStringArray(batch.chapterIds, "import batch chapterIds");
  requireStringArray(batch.assetIds, "import batch assetIds");
  if (batch.diagnostics) {
    const diagnostics = requireObject(batch.diagnostics, "import batch diagnostics");
    requireObject(diagnostics.summary, "import batch diagnostics summary");
    requireArray(diagnostics.issues, "import batch diagnostics issues").forEach(validateImportDiagnosticIssue);
  }
}

function validateBook(book: Book): void {
  requireString(book.id, "book id");
  requireString(book.title, "book title");
  requireString(book.updatedAt, "book updatedAt");
  requireArray(book.frontMatter, "frontMatter");
  requireArray(book.chapters, "chapters");
  requireArray(book.assets, "assets");
  requireArray(book.bookmarks, "bookmarks");
  requireArray(book.versions, "versions");
  requireArray(book.importBatches, "importBatches");
  requireObject(book.settings, "settings");

  assertUniqueIds(book.frontMatter, "front matter");
  assertUniqueIds(book.chapters, "chapter");
  assertUniqueIds(book.assets, "asset");
  assertUniqueIds(book.bookmarks, "bookmark");
  assertUniqueIds(book.versions, "version");
  assertUniqueIds(book.importBatches, "import batch");

  for (const item of book.frontMatter) {
    validateContent(item.content, `front matter ${item.id}`);
  }
  for (const chapter of book.chapters) {
    validateChapter(chapter);
  }
  for (const asset of book.assets) {
    validateDataUrl(asset);
  }
  for (const bookmark of book.bookmarks) {
    validateBookmark(bookmark);
  }
  for (const version of book.versions) {
    requireObject(version.snapshot, "version snapshot");
    validateBook({ ...version.snapshot, versions: [] });
  }
  for (const batch of book.importBatches) {
    validateImportBatch(batch);
  }
}

function validateProject(project: BookProject): void {
  requireString(project.id, "project id");
  requireString(project.createdAt, "project createdAt");
  requireString(project.updatedAt, "project updatedAt");
  requireObject(project.book, "book");
  validateBook(project.book);
}

function validateBackup(backup: LocalBackupV1): void {
  if (backup.kind !== localBackupKind) {
    throw new Error("This does not look like a project backup. Choose a JSON backup file exported from this app.");
  }
  if (backup.version !== localBackupVersion) {
    throw new Error("This backup was created by a newer version of the app and cannot be imported here.");
  }
  requireString(backup.exportedAt, "exportedAt");
  const projects = requireArray(backup.projects, "projects") as BookProject[];
  for (const project of projects) {
    validateProject(project);
  }
}

export function exportProjectsBackup(projects: BookProject[], exportedAt = now()): string {
  const backup: LocalBackupV1 = {
    kind: localBackupKind,
    version: localBackupVersion,
    exportedAt,
    app: {
      name: "kdp-editor",
      version: "0.1.0"
    },
    projects: cloneJson(projects)
  };
  return JSON.stringify(backup, null, 2);
}

export function exportProjectBackup(project: BookProject, exportedAt = now()): string {
  return exportProjectsBackup([project], exportedAt);
}

export function parseLocalBackup(json: string): LocalBackupV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("Could not read this backup file. It may be damaged or incomplete.");
  }
  if (!isObject(parsed)) {
    throw new Error("This does not look like a project backup. Choose a JSON backup file exported from this app.");
  }
  const backup = parsed as unknown as LocalBackupV1;
  validateBackup(backup);
  return backup;
}

function setMappedId(map: Map<string, string>, id: string, prefix: string): void {
  if (!map.has(id)) {
    map.set(id, newId(prefix));
  }
}

function collectBlockIds(content: ContentBlock[], map: Map<string, string>): void {
  for (const block of content) {
    setMappedId(map, block.id, idPrefixes.block);
    if (block.type === "text-message") {
      for (const entry of block.entries) setMappedId(map, entry.id, idPrefixes.textMessage);
    }
  }
}

function collectBookIds(book: Book, map: Map<string, string>, options: { includeVersions: boolean }): void {
  setMappedId(map, book.id, idPrefixes.book);
  for (const item of book.frontMatter) {
    setMappedId(map, item.id, idPrefixes.frontMatter);
    collectBlockIds(item.content, map);
  }
  for (const chapter of book.chapters) {
    setMappedId(map, chapter.id, idPrefixes.chapter);
    collectBlockIds(chapter.content, map);
  }
  for (const asset of book.assets) {
    setMappedId(map, asset.id, idPrefixes.asset);
  }
  for (const bookmark of book.bookmarks) {
    setMappedId(map, bookmark.id, idPrefixes.bookmark);
  }
  for (const version of book.versions) {
    setMappedId(map, version.id, idPrefixes.version);
    if (options.includeVersions) {
      collectBookIds(version.snapshot, map, { includeVersions: false });
    }
  }
  for (const batch of book.importBatches) {
    setMappedId(map, batch.id, idPrefixes.importBatch);
  }
}

function makeBookIdMap(book: Book): Map<string, string> {
  const map = new Map<string, string>();
  collectBookIds(book, map, { includeVersions: true });
  return map;
}

function mappedId(map: Map<string, string>, id: string): string {
  return map.get(id) ?? id;
}

function remapBlock(block: ContentBlock, map: Map<string, string>): ContentBlock {
  const next = { ...block, id: mappedId(map, block.id) };
  if (next.type === "image") {
    return { ...next, assetId: mappedId(map, next.assetId) };
  }
  if (next.type === "text-message") {
    return { ...next, entries: next.entries.map((entry) => ({ ...entry, id: mappedId(map, entry.id) })) };
  }
  return next;
}

function remapFrontMatter(item: FrontMatterItem, map: Map<string, string>): FrontMatterItem {
  return {
    ...item,
    id: mappedId(map, item.id),
    content: item.content.map((block) => remapBlock(block, map))
  };
}

function remapChapter(chapter: Chapter, map: Map<string, string>): Chapter {
  return {
    ...chapter,
    id: mappedId(map, chapter.id),
    importBatchId: chapter.importBatchId ? mappedId(map, chapter.importBatchId) : undefined,
    content: chapter.content.map((block) => remapBlock(block, map))
  };
}

function remapBookmark(bookmark: Bookmark, map: Map<string, string>): Bookmark {
  return {
    ...bookmark,
    id: mappedId(map, bookmark.id),
    chapterId: mappedId(map, bookmark.chapterId),
    blockId: mappedId(map, bookmark.blockId)
  };
}

function remapImportBatch(batch: ImportBatch, map: Map<string, string>): ImportBatch {
  return {
    ...batch,
    id: mappedId(map, batch.id),
    chapterIds: batch.chapterIds.map((id) => mappedId(map, id)),
    assetIds: batch.assetIds.map((id) => mappedId(map, id)),
    diagnostics: batch.diagnostics
      ? {
          ...batch.diagnostics,
          issues: batch.diagnostics.issues.map((issue) => ({
            ...issue,
            chapterId: issue.chapterId ? mappedId(map, issue.chapterId) : undefined,
            blockId: issue.blockId ? mappedId(map, issue.blockId) : undefined
          }))
        }
      : undefined
  };
}

function remapVersion(version: ManualVersion, map: Map<string, string>): ManualVersion {
  return {
    ...version,
    id: mappedId(map, version.id),
    snapshot: remapBook(version.snapshot, map, { includeVersions: false })
  };
}

function remapBook(book: Book, map: Map<string, string>, options: { includeVersions: boolean }): Book {
  return {
    ...book,
    id: mappedId(map, book.id),
    frontMatter: book.frontMatter.map((item) => remapFrontMatter(item, map)),
    chapters: book.chapters.map((chapter) => remapChapter(chapter, map)),
    assets: book.assets.map((asset) => ({ ...asset, id: mappedId(map, asset.id) })),
    bookmarks: book.bookmarks.map((bookmark) => remapBookmark(bookmark, map)),
    versions: options.includeVersions ? book.versions.map((version) => remapVersion(version, map)) : [],
    importBatches: book.importBatches.map((batch) => remapImportBatch(batch, map))
  };
}

function nextImportedTitle(originalTitle: string, existingTitles: Set<string>): { title: string; renamed: boolean } {
  const base = originalTitle.trim() || "Untitled Book";
  if (!existingTitles.has(base)) {
    existingTitles.add(base);
    return { title: base, renamed: false };
  }

  let index = 1;
  while (true) {
    const suffix = index === 1 ? "Imported" : `Imported ${index}`;
    const candidate = `${base} (${suffix})`;
    if (!existingTitles.has(candidate)) {
      existingTitles.add(candidate);
      return { title: candidate, renamed: true };
    }
    index += 1;
  }
}

function cleanTitle(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function projectTitle(project: unknown): string {
  return isObject(project) && isObject(project.book) ? cleanTitle(project.book.title) : "";
}

export function importBackupProjectsAsCopies({
  backup,
  existingProjects,
  importedAt = now()
}: {
  backup: LocalBackupV1;
  existingProjects: BookProject[];
  importedAt?: string;
}): ImportBackupResult {
  validateBackup(backup);
  const existingTitles = new Set(existingProjects.map(projectTitle).filter(Boolean));
  const renamedProjects: Array<{ from: string; to: string }> = [];

  const importedProjects = backup.projects.map((project) => {
    const idMap = makeBookIdMap(project.book);
    const titleResult = nextImportedTitle(project.book.title, existingTitles);
    if (titleResult.renamed) {
      renamedProjects.push({ from: project.book.title, to: titleResult.title });
    }

    const book = {
      ...remapBook(project.book, idMap, { includeVersions: true }),
      title: titleResult.title,
      updatedAt: importedAt
    };

    return {
      ...project,
      id: newId(idPrefixes.project),
      book,
      createdAt: importedAt,
      updatedAt: importedAt
    };
  });

  return {
    projects: [...existingProjects, ...importedProjects],
    importedProjects,
    importedCount: importedProjects.length,
    renamedProjects
  };
}

export function backupFilename(title: unknown, exportedAt = now()): string {
  const date = exportedAt.slice(0, 10);
  const safeTitle = ((typeof title === "string" ? title.trim() : "") || "book")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `${safeTitle || "book"}-backup-${date}.json`;
}
