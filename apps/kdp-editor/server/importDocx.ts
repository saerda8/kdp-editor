import mammoth from "mammoth";
import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";

export interface DocxImportResult {
  html: string;
  messages: string[];
}

interface ParagraphLayout {
  style: string;
  runs: RunLayout[];
  paragraphStyleId?: string;
  listMarker?: {
    key: string;
    continuation: boolean;
  };
  numbering?: {
    key: string;
    level: number;
    start: number;
  };
}

interface RunLayout {
  style: string;
}

function numericCssValue(value: number): string {
  return String(Number(value.toFixed(4)));
}

function wordColor(value: string): string {
  return /^[0-9a-f]{6}$/i.test(value) ? `#${value.toUpperCase()}` : "";
}

function safeFontFamily(value: string): string {
  const font = value.trim();
  return font && font.length <= 80 && !/[;'"<>\\]/.test(font) ? font : "";
}

function highlightColor(value: string): string {
  const colors: Record<string, string> = {
    black: "#000000",
    blue: "#0000FF",
    cyan: "#00FFFF",
    green: "#00FF00",
    magenta: "#FF00FF",
    red: "#FF0000",
    yellow: "#FFFF00",
    white: "#FFFFFF",
    darkBlue: "#000080",
    darkCyan: "#008080",
    darkGreen: "#008000",
    darkMagenta: "#800080",
    darkRed: "#800000",
    darkYellow: "#808000",
    darkGray: "#808080",
    lightGray: "#C0C0C0"
  };
  return colors[value] ?? "";
}

function runLayouts(paragraph: Element): RunLayout[] {
  return Array.from(paragraph.getElementsByTagName("w:r")).map((run) => {
    const properties = run.getElementsByTagName("w:rPr").item(0);
    if (!properties) return { style: "" };

    const font = safeFontFamily(properties.getElementsByTagName("w:rFonts").item(0)?.getAttribute("w:ascii") ?? "");
    const halfPoints = Number(properties.getElementsByTagName("w:sz").item(0)?.getAttribute("w:val") ?? "");
    const fontSize = Number.isFinite(halfPoints) && halfPoints > 0 && halfPoints <= 400 ? halfPoints / 2 : 0;
    const color = wordColor(properties.getElementsByTagName("w:color").item(0)?.getAttribute("w:val") ?? "");
    const shading = wordColor(properties.getElementsByTagName("w:shd").item(0)?.getAttribute("w:fill") ?? "");
    const highlight = highlightColor(properties.getElementsByTagName("w:highlight").item(0)?.getAttribute("w:val") ?? "");
    const declarations = [
      ...(font ? [`font-family: ${font}`] : []),
      ...(fontSize > 0 ? [`font-size: ${numericCssValue(fontSize)}pt`] : []),
      ...(color ? [`color: ${color}`] : []),
      ...(shading || highlight ? [`background-color: ${shading || highlight}`] : [])
    ];
    return { style: declarations.join("; ") };
  });
}

function numberingStarts(xml: string) {
  const abstractStarts = new Map<string, number>();
  const numberings = new Map<string, string>();
  const overrides = new Map<string, number>();
  if (!xml) return { abstractStarts, numberings, overrides };

  const document = new DOMParser().parseFromString(xml, "application/xml");
  Array.from(document.getElementsByTagName("w:abstractNum")).forEach((abstractNumbering) => {
    const abstractId = abstractNumbering.getAttribute("w:abstractNumId") ?? "";
    Array.from(abstractNumbering.getElementsByTagName("w:lvl")).forEach((level) => {
      const levelIndex = level.getAttribute("w:ilvl") ?? "0";
      const start = Number(level.getElementsByTagName("w:start").item(0)?.getAttribute("w:val") ?? "1");
      if (abstractId && Number.isInteger(start) && start > 0) abstractStarts.set(`${abstractId}:${levelIndex}`, start);
    });
  });

  Array.from(document.getElementsByTagName("w:num")).forEach((numbering) => {
    const numId = numbering.getAttribute("w:numId") ?? "";
    const abstractId = numbering.getElementsByTagName("w:abstractNumId").item(0)?.getAttribute("w:val") ?? "";
    if (numId && abstractId) numberings.set(numId, abstractId);
    Array.from(numbering.getElementsByTagName("w:lvlOverride")).forEach((override) => {
      const levelIndex = override.getAttribute("w:ilvl") ?? "0";
      const start = Number(override.getElementsByTagName("w:startOverride").item(0)?.getAttribute("w:val") ?? "");
      if (numId && Number.isInteger(start) && start > 0) overrides.set(`${numId}:${levelIndex}`, start);
    });
  });

  return { abstractStarts, numberings, overrides };
}

function paragraphNumbering(properties: Element, starts: ReturnType<typeof numberingStarts>) {
  const numbering = properties.getElementsByTagName("w:numPr").item(0);
  if (!numbering) return undefined;
  const numId = numbering.getElementsByTagName("w:numId").item(0)?.getAttribute("w:val") ?? "";
  const level = Number(numbering.getElementsByTagName("w:ilvl").item(0)?.getAttribute("w:val") ?? "0");
  const abstractId = starts.numberings.get(numId);
  if (!numId || !abstractId || !Number.isInteger(level) || level < 0) return undefined;
  const start = starts.overrides.get(`${numId}:${level}`) ?? starts.abstractStarts.get(`${abstractId}:${level}`) ?? 1;
  return { key: numId, level, start };
}

function paragraphListMarker(properties: Element) {
  const styleId = properties.getElementsByTagName("w:pStyle").item(0)?.getAttribute("w:val") ?? "";
  const match = styleId.match(/^KdpList(Continuation)?_([a-z0-9_-]+)$/i);
  return match ? { key: match[2], continuation: Boolean(match[1]) } : undefined;
}

async function paragraphLayouts(buffer: Buffer): Promise<ParagraphLayout[]> {
  const zip = await JSZip.loadAsync(buffer);
  const xml = (await zip.file("word/document.xml")?.async("string")) ?? "";
  const numberingXml = (await zip.file("word/numbering.xml")?.async("string")) ?? "";
  if (!xml) return [];

  const document = new DOMParser().parseFromString(xml, "application/xml");
  const starts = numberingStarts(numberingXml);
  return Array.from(document.getElementsByTagName("w:p")).map((paragraph) => {
    const properties = paragraph.getElementsByTagName("w:pPr").item(0);
    if (!properties) return { style: "", runs: runLayouts(paragraph) };

    const alignmentValue = properties.getElementsByTagName("w:jc").item(0)?.getAttribute("w:val") ?? "";
    const alignment = alignmentValue === "left" || alignmentValue === "center" || alignmentValue === "right" ? alignmentValue : "";
    const spacing = properties.getElementsByTagName("w:spacing").item(0);
    const lineValue = Number(spacing?.getAttribute("w:line") ?? "");
    const lineRule = spacing?.getAttribute("w:lineRule") || "auto";
    const lineHeight = Number.isFinite(lineValue) && lineValue > 0 && lineRule === "auto" ? lineValue / 240 : 0;
    const indentValue = Number(properties.getElementsByTagName("w:ind").item(0)?.getAttribute("w:firstLine") ?? "");
    const firstLineIndent = Number.isFinite(indentValue) && indentValue > 0 ? indentValue / 360 : 0;
    const declarations = [
      ...(alignment ? [`text-align: ${alignment}`] : []),
      ...(lineHeight > 0 ? [`line-height: ${numericCssValue(lineHeight)}`] : []),
      ...(firstLineIndent > 0 ? [`text-indent: ${numericCssValue(firstLineIndent)}em`] : [])
    ];
    return {
      style: declarations.join("; "),
      runs: runLayouts(paragraph),
      paragraphStyleId: properties.getElementsByTagName("w:pStyle").item(0)?.getAttribute("w:val") ?? undefined,
      numbering: paragraphNumbering(properties, starts),
      listMarker: paragraphListMarker(properties)
    };
  });
}

function headingLevel(element: { styleId?: string | null; styleName?: string | null }): number | null {
  for (const style of [element.styleId, element.styleName]) {
    const match = style?.match(/^Heading\s*([1-6])$/i);
    if (match) return Number(match[1]);
  }
  return null;
}

function layoutTransform(layouts: ParagraphLayout[], styleMap: string[]) {
  let paragraphIndex = 0;
  const mappedLists = new Set<string>();

  const transformParagraphChildren = (element: any, layout: ParagraphLayout, paragraphNumber: number) => {
    let runIndex = 0;
    const transform = (child: any): any => {
      const transformed = Array.isArray(child?.children)
        ? { ...child, children: child.children.map((nested: any) => transform(nested)) }
        : child;
      if (transformed?.type !== "run") return transformed;

      const run = layout.runs[runIndex++];
      const runStyle = transformed.styleId ?? transformed.styleName;
      const noteReferenceStyle = runStyle?.match(/^KdpNoteRef_(footnote|endnote)_([a-z0-9_-]+)$/i);
      if (noteReferenceStyle) {
        const styleId = `KdpNoteRef${paragraphNumber}_${runIndex}`;
        const noteId = `${noteReferenceStyle[1].toLowerCase()}-${noteReferenceStyle[2]}`;
        styleMap.push(`r.${styleId} => sup > a[href='#${noteId}']`);
        return { ...transformed, styleId, styleName: null };
      }
      if (runStyle === "KdpTableHeader") {
        if (!run?.style) return { ...transformed, styleId: null, styleName: null };
        const styleId = `KdpRun${paragraphNumber}_${runIndex}`;
        styleMap.push(`r.${styleId} => span[style='${run.style}']`);
        return { ...transformed, styleId, styleName: null };
      }
      if (!run?.style) return transformed;
      if (runStyle && !/^Hyperlink$/i.test(runStyle)) return transformed;
      const styleId = `KdpRun${paragraphNumber}_${runIndex}`;
      styleMap.push(`r.${styleId} => span[style='${run.style}']`);
      return { ...transformed, styleId, styleName: null };
    };
    return Array.isArray(element.children) ? element.children.map((child: any) => transform(child)) : element.children;
  };

  const transform = (element: any): any => {
    if (element?.type !== "paragraph") {
      return Array.isArray(element?.children)
        ? { ...element, children: element.children.map((child: any) => transform(child)) }
        : element;
    }

    const paragraphNumber = ++paragraphIndex;
    const layout = layouts[paragraphNumber - 1] ?? { style: "", runs: [] };
    const transformed = { ...element, children: transformParagraphChildren(element, layout, paragraphNumber) };
    if (layout.paragraphStyleId === "KdpBookTitle" || layout.paragraphStyleId === "KdpBookAuthor") {
      const styleId = `KdpBookMetadata${paragraphNumber}`;
      const attribute = layout.paragraphStyleId === "KdpBookTitle" ? "data-kdp-book-title" : "data-kdp-book-author";
      styleMap.push(`p.${styleId} => p[${attribute}='true']:fresh`);
      return { ...transformed, styleId, styleName: null };
    }
    if (layout.paragraphStyleId === "KdpParagraph" || layout.paragraphStyleId === "KdpDivider") {
      const styleId = `KdpSemanticParagraph${paragraphNumber}`;
      const attribute = layout.paragraphStyleId === "KdpParagraph" ? "data-kdp-paragraph" : "data-kdp-divider";
      const styleAttribute = layout.style ? `[style='${layout.style}']` : "";
      styleMap.push(`p.${styleId} => p[${attribute}='true']${styleAttribute}:fresh`);
      return { ...transformed, styleId, styleName: null };
    }
    if (layout.paragraphStyleId === "KdpContentHeading1") {
      const styleId = `KdpContentHeading1${paragraphNumber}`;
      const styleAttribute = layout.style ? `[style='${layout.style}']` : "";
      styleMap.push(`p.${styleId} => h1[data-kdp-content-heading='true']${styleAttribute}:fresh`);
      return { ...transformed, styleId, styleName: null };
    }
    if (layout.paragraphStyleId === "KdpBlockquote") {
      const styleId = `KdpBlockquote${paragraphNumber}`;
      const styleAttribute = layout.style ? `[style='${layout.style}']` : "";
      styleMap.push(`p.${styleId} => blockquote > p${styleAttribute}:fresh`);
      return { ...transformed, styleId, styleName: null };
    }
    if (layout.paragraphStyleId === "KdpSceneBreak" || layout.paragraphStyleId === "KdpOrnamentalBreak") {
      const styleId = `KdpPublishingBreak${paragraphNumber}`;
      const styleAttribute = layout.style ? `[style='${layout.style}']` : "";
      const attribute = layout.paragraphStyleId === "KdpSceneBreak" ? "data-kdp-scene-break" : "data-kdp-ornamental-break";
      styleMap.push(`p.${styleId} => p[${attribute}='true']${styleAttribute}:fresh`);
      return { ...transformed, styleId, styleName: null };
    }
    if (layout.paragraphStyleId === "KdpNotesHeading") {
      const styleId = `KdpNotesHeading${paragraphNumber}`;
      styleMap.push(`p.${styleId} => div[data-kdp-notes='true'] > h2[data-kdp-notes-heading='true']:fresh`);
      return { ...transformed, styleId, styleName: null };
    }
    const noteBodyStyle = layout.paragraphStyleId?.match(/^KdpNoteBody_(footnote|endnote)_([a-z0-9_-]+)_(\d+)$/i);
    if (noteBodyStyle) {
      const styleId = `KdpNoteBody${paragraphNumber}`;
      const noteId = `${noteBodyStyle[1].toLowerCase()}-${noteBodyStyle[2]}`;
      styleMap.push(
        `p.${styleId} => div[data-kdp-notes='true'] > div[data-kdp-note-definition='${noteId}'] > p[data-kdp-note-line='${noteBodyStyle[3]}']:fresh`
      );
      return { ...transformed, styleId, styleName: null };
    }
    const verseStyle = layout.paragraphStyleId?.match(/^KdpVerse_([a-z0-9_-]+)$/i);
    if (verseStyle) {
      const styleId = `KdpVerse${paragraphNumber}`;
      const styleAttribute = layout.style ? `[style='${layout.style}']` : "";
      styleMap.push(`p.${styleId} => div[data-kdp-verse='${verseStyle[1]}'] > p${styleAttribute}:fresh`);
      return { ...transformed, styleId, styleName: null };
    }
    const writtenNoteStyle = layout.paragraphStyleId?.match(/^KdpWrittenNote(Title|Body)_([a-z0-9_-]+)$/i);
    if (writtenNoteStyle) {
      const styleId = `KdpWrittenNote${paragraphNumber}`;
      const styleAttribute = layout.style ? `[style='${layout.style}']` : "";
      const childPath =
        writtenNoteStyle[1].toLowerCase() === "title"
          ? `h3[data-kdp-written-note-title='true']${styleAttribute}:fresh`
          : `p${styleAttribute}:fresh`;
      styleMap.push(`p.${styleId} => div[data-kdp-written-note='${writtenNoteStyle[2]}'] > ${childPath}`);
      return { ...transformed, styleId, styleName: null };
    }
    const textMessageStyle = layout.paragraphStyleId?.match(
      /^KdpTextMessage(Sender|Body)_([a-z0-9_-]+)_(\d+)_(incoming|outgoing)$/i
    );
    if (textMessageStyle) {
      const styleId = `KdpTextMessage${paragraphNumber}`;
      const childPath =
        textMessageStyle[1].toLowerCase() === "sender"
          ? "h4[data-kdp-message-sender='true']:fresh"
          : "p:fresh";
      styleMap.push(
        `p.${styleId} => div[data-kdp-text-message='${textMessageStyle[2]}'] > div[data-kdp-message-entry='${textMessageStyle[3]}'][data-direction='${textMessageStyle[4].toLowerCase()}'] > ${childPath}`
      );
      return { ...transformed, styleId, styleName: null };
    }
    const imageStyle = layout.paragraphStyleId?.match(
      /^KdpImage(Asset|Caption)_([a-z0-9_-]+)_(auto|small|medium|full)_(\d+)x(\d+)$/i
    );
    if (imageStyle) {
      const styleId = `KdpImage${paragraphNumber}`;
      const childAttribute = imageStyle[1].toLowerCase() === "asset" ? "data-kdp-image-asset" : "data-kdp-image-caption";
      styleMap.push(
        `p.${styleId} => div[data-kdp-image='${imageStyle[2]}'][data-display-width='${imageStyle[3].toLowerCase()}'][data-image-width='${imageStyle[4]}'][data-image-height='${imageStyle[5]}'] > p[${childAttribute}='true']:fresh`
      );
      return { ...transformed, styleId, styleName: null };
    }
    if (layout.listMarker?.continuation) {
      const styleId = `KdpContinuation${paragraphNumber}`;
      const styleAttribute = layout.style ? `[style='${layout.style}']` : "";
      styleMap.push(
        `p.${styleId} => p[data-kdp-list='${layout.listMarker.key}'][data-kdp-list-continuation='true']${styleAttribute}:fresh`
      );
      return { ...transformed, styleId, styleName: null };
    }
    if (transformed.numbering) {
      if (Number(transformed.numbering.level) === 0 && layout.numbering) {
        const listKey = layout.listMarker?.key ?? layout.numbering.key;
        const tagName = transformed.numbering.isOrdered ? "ol" : "ul";
        const startAttribute = transformed.numbering.isOrdered && layout.numbering.start > 1 ? `[start='${layout.numbering.start}']` : "";
        const styleId = `KdpList${listKey}_${transformed.numbering.isOrdered ? "o" : "u"}_${layout.numbering.start}`;
        if (!mappedLists.has(styleId)) {
          styleMap.push(`p.${styleId} => ${tagName}[data-kdp-list='${listKey}']${startAttribute} > li:fresh`);
          mappedLists.add(styleId);
        }
        return { ...transformed, styleId, styleName: null };
      }
      return transformed;
    }
    if (!layout.style) return transformed;
    const level = headingLevel(transformed);
    const paragraphStyle = transformed.styleId ?? transformed.styleName;
    const knownBodyStyle = !paragraphStyle || /^(Normal|Body)$/i.test(paragraphStyle);
    if (!level && !knownBodyStyle) return transformed;

    const styleId = `KdpLayout${paragraphNumber}`;
    const tagName = level ? `h${level}` : "p";
    styleMap.push(`p.${styleId} => ${tagName}[style='${layout.style}']:fresh`);
    return { ...transformed, styleId, styleName: null };
  };

  return transform;
}

export async function importDocxBuffer(buffer: Buffer): Promise<DocxImportResult> {
  const layouts = await paragraphLayouts(buffer);
  const styleMap: string[] = ["u => u", "br[type='page'] => br[data-kdp-page-break='true']"];
  const result = await mammoth.convertToHtml(
    { buffer },
    {
      styleMap,
      transformDocument: layoutTransform(layouts, styleMap)
    }
  );
  return {
    html: result.value,
    messages: result.messages.map((message) => message.message)
  };
}
