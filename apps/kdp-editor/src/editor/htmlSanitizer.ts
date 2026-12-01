import { isSafeEditorUrl, normalizeUrlForSafety } from "./urlSafety";

const DROP_WITH_CONTENT = new Set(["script", "style", "iframe", "object", "embed", "meta", "link", "svg", "math"]);
const GENERIC_BLOCK_ELEMENTS = new Set(["article", "aside", "div", "footer", "header", "main", "nav", "section"]);
const ALLOWED_ELEMENTS = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "code",
  "em",
  ...GENERIC_BLOCK_ELEMENTS,
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "span",
  "strong",
  "sup",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "u",
  "ul"
]);
const ALLOWED_STYLES = new Set([
  "background-color",
  "color",
  "font-family",
  "font-size",
  "line-height",
  "text-align",
  "text-indent"
]);
const INLINE_TEXT_STYLES = new Set(["background-color", "color", "font-family", "font-size"]);
const BLOCK_STYLE_ELEMENTS = new Set([...GENERIC_BLOCK_ELEMENTS, "p", "pre", "h1", "h2", "h3", "h4", "h5", "h6"]);
const BLOCK_STYLES = new Set(["line-height", "text-align", "text-indent"]);
const GENERIC_BLOCK_CHILD_ELEMENTS = new Set([
  ...GENERIC_BLOCK_ELEMENTS,
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "li",
  "ol",
  "p",
  "table",
  "ul"
]);
const BLOCK_STYLE_RECEIVER_ELEMENTS = new Set(["blockquote", "li", "td", "th"]);
const DIRECT_BLOCK_ELEMENTS = new Set([...GENERIC_BLOCK_CHILD_ELEMENTS, "img"]);
const TEXT_CONTAINER_STYLE_ELEMENTS = new Set(["blockquote", "div", "li", "ol", "table", "tbody", "td", "th", "thead", "tr", "ul"]);
const STYLE_WRAPPED_INLINE_ELEMENTS = new Set(["a", "code", "em", "i", "strong", "b", "u"]);
const SEMANTIC_STYLE_INLINE_ELEMENTS = new Set(["a", "b", "code", "em", "i", "mark", "span", "strong", "u"]);
const INLINE_ONLY_ELEMENTS = new Set(["a", "b", "br", "code", "em", "i", "mark", "span", "strong", "u"]);
const SAFE_STYLE_VALUE = /^[#(),.%\w\s"'-]+$/;
const SAFE_IMAGE_DATA_URL = /^data:(image\/(?:png|jpe?g|gif|webp));base64,/i;
const SAFE_PROJECT_ASSET_ID = /^[\w-]+$/;
const SAFE_TEXT_MESSAGE_ENTRY_ID = /^[\w-]+$/;
const suppressedInheritedTags = new WeakMap<Element, Set<string>>();

function unwrap(element: Element) {
  const parent = element.parentNode;
  if (!parent) return;
  while (element.firstChild) parent.insertBefore(element.firstChild, element);
  parent.removeChild(element);
}

function replaceElementTag(element: Element, tagName: string, suppressedTags: Set<string>) {
  const replacement = element.ownerDocument.createElement(tagName);
  Array.from(element.attributes).forEach((attribute) => replacement.setAttribute(attribute.name, attribute.value));
  while (element.firstChild) replacement.appendChild(element.firstChild);
  if (suppressedTags.size) suppressedInheritedTags.set(replacement, suppressedTags);
  element.replaceWith(replacement);
}

function preservePreformattedLineBreaks(element: Element) {
  Array.from(element.childNodes).forEach((child) => {
    if (child.nodeType === Node.ELEMENT_NODE) {
      preservePreformattedLineBreaks(child as Element);
      return;
    }
    if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.includes("\n")) return;

    const fragment = element.ownerDocument.createDocumentFragment();
    child.textContent.split(/\r?\n/).forEach((line, index) => {
      if (index) fragment.appendChild(element.ownerDocument.createElement("br"));
      if (line) fragment.appendChild(element.ownerDocument.createTextNode(line));
    });
    child.replaceWith(fragment);
  });
}

