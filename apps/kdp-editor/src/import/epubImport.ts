import JSZip from "jszip";
import { importDocxHtml } from "./docxImport";

type ImportResult = ReturnType<typeof importDocxHtml>;

export type EpubImportResult = ImportResult & {
  title?: string;
};

function stripUrlSuffix(value: string): string {
  return value.split("#")[0].split("?")[0];
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeZipPath(path: string): string {
  const decoded = safeDecodeURIComponent(stripUrlSuffix(path));
  const parts: string[] = [];
  for (const part of decoded.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

export function resolvePath(base: string, relative: string): string {
  const cleanRelative = safeDecodeURIComponent(stripUrlSuffix(relative));
  if (cleanRelative.startsWith("/")) {
    return normalizeZipPath(cleanRelative.slice(1));
  }
  const parts = normalizeZipPath(base).split("/").slice(0, -1);
  for (const part of cleanRelative.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

function mimeFromPath(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase();
  if (extension === "png") return "image/png";
  if (extension === "gif") return "image/gif";
  if (extension === "webp") return "image/webp";
  if (extension === "svg") return "image/svg+xml";
  return "image/jpeg";
}

export interface EpubSpine {
  title: string;
  documents: string[];
}

/** Reads container.xml -> OPF -> spine order (skipping the navigation document). */
export async function readEpubSpine(zip: JSZip): Promise<EpubSpine> {
  const container = await zip.file("META-INF/container.xml")?.async("string");
  if (!container) throw new Error("This EPUB is missing META-INF/container.xml.");
  const parser = new DOMParser();
  const rawOpfPath = parser.parseFromString(container, "application/xml").querySelector("rootfile")?.getAttribute("full-path");
  if (!rawOpfPath) throw new Error("This EPUB does not declare its package file.");
  const opfPath = normalizeZipPath(rawOpfPath);
  const opfText = await (zip.file(opfPath) ?? zip.file(rawOpfPath))?.async("string");
  if (!opfText) throw new Error("This EPUB package file could not be read.");
  const opf = parser.parseFromString(opfText, "application/xml");
  const manifest = new Map<string, { href: string; properties: string; mediaType: string }>();
  opf.querySelectorAll("manifest > item").forEach((item) => {
    manifest.set(item.getAttribute("id") ?? "", {
      href: item.getAttribute("href") ?? "",
      properties: item.getAttribute("properties") ?? "",
      mediaType: item.getAttribute("media-type") ?? ""
    });
  });
  const documents: string[] = [];
  opf.querySelectorAll("spine > itemref").forEach((ref) => {
    const entry = manifest.get(ref.getAttribute("idref") ?? "");
    if (!entry || entry.properties.includes("nav") || !/html/.test(entry.mediaType)) return;
    documents.push(resolvePath(opfPath, entry.href));
  });
  const title =
    opf.getElementsByTagNameNS("http://purl.org/dc/elements/1.1/", "title")[0]?.textContent?.trim() ??
    opf.querySelector("metadata > title")?.textContent?.trim() ??
    "";
  return { title, documents };
}

export async function importEpub(file: Blob, fileName: string): Promise<EpubImportResult> {
  const zip = await JSZip.loadAsync(file);
  const spine = await readEpubSpine(zip);
  const parser = new DOMParser();
  const sections: string[] = [];
  let skipped = 0;

  for (const path of spine.documents) {
    const source = await zip.file(path)?.async("string");
    if (!source) continue;
    const xhtmlDocument = parser.parseFromString(source, "application/xhtml+xml");
    const hasParserError =
      xhtmlDocument.getElementsByTagName("parsererror").length > 0 || Boolean(xhtmlDocument.querySelector("parsererror"));
    const document =
      hasParserError || !xhtmlDocument.querySelector("body") ? parser.parseFromString(source, "text/html") : xhtmlDocument;
    const body = document.querySelector("body");
    if (!body) continue;
    const text = body.textContent?.replace(/\s+/g, " ").trim() ?? "";
    // Skip cover / blank / tiny navigation pages.
    if (text.length < 2 && !body.querySelector("img")) {
      skipped += 1;
      continue;
    }

    for (const image of Array.from(body.querySelectorAll("img"))) {
      const src = image.getAttribute("src");
      if (!src || src.startsWith("data:")) continue;
      const imagePath = resolvePath(path, src);
      const bytes = await zip.file(imagePath)?.async("base64");
      if (bytes) image.setAttribute("src", `data:${mimeFromPath(imagePath)};base64,${bytes}`);
      else image.remove();
    }

    // Front matter this app writes itself (title page, copyright, contents) is rebuilt on export, so skip it.
    body.querySelectorAll("header, nav, .epub-frontmatter").forEach((element) => element.remove());
    // The importer reads top-level blocks only, so unwrap layout containers (article/section/div).
    const findWrapper = () =>
      Array.from(body.children).find(
        (element) =>
          ["ARTICLE", "SECTION", "DIV", "MAIN"].includes(element.tagName.toUpperCase()) &&
          !Array.from(element.attributes).some((attribute) => attribute.name.startsWith("data-kdp-"))
      );
    for (let wrapper = findWrapper(); wrapper; wrapper = findWrapper()) {
      wrapper.replaceWith(...Array.from(wrapper.childNodes));
    }
    if (!body.textContent?.trim() && !body.querySelector("img")) {
      skipped += 1;
      continue;
    }

    const createHeading = () =>
      body.namespaceURI
        ? body.ownerDocument.createElementNS(body.namespaceURI, "h1")
        : body.ownerDocument.createElement("h1");

    // Each spine document is one chapter: make sure it starts with an h1 so the importer splits there.
    const firstHeading = body.querySelector("h1, h2, h3");
    if (firstHeading && firstHeading.tagName.toUpperCase() !== "H1") {
      const h1 = createHeading();
      while (firstHeading.firstChild) {
        h1.appendChild(firstHeading.firstChild);
      }
      firstHeading.replaceWith(h1);
    } else if (!firstHeading) {
      const h1 = createHeading();
      h1.textContent = `Section ${sections.length + 1}`;
      body.prepend(h1);
    }
    sections.push(body.innerHTML);
  }

  if (!sections.length) throw new Error("No readable chapters were found in this EPUB.");
  const messages = [`Imported ${sections.length} section${sections.length === 1 ? "" : "s"} from the EPUB reading order.`];
  if (skipped) messages.push(`Skipped ${skipped} empty or cover page${skipped === 1 ? "" : "s"}.`);
  const imported = importDocxHtml(sections.join("\n"), fileName, messages);
  return spine.title ? { ...imported, title: spine.title } : imported;
}