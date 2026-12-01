import type { PhrasingContent, Root, RootContent, TableRow } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { sanitizePastedEditorHtml } from "./htmlSanitizer";
import { isOrnamentPresetText } from "./ornamentPresets";
import { isSafeEditorUrl, normalizeUrlForSafety } from "./urlSafety";

const markdownProcessor = unified().use(remarkParse).use(remarkGfm);

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function isSceneBreakLine(line: string): boolean {
  return /^(\*\s*){3,}$/.test(line) || /^(#\s*){3,}$/.test(line);
}

function isHorizontalRuleLine(line: string): boolean {
  return /^---+$/.test(line) || /^(_\s*){3,}$/.test(line);
}

function hasInlineMarkdownSignal(text: string): boolean {
  if (/\[[^\]\n]+\]\(\s*(?:https?:\/\/|mailto:|tel:|#|\/)/i.test(text)) return true;
  if (/(^|[^*])\*\*[^\s*](?:[^*\n]*[^\s*])?\*\*(?!\*)/.test(text)) return true;
  if (/(^|[^_])__[^\s_](?:[^_\n]*[^\s_])?__(?!_)/.test(text)) return true;
  if (/(^|[^*])\*[^\s*](?:[^*\n]*[^\s*])?\*(?!\*)/.test(text)) return true;
  if (/(^|[\s([{"'])_[^\s_](?:[^_\n]*[^\s_])?_(?=$|[\s)\]}"'.,!?:;])/.test(text)) return true;
  if (/(^|[^`])`[^`\n]+`(?!`)/.test(text)) return true;
  return false;
}

function isGfmTableSeparatorLine(line: string): boolean {
  if (!line.includes("|") || !line.includes("-")) return false;
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells = inner.split("|").map((cell) => cell.trim());
  return cells.length >= 1 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function hasGfmPipeTable(lines: string[]): boolean {
  for (let i = 0; i < lines.length - 1; i += 1) {
    const header = lines[i].trim();
    const separator = lines[i + 1].trim();
    if (!header || !separator || !header.includes("|") || !isGfmTableSeparatorLine(separator)) continue;
    const headerCells = header.replace(/^\|/, "").replace(/\|$/, "").split("|");
    const sepCells = separator.replace(/^\|/, "").replace(/\|$/, "").split("|");
    if (headerCells.length === sepCells.length && headerCells.some((cell) => cell.trim().length > 0)) {
      return true;
    }
  }
  return false;
}

export function looksLikeMarkdown(text: string): boolean {
  if (!text || !text.trim()) return false;
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");

  if (hasGfmPipeTable(lines)) return true;

  let listLineCount = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (/^#{1,6}\s+\S/.test(trimmed)) return true;
    if (/^>\s+\S/.test(trimmed) || /^>\s*$/.test(trimmed)) return true;
    if (/^(`{3,}|~{3,})/.test(trimmed)) return true;
    if (isSceneBreakLine(trimmed) || isHorizontalRuleLine(trimmed) || isOrnamentPresetText(trimmed)) {
      return true;
    }

    if (/^[-*+]\s+\S/.test(trimmed) || /^\d+[.)]\s+\S/.test(trimmed)) {
      listLineCount += 1;
      if (listLineCount >= 2) return true;
    }
  }

  return hasInlineMarkdownSignal(normalized);
}

function renderPhrasingChildren(nodes: PhrasingContent[]): string {
  return nodes.map(renderPhrasingNode).join("");
}

function renderPhrasingNode(node: PhrasingContent): string {
  switch (node.type) {
    case "text":
      return escapeHtml(node.value);
    case "strong":
      return `<strong>${renderPhrasingChildren(node.children)}</strong>`;
    case "emphasis":
      return `<em>${renderPhrasingChildren(node.children)}</em>`;
    case "inlineCode":
      return `<code>${escapeHtml(node.value)}</code>`;
    case "delete":
      return renderPhrasingChildren(node.children);
    case "break":
      return "<br />";
    case "link": {
      const inner = renderPhrasingChildren(node.children);
      if (!isSafeEditorUrl(node.url)) return inner;
      return `<a href="${escapeHtml(normalizeUrlForSafety(node.url))}">${inner}</a>`;
    }
    case "image":
      return escapeHtml(node.alt || "");
    case "html":
      return escapeHtml(node.value);
    default:
      if ("children" in node && Array.isArray(node.children)) {
        return renderPhrasingChildren(node.children as PhrasingContent[]);
      }
      if ("value" in node && typeof node.value === "string") {
        return escapeHtml(node.value);
      }
      return "";
  }
}

function sliceSourceLine(source: string, node: { position?: { start?: { offset?: number }; end?: { offset?: number } } }): string {
  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  if (typeof start === "number" && typeof end === "number" && end >= start) {
    return source.slice(start, end).trim();
  }
  return "";
}

function renderThematicBreak(rawLine: string): string {
  const trimmed = rawLine.trim();
  if (isOrnamentPresetText(trimmed)) {
    return `<div data-type="ornamental-break" data-ornament="${escapeHtml(trimmed)}"></div>`;
  }
  if (isSceneBreakLine(trimmed)) {
    return `<div data-type="scene-break" data-marker="${escapeHtml(trimmed || "* * *")}"></div>`;
  }
  return "<hr />";
}

function renderTable(rows: TableRow[]): string {
  if (!rows.length) return "";
  const body = rows
    .map((row, rowIndex) => {
      const cellTag = rowIndex === 0 ? "th" : "td";
      const cells = row.children
        .map((cell) => `<${cellTag}><p>${renderPhrasingChildren(cell.children)}</p></${cellTag}>`)
        .join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");
  return `<table><tbody>${body}</tbody></table>`;
}

function renderBlockNodes(nodes: RootContent[], source: string): string {
  return nodes.map((node) => renderBlockNode(node, source)).join("");
}

function renderBlockNode(node: RootContent, source: string): string {
  switch (node.type) {
    case "heading": {
      const level = Math.min(Math.max(node.depth, 1), 4);
      return `<h${level}>${renderPhrasingChildren(node.children)}</h${level}>`;
    }
    case "paragraph": {
      const raw = sliceSourceLine(source, node);
      if (raw && !raw.includes("\n")) {
        if (isOrnamentPresetText(raw)) {
          return `<div data-type="ornamental-break" data-ornament="${escapeHtml(raw)}"></div>`;
        }
        if (isSceneBreakLine(raw)) {
          return `<div data-type="scene-break" data-marker="${escapeHtml(raw)}"></div>`;
        }
      }
      return `<p>${renderPhrasingChildren(node.children)}</p>`;
    }
    case "blockquote": {
      const inner = renderBlockNodes(node.children, source);
      return `<blockquote>${inner || "<p></p>"}</blockquote>`;
    }
    case "list": {
      const tag = node.ordered ? "ol" : "ul";
      const startAttr =
        node.ordered && typeof node.start === "number" && Number.isInteger(node.start) && node.start > 1
          ? ` start="${node.start}"`
          : "";
      const items = node.children
        .map((item) => {
          const itemChildren = renderBlockNodes(item.children, source);
          return `<li>${itemChildren || "<p></p>"}</li>`;
        })
        .join("");
      return `<${tag}${startAttr}>${items}</${tag}>`;
    }
    case "thematicBreak":
      return renderThematicBreak(sliceSourceLine(source, node));
    case "code": {
      const lines = node.value.replace(/\r\n?/g, "\n").split("\n");
      return `<p>${lines.map((line) => `<code>${escapeHtml(line)}</code>`).join("<br />")}</p>`;
    }
    case "table":
      return renderTable(node.children);
    case "html":
      return `<p>${escapeHtml(node.value)}</p>`;
    default:
      return "";
  }
}

export function markdownToEditorHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n");
  if (!normalized.trim()) return "";
  const tree = markdownProcessor.parse(normalized) as Root;
  const rawHtml = renderBlockNodes(tree.children, normalized);
  return sanitizePastedEditorHtml(rawHtml);
}