function sanitizeStyle(value: string | null) {
  if (!value) return "";
  const styles: string[] = [];

  value.split(";").forEach((part) => {
    const separator = part.indexOf(":");
    if (separator < 0) return;
    const property = part.slice(0, separator).trim().toLowerCase();
    const rawValue = part.slice(separator + 1).trim();
    if (!ALLOWED_STYLES.has(property)) return;
    if (!rawValue || !SAFE_STYLE_VALUE.test(rawValue)) return;
    if (property === "text-align" && !["left", "center", "right"].includes(rawValue.toLowerCase())) return;
    if ((property === "font-size" || property === "line-height" || property === "text-indent") && !(Number.parseFloat(rawValue) > 0)) return;
    if (/url\s*\(|expression\s*\(/i.test(rawValue)) return;
    styles.push(`${property}: ${rawValue}`);
  });

  return styles.join("; ");
}

function filterStyleProperties(style: string, properties: Set<string>) {
  return style
    .split(";")
    .map((part) => part.trim())
    .filter((part) => {
      const separator = part.indexOf(":");
      if (separator < 0) return false;
      return properties.has(part.slice(0, separator).trim().toLowerCase());
    })
    .join("; ");
}

function styleDeclarations(style: string | null) {
  const declarations = new Map<string, string>();
  style?.split(";").forEach((part) => {
    const separator = part.indexOf(":");
    if (separator < 0) return;
    const property = part.slice(0, separator).trim().toLowerCase();
    const value = part.slice(separator + 1).trim();
    if (property && value) declarations.set(property, `${property}: ${value}`);
  });
  return declarations;
}

function mergedInheritedStyle(style: string, explicitStyles: Map<string, string>) {
  const inheritedStyles = styleDeclarations(style);
  if (![...inheritedStyles.keys()].some((property) => !explicitStyles.has(property))) return "";
  explicitStyles.forEach((declaration, property) => inheritedStyles.set(property, declaration));
  return [...inheritedStyles.values()].join("; ");
}

function rawStyleValue(style: string | null, property: string) {
  if (!style) return "";
  const match = style
    .split(";")
    .map((part) => {
      const separator = part.indexOf(":");
      if (separator < 0) return null;
      return {
        property: part.slice(0, separator).trim().toLowerCase(),
        value: part.slice(separator + 1).trim().toLowerCase()
      };
    })
    .find((part) => part?.property === property);
  return match?.value ?? "";
}

function semanticTagsFromStyle(style: string | null, tagName: string): string[] {
  const tags: string[] = [];
  const fontWeight = rawStyleValue(style, "font-weight");
  const numericWeight = Number(fontWeight);
  if (
    tagName !== "strong" &&
    tagName !== "b" &&
    (fontWeight === "bold" || fontWeight === "bolder" || (Number.isFinite(numericWeight) && numericWeight >= 600))
  ) {
    tags.push("strong");
  }

  const fontStyle = rawStyleValue(style, "font-style");
  if (tagName !== "em" && tagName !== "i" && (fontStyle === "italic" || fontStyle === "oblique")) {
    tags.push("em");
  }

  const textDecoration = `${rawStyleValue(style, "text-decoration")} ${rawStyleValue(style, "text-decoration-line")}`;
  if (tagName !== "u" && /\bunderline\b/.test(textDecoration)) {
    tags.push("u");
  }

  return tags;
}

function suppressedSemanticTagsFromStyle(style: string | null) {
  const tags = new Set<string>();
  const fontWeight = rawStyleValue(style, "font-weight");
  const numericWeight = Number(fontWeight);
  if (
    fontWeight === "normal" ||
    fontWeight === "lighter" ||
    (Number.isFinite(numericWeight) && numericWeight > 0 && numericWeight < 600)
  ) {
    tags.add("strong");
  }
  if (rawStyleValue(style, "font-style") === "normal") tags.add("em");
  const textDecoration = `${rawStyleValue(style, "text-decoration")} ${rawStyleValue(style, "text-decoration-line")}`;
  if (/\bnone\b/.test(textDecoration)) tags.add("u");
  return tags;
}

export function isSafeImageSrc(value: string) {
  const normalized = normalizeUrlForSafety(value);
  if (!normalized) return false;
  if (SAFE_IMAGE_DATA_URL.test(normalized)) return true;
  if (normalized.startsWith("#") || /^(?:mailto|tel):/i.test(normalized)) return false;
  return isSafeEditorUrl(normalized);
}

function positiveImageDimension(value: string | null) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : "";
}

function sanitizeTextMessageEntries(value: string | null) {
  if (!value) return "";
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || !parsed.length) return "";

    const ids = new Set<string>();
    const entries = parsed.map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const entry = item as Record<string, unknown>;
      if (
        typeof entry.id !== "string" ||
        !SAFE_TEXT_MESSAGE_ENTRY_ID.test(entry.id) ||
        ids.has(entry.id) ||
        typeof entry.sender !== "string" ||
        (entry.direction !== "incoming" && entry.direction !== "outgoing") ||
        typeof entry.text !== "string"
      ) {
        return null;
      }
      ids.add(entry.id);
      return { id: entry.id, sender: entry.sender, direction: entry.direction, text: entry.text };
    });
    return entries.every(Boolean) ? JSON.stringify(entries) : "";
  } catch {
    return "";
  }
}

