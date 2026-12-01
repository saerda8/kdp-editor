import type { Chapter, ImageAsset, ImportBatch } from "../domain/types";
import { importDocxHtml } from "./docxImport";
import { importEpub } from "./epubImport";
import { importMarkdown } from "./markdownImport";
import { importTxt } from "./txtImport";

export interface ImportedManuscript {
  chapters: Chapter[];
  assets: ImageAsset[];
  batch: ImportBatch;
  message: string;
  /** Book title found inside the file (EPUB metadata), when there is one. */
  title?: string;
}

export async function errorMessageFromResponse(response: Response, fallback: string): Promise<string> {
  try {
    const contentType = response.headers?.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const payload = (await response.json()) as { error?: string };
      return payload.error ? `${fallback}: ${payload.error}` : fallback;
    }

    const text = await response.text();
    return text ? `${fallback}: ${text.slice(0, 180)}` : fallback;
  } catch {
    return fallback;
  }
}

export function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result ?? "")));
    reader.addEventListener("error", () => reject(reader.error ?? new Error("File could not be read")));
    reader.readAsText(file);
  });
}

function importStatusMessage(fileName: string, imported: Pick<ImportedManuscript, "chapters" | "batch">): string {
  const sectionCount = imported.chapters.length;
  const warningCount = imported.batch.diagnostics?.issues.filter((issue) => issue.severity === "warning").length ?? 0;
  const sections = `${sectionCount} section${sectionCount === 1 ? "" : "s"}`;
  const warnings = warningCount ? `, ${warningCount} warning${warningCount === 1 ? "" : "s"}` : "";
  return `Imported ${fileName}: ${sections}${warnings}.`;
}

export const manuscriptImportAccept = ".docx,.doc,.pdf,.epub,.md,.markdown,.txt";

/** PDF and legacy .doc are converted to Markdown on the local server, then imported like a .md file. */
async function importViaServerMarkdown(file: File, endpoint: string, label: string, sourceType: ImportBatch["sourceType"]) {
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetch(endpoint, { method: "POST", body: formData });
  if (!response.ok) {
    throw new Error(await errorMessageFromResponse(response, `${label} import failed`));
  }
  const result = (await response.json()) as { markdown: string; messages?: string[] };
  const imported = importMarkdown(result.markdown, file.name);
  const converterIssues = (result.messages ?? []).map((message, index) => ({
    id: `converter-${index}-${crypto.randomUUID()}`,
    severity: "info" as const,
    type: "converter-message" as const,
    title: `${label} conversion note`,
    message
  }));
  const diagnostics = imported.batch.diagnostics
    ? { ...imported.batch.diagnostics, issues: [...converterIssues, ...imported.batch.diagnostics.issues] }
    : imported.batch.diagnostics;
  return { ...imported, batch: { ...imported.batch, sourceType, ...(diagnostics ? { diagnostics } : {}) } };
}

export async function importManuscriptFile(file: File): Promise<ImportedManuscript> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith(".pdf")) {
    const imported = await importViaServerMarkdown(file, "/api/import/pdf", "PDF", "pdf");
    return { ...imported, message: importStatusMessage(file.name, imported) };
  }
  if (lowerName.endsWith(".doc")) {
    const imported = await importViaServerMarkdown(file, "/api/import/doc", "Word", "doc");
    return { ...imported, message: importStatusMessage(file.name, imported) };
  }
  if (lowerName.endsWith(".epub")) {
    const imported = await importEpub(file, file.name);
    const withType = { ...imported, batch: { ...imported.batch, sourceType: "epub" as const } };
    return { ...withType, message: importStatusMessage(file.name, withType) };
  }
  if (file.name.toLowerCase().endsWith(".docx")) {
    const formData = new FormData();
    formData.append("file", file);
    const response = await fetch("/api/import/docx", {
      method: "POST",
      body: formData
    });
    if (!response.ok) {
      throw new Error(await errorMessageFromResponse(response, "DOCX import failed"));
    }
    const result = (await response.json()) as { html: string; messages?: string[] };
    const imported = importDocxHtml(result.html, file.name, result.messages ?? []);
    return {
      ...imported,
      message: importStatusMessage(file.name, imported)
    };
  }

  const text = await readFileText(file);
  const imported =
    file.name.toLowerCase().endsWith(".md") || file.name.toLowerCase().endsWith(".markdown")
      ? importMarkdown(text, file.name)
      : importTxt(text, file.name);

  return {
    ...imported,
    message: importStatusMessage(file.name, imported)
  };
}
