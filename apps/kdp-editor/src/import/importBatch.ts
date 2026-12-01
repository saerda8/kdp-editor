import type { Chapter, ImageAsset, ImportBatch, ImportDiagnostics } from "../domain/types";

export interface ImportResult {
  chapters: Chapter[];
  assets: ImageAsset[];
  batch: ImportBatch;
}

export function createImportBatch(
  sourceName: string,
  sourceType: ImportBatch["sourceType"],
  chapters: Chapter[],
  assets: ImageAsset[] = [],
  diagnostics?: ImportDiagnostics
): ImportBatch {
  return {
    id: `batch-${crypto.randomUUID()}`,
    sourceName,
    sourceType,
    createdAt: new Date().toISOString(),
    chapterIds: chapters.map((chapter) => chapter.id),
    assetIds: assets.map((asset) => asset.id),
    ...(diagnostics ? { diagnostics } : {})
  };
}