function wrapChildrenWithStyle(element: Element, style: string) {
  const wrapper = element.ownerDocument.createElement("span");
  wrapper.setAttribute("style", style);
  while (element.firstChild) wrapper.appendChild(element.firstChild);
  element.appendChild(wrapper);
}

function wrapChildrenWithTags(element: Element, tagNames: string[]) {
  tagNames.forEach((tagName) => {
    const wrapper = element.ownerDocument.createElement(tagName);
    while (element.firstChild) wrapper.appendChild(element.firstChild);
    element.appendChild(wrapper);
  });
}

function semanticTagForElement(tagName: string) {
  if (tagName === "strong" || tagName === "b") return "strong";
  if (tagName === "em" || tagName === "i") return "em";
  if (tagName === "u") return "u";
  return "";
}

function wrapTextNodesWithTags(element: Element, tagNames: string[], activeTags = new Set<string>()) {
  if (!tagNames.length) return;

  Array.from(element.childNodes).forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      if (!child.textContent) return;
      const missingTags = tagNames.filter((tagName) => !activeTags.has(tagName));
      if (!missingTags.length) return;

      const referenceNode = child.nextSibling;
      let wrappedNode: Node = child;
      missingTags.forEach((tagName) => {
        const wrapper = element.ownerDocument.createElement(tagName);
        wrapper.appendChild(wrappedNode);
        wrappedNode = wrapper;
      });
      element.insertBefore(wrappedNode, referenceNode);
      return;
    }

    if (child.nodeType === Node.ELEMENT_NODE) {
      const childElement = child as Element;
      const childTagName = childElement.tagName.toLowerCase();
      if (childTagName === "br" || childTagName === "img") return;

      const nextActiveTags = new Set(activeTags);
      const activeTag = semanticTagForElement(childTagName);
      if (activeTag) nextActiveTags.add(activeTag);
      const suppressedTags = suppressedInheritedTags.get(childElement);
      const inheritedTagNames = suppressedTags ? tagNames.filter((tagName) => !suppressedTags.has(tagName)) : tagNames;
      wrapTextNodesWithTags(childElement, inheritedTagNames, nextActiveTags);
    }
  });
}

function wrapTextNodesWithStyle(element: Element, style: string, explicitStyles = new Map<string, string>()) {
  Array.from(element.childNodes).forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      if (!child.textContent) return;
      const inheritedStyle = mergedInheritedStyle(style, explicitStyles);
      if (!inheritedStyle) return;
      const wrapper = element.ownerDocument.createElement("span");
      wrapper.setAttribute("style", inheritedStyle);
      element.insertBefore(wrapper, child);
      wrapper.appendChild(child);
      return;
    }

    if (child.nodeType === Node.ELEMENT_NODE) {
      const childElement = child as Element;
      const tagName = childElement.tagName.toLowerCase();
      if (tagName === "br" || tagName === "img") return;
      const childExplicitStyles = new Map(explicitStyles);
      const childInlineStyle = filterStyleProperties(childElement.getAttribute("style") ?? "", INLINE_TEXT_STYLES);
      styleDeclarations(childInlineStyle).forEach((declaration, property) => childExplicitStyles.set(property, declaration));
      if (tagName === "mark" && !childExplicitStyles.has("background-color")) {
        childExplicitStyles.set("background-color", "background-color: #fff2a8");
      }
      wrapTextNodesWithStyle(childElement, style, childExplicitStyles);
    }
  });
}

function wrapDirectInlineRunsWithBlockStyle(element: Element, style: string) {
  let inlineRun: Node[] = [];
  const flush = () => {
    if (!inlineRun.length) return;
    const nodes = inlineRun;
    inlineRun = [];
    if (!nodes.some((node) => node.nodeType === Node.ELEMENT_NODE || Boolean(node.textContent?.trim()))) return;

    const paragraph = element.ownerDocument.createElement("p");
    paragraph.setAttribute("style", style);
    element.insertBefore(paragraph, nodes[0]);
    nodes.forEach((node) => paragraph.appendChild(node));
  };

  Array.from(element.childNodes).forEach((child) => {
    if (child.nodeType === Node.ELEMENT_NODE && DIRECT_BLOCK_ELEMENTS.has((child as Element).tagName.toLowerCase())) {
      flush();
      return;
    }
    inlineRun.push(child);
  });
  flush();
}

function propagateBlockStyle(element: Element, style: string) {
  const receivers = [
    ...(BLOCK_STYLE_RECEIVER_ELEMENTS.has(element.tagName.toLowerCase()) ? [element] : []),
    ...Array.from(element.querySelectorAll("blockquote, li, td, th"))
  ];
  receivers.forEach((receiver) => wrapDirectInlineRunsWithBlockStyle(receiver, style));

  element.querySelectorAll("p, h1, h2, h3, h4").forEach((blockElement) => {
    const explicitStyle = filterStyleProperties(blockElement.getAttribute("style") ?? "", BLOCK_STYLES);
    const mergedStyle = mergedInheritedStyle(style, styleDeclarations(explicitStyle));
    if (mergedStyle) blockElement.setAttribute("style", mergedStyle);
  });
}

function sanitizeElement(element: Element) {
  const tagName = element.tagName.toLowerCase();

  if (DROP_WITH_CONTENT.has(tagName)) {
    element.remove();
    return;
  }

  Array.from(element.childNodes).forEach(sanitizeNode);
  if (tagName === "pre") preservePreformattedLineBreaks(element);
  const genericBlockHasBlockChildren =
    GENERIC_BLOCK_ELEMENTS.has(tagName) &&
    Array.from(element.children).some((child) => GENERIC_BLOCK_CHILD_ELEMENTS.has(child.tagName.toLowerCase()));

  if (!ALLOWED_ELEMENTS.has(tagName)) {
    unwrap(element);
    return;
  }

  const href = element.getAttribute("href");
  const src = element.getAttribute("src");
  const alt = element.getAttribute("alt");
  const assetId = element.getAttribute("data-asset-id");
  const assetName = element.getAttribute("data-asset-name");
  const assetMime = element.getAttribute("data-asset-mime");
  const assetWidth = positiveImageDimension(element.getAttribute("data-asset-width"));
  const assetHeight = positiveImageDimension(element.getAttribute("data-asset-height"));
  const imageCaption = element.getAttribute("data-caption");
  const imageDisplayWidth = element.getAttribute("data-display-width");
  const rawStyle = element.getAttribute("style");
  const suppressedTags = suppressedSemanticTagsFromStyle(rawStyle);
  if (suppressedTags.size) suppressedInheritedTags.set(element, suppressedTags);
  const style = sanitizeStyle(element.getAttribute("style"));
  const noteType = element.getAttribute("data-type");
  const noteId = element.getAttribute("data-note-id");
  const noteKind = element.getAttribute("data-note-kind");
  const noteText = element.getAttribute("data-note-text");
  const sceneBreakMarker = element.getAttribute("data-marker");
  const ornamentalBreakOrnament = element.getAttribute("data-ornament");
  const textMessageEntries = element.getAttribute("data-entries");
  const clipboardSlice = element.getAttribute("data-pm-slice");
  const semanticContainerType =
    tagName === "div" && (noteType === "verse" || noteType === "written-note") ? noteType : null;
  const listStart = element.getAttribute("start");

  Array.from(element.attributes).forEach((attribute) => element.removeAttribute(attribute.name));

  if (tagName === "div" && noteType === "page-break") {
    element.replaceChildren();
    element.setAttribute("data-type", noteType);
    return;
  }

  if (tagName === "div" && noteType === "scene-break") {
    element.replaceChildren();
    element.setAttribute("data-type", noteType);
    if (sceneBreakMarker !== null) element.setAttribute("data-marker", sceneBreakMarker);
    return;
  }

  if (tagName === "div" && noteType === "ornamental-break") {
    element.replaceChildren();
    element.setAttribute("data-type", noteType);
    if (ornamentalBreakOrnament !== null) element.setAttribute("data-ornament", ornamentalBreakOrnament);
    return;
  }

  if (tagName === "div" && noteType === "text-message") {
    const safeEntries = sanitizeTextMessageEntries(textMessageEntries);
    element.replaceChildren();
    element.setAttribute("data-type", noteType);
    if (safeEntries) element.setAttribute("data-entries", safeEntries);
    return;
  }

  if (semanticContainerType) {
    element.setAttribute("data-type", semanticContainerType);
    if (clipboardSlice === "0 0 []") element.setAttribute("data-pm-slice", clipboardSlice);
  }

  if (tagName === "a" && href) {
    if (isSafeEditorUrl(href)) element.setAttribute("href", normalizeUrlForSafety(href));
  }

  if (tagName === "img") {
    if (!src || !isSafeImageSrc(src)) {
      element.remove();
      return;
    }
    const normalizedSrc = normalizeUrlForSafety(src);
    const dataMime = normalizedSrc.match(SAFE_IMAGE_DATA_URL)?.[1]?.toLowerCase();
    element.setAttribute("src", normalizedSrc);
    if (alt) element.setAttribute("alt", alt);
    if (dataMime && assetId && SAFE_PROJECT_ASSET_ID.test(assetId)) {
      element.setAttribute("data-asset-id", assetId);
      if (assetName) element.setAttribute("data-asset-name", assetName);
      if (assetMime?.toLowerCase() === dataMime) element.setAttribute("data-asset-mime", dataMime);
      if (assetWidth) element.setAttribute("data-asset-width", assetWidth);
      if (assetHeight) element.setAttribute("data-asset-height", assetHeight);
      if (imageCaption) element.setAttribute("data-caption", imageCaption);
      if (imageDisplayWidth === "small" || imageDisplayWidth === "medium" || imageDisplayWidth === "full") {
        element.setAttribute("data-display-width", imageDisplayWidth);
      }
    }
  }

  if (tagName === "ol" && listStart) {
    const parsedStart = Number(listStart);
    if (Number.isInteger(parsedStart) && parsedStart > 1) element.setAttribute("start", String(parsedStart));
  }

  if (style) {
    const inlineStyle = filterStyleProperties(style, INLINE_TEXT_STYLES);
    const blockStyle = filterStyleProperties(style, BLOCK_STYLES);

    if (genericBlockHasBlockChildren) {
      if (inlineStyle) wrapTextNodesWithStyle(element, inlineStyle);
      if (blockStyle) propagateBlockStyle(element, blockStyle);
    } else if (STYLE_WRAPPED_INLINE_ELEMENTS.has(tagName)) {
      if (inlineStyle) wrapChildrenWithStyle(element, inlineStyle);
      if (blockStyle) element.setAttribute("style", blockStyle);
    } else if (BLOCK_STYLE_ELEMENTS.has(tagName)) {
      if (blockStyle) element.setAttribute("style", blockStyle);
      if (inlineStyle) wrapChildrenWithStyle(element, inlineStyle);
    } else if (TEXT_CONTAINER_STYLE_ELEMENTS.has(tagName)) {
      if (inlineStyle) wrapTextNodesWithStyle(element, inlineStyle);
      if (blockStyle) propagateBlockStyle(element, blockStyle);
    } else {
      element.setAttribute("style", style);
    }
  }

  const semanticTags = semanticTagsFromStyle(rawStyle, tagName);
  if (SEMANTIC_STYLE_INLINE_ELEMENTS.has(tagName)) {
    wrapChildrenWithTags(element, semanticTags);
  } else if (BLOCK_STYLE_ELEMENTS.has(tagName) || TEXT_CONTAINER_STYLE_ELEMENTS.has(tagName)) {
    wrapTextNodesWithTags(element, semanticTags);
  }

  if (tagName === "sup" && noteType === "footnote-ref" && noteId) {
    element.setAttribute("data-type", "footnote-ref");
    element.setAttribute("data-note-id", noteId);
    if (noteKind === "endnote") element.setAttribute("data-note-kind", noteKind);
    if (noteText) element.setAttribute("data-note-text", noteText);
  }

  const ownSemanticTag = semanticTagForElement(tagName);
  if (ownSemanticTag && suppressedTags.has(ownSemanticTag)) {
    replaceElementTag(element, "span", suppressedTags);
    return;
  }

  if (tagName === "h5" || tagName === "h6") {
    replaceElementTag(element, "h4", suppressedTags);
    return;
  }

  if (tagName === "pre") {
    replaceElementTag(element, "p", suppressedTags);
    return;
  }

  if (GENERIC_BLOCK_ELEMENTS.has(tagName) && !genericBlockHasBlockChildren && !semanticContainerType) {
    replaceElementTag(element, "p", suppressedTags);
  }
}

function sanitizeNode(node: Node) {
  if (node.nodeType === Node.ELEMENT_NODE) {
    sanitizeElement(node as Element);
    return;
  }
  if (node.nodeType !== Node.TEXT_NODE) node.parentNode?.removeChild(node);
}

export function sanitizeEditorHtml(value: string) {
  if (!value) return "";
  const template = document.createElement("template");
  template.innerHTML = value;
  Array.from(template.content.childNodes).forEach(sanitizeNode);
  return template.innerHTML.replaceAll("<br>", "<br />");
}

export function sanitizeInlineOnlyEditorHtml(value: unknown, fallback = "") {
  if (typeof value !== "string" || !value) return fallback;
  const template = document.createElement("template");
  template.innerHTML = sanitizeEditorHtml(`<p>${value}</p>`);
  const wrapper = template.content.children.length === 1 ? template.content.firstElementChild : null;
  if (wrapper?.tagName !== "P") return fallback;
  if (Array.from(wrapper.querySelectorAll("*")).some((element) => !INLINE_ONLY_ELEMENTS.has(element.tagName.toLowerCase()))) {
    return fallback;
  }
  return wrapper.innerHTML || fallback;
}

export function sanitizePastedEditorHtml(value: string) {
  const sanitized = sanitizeEditorHtml(value);
  if (!sanitized) return "";

  const template = document.createElement("template");
  template.innerHTML = sanitized;
  template.content.querySelectorAll('sup[data-type="footnote-ref"][data-note-id]').forEach((reference) => {
    reference.setAttribute("data-note-id", `note-${crypto.randomUUID()}`);
  });
  return template.innerHTML.replaceAll("<br>", "<br />");
}
