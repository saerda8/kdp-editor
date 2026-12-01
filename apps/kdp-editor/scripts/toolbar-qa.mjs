import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const url = process.env.KDP_EDITOR_URL ?? "http://127.0.0.1:5173/";
const stepFilter = process.env.KDP_TOOLBAR_QA_FILTER?.trim().toLowerCase() ?? "";
const modKey = process.platform === "darwin" ? "Meta" : "Control";
const redoKey = process.platform === "darwin" ? `${modKey}+Shift+Z` : `${modKey}+Y`;
const outputDir = path.resolve("artifacts");

const browserCandidates = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
];

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function launchBrowser() {
  for (const executablePath of browserCandidates) {
    if (await fileExists(executablePath)) {
      return chromium.launch({ executablePath, headless: true });
    }
  }
  return chromium.launch({ headless: true });
}

async function clickButton(page, name) {
  const button = page.getByRole("button", { name, exact: true });
  await button.waitFor({ state: "visible", timeout: 5000 });
  await button.click();
}

async function clickToolbarButton(page, name) {
  const button = page.getByRole("button", { name, exact: true });
  await button.waitFor({ state: "visible", timeout: 5000 });
  await button.evaluate((element) => element.click());
}

async function openWritingWorkspace(page) {
  const writing = page.getByRole("button", { name: "Writing", exact: true });
  if (await writing.isVisible({ timeout: 5000 }).catch(() => false)) {
    await writing.click();
  }
  await page.getByLabel("Document toolbar").waitFor({ state: "visible", timeout: 10000 });
  await page.getByLabel("Chapter editor").waitFor({ state: "visible", timeout: 10000 });
}

async function html(page) {
  return page.getByLabel("Chapter editor").evaluate((node) => node.innerHTML);
}

async function focusChapterEditor(page) {
  await page.getByLabel("Chapter editor").evaluate((editor) => {
    editor.focus();
    document.dispatchEvent(new Event("selectionchange"));
  });
  await page.waitForTimeout(50);
}

async function editorHtml(page, editorLabel = "Chapter editor") {
  return page.getByLabel(editorLabel).evaluate((node) => node.innerHTML);
}

async function resetEditor(page, text = "Alpha beta gamma") {
  await resetLabeledEditor(page, "Chapter editor", text);
}

async function resetLabeledEditor(page, editorLabel, text = "Alpha beta gamma") {
  const editor = page.getByLabel(editorLabel);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await editor.click();
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.press("Backspace");
    const cleared = await editor
      .evaluate((node) => (node.textContent ?? "").trim().length === 0)
      .catch(() => false);
    if (cleared) break;
    await page.waitForTimeout(75);
  }
  await page.keyboard.insertText(text);
  await page.waitForFunction(
    ({ label, expected }) => (document.querySelector(`[aria-label="${label}"]`)?.textContent ?? "").trim() === expected,
    { label: editorLabel, expected: text },
    { timeout: 3000 }
  );
  await page.keyboard.press(`${modKey}+A`);
  await page.keyboard.press(`${modKey}+A`);
  await page.keyboard.press(`${modKey}+A`);
}

async function selectEditorTextIn(page, editorLabel, text) {
  await page.getByLabel(editorLabel).evaluate((editor, selectedText) => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const content = node.textContent ?? "";
      const start = content.indexOf(selectedText);
      if (start >= 0) {
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + selectedText.length);
        const selection = window.getSelection();
        editor.focus();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
        return;
      }
      node = walker.nextNode();
    }
    throw new Error(`Text not found in editor: ${selectedText}`);
  }, text);
}

async function selectEditorText(page, text) {
  await selectEditorTextIn(page, "Chapter editor", text);
}

async function selectEditorTextRange(page, startText, endText) {
  await page.getByLabel("Chapter editor").evaluate(
    (editor, options) => {
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      let startNode = null;
      let startOffset = -1;
      let endNode = null;
      let endOffset = -1;

      while (node) {
        const content = node.textContent ?? "";
        if (!startNode) {
          const index = content.indexOf(options.startText);
          if (index >= 0) {
            startNode = node;
            startOffset = index;
          }
        }
        const endIndex = content.indexOf(options.endText);
        if (endIndex >= 0) {
          endNode = node;
          endOffset = endIndex + options.endText.length;
        }
        node = walker.nextNode();
      }

      if (!startNode || !endNode || startOffset < 0 || endOffset < 0) {
        throw new Error(`Text range not found: ${options.startText} -> ${options.endText}`);
      }

      const range = document.createRange();
      range.setStart(startNode, startOffset);
      range.setEnd(endNode, endOffset);
      const selection = window.getSelection();
      editor.focus();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    },
    { startText, endText }
  );
}

async function selectEditorTextRangeBackward(page, startText, endText) {
  await page.getByLabel("Chapter editor").evaluate(
    (editor, options) => {
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      let startNode = null;
      let startOffset = -1;
      let endNode = null;
      let endOffset = -1;

      while (node) {
        const content = node.textContent ?? "";
        if (!startNode) {
          const index = content.indexOf(options.startText);
          if (index >= 0) {
            startNode = node;
            startOffset = index;
          }
        }
        const endIndex = content.indexOf(options.endText);
        if (endIndex >= 0) {
          endNode = node;
          endOffset = endIndex + options.endText.length;
        }
        node = walker.nextNode();
      }

      if (!startNode || !endNode || startOffset < 0 || endOffset < 0) {
        throw new Error(`Text range not found: ${options.startText} -> ${options.endText}`);
      }

      const selection = window.getSelection();
      editor.focus();
      selection?.removeAllRanges();
      selection?.setBaseAndExtent(endNode, endOffset, startNode, startOffset);
      document.dispatchEvent(new Event("selectionchange"));
    },
    { startText, endText }
  );
}

async function placeCursorAfterEditorText(page, text) {
  await page.getByLabel("Chapter editor").evaluate((editor, selectedText) => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const content = node.textContent ?? "";
      const start = content.indexOf(selectedText);
      if (start >= 0) {
        const range = document.createRange();
        range.setStart(node, start + selectedText.length);
        range.collapse(true);
        const selection = window.getSelection();
        editor.focus();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
        return;
      }
      node = walker.nextNode();
    }
    throw new Error(`Text not found in editor: ${selectedText}`);
  }, text);
  await page.waitForTimeout(50);
}

async function placeCursorBeforeEditorText(page, text) {
  await page.getByLabel("Chapter editor").evaluate((editor, selectedText) => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const content = node.textContent ?? "";
      const start = content.indexOf(selectedText);
      if (start >= 0) {
        const range = document.createRange();
        range.setStart(node, start);
        range.collapse(true);
        const selection = window.getSelection();
        editor.focus();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
        return;
      }
      node = walker.nextNode();
    }
    throw new Error(`Text not found in editor: ${selectedText}`);
  }, text);
  await page.waitForTimeout(50);
}

async function placeCursorInFirstEditorLink(page) {
  await page.getByLabel("Chapter editor").evaluate((editor) => {
    const link = editor.querySelector("a");
    const walker = document.createTreeWalker(link ?? editor, NodeFilter.SHOW_TEXT);
    const textNode = walker.nextNode();
    if (!link || !textNode) throw new Error("No editor link found");
    const range = document.createRange();
    range.setStart(textNode, Math.min(2, textNode.textContent?.length ?? 0));
    range.collapse(true);
    const selection = window.getSelection();
    editor.focus();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

async function clickEditorText(page, text) {
  await page.getByLabel("Chapter editor").getByText(text, { exact: true }).click();
  await page.waitForTimeout(50);
}

async function clickFirstEditorImage(page) {
  const image = page.getByLabel("Chapter editor").locator("img").first();
  await image.waitFor({ state: "visible", timeout: 5000 });
  await image.click();
}

async function placeCursorAtEditorEnd(page) {
  await page.getByLabel("Chapter editor").evaluate((editor) => {
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    editor.focus();
    document.dispatchEvent(new Event("selectionchange"));
  });
  await page.waitForTimeout(50);
}

async function waitForSelectedImageNode(page, label) {
  const selectedImage = page.getByLabel("Chapter editor").locator("img.ProseMirror-selectednode, .ProseMirror-selectednode img").first();
  await selectedImage.waitFor({ state: "visible", timeout: 5000 }).catch(async () => {
    throw new Error(`${label} did not select the image object. DOM: ${await html(page)}`);
  });
}

async function waitForSelectedText(page, expected, label) {
  await page
    .waitForFunction((text) => String(window.getSelection()?.toString() ?? "") === text, expected, { timeout: 5000 })
    .catch(async () => {
      const selectedText = await page.evaluate(() => String(window.getSelection()?.toString() ?? ""));
      throw new Error(`${label} did not select expected text. Selection: ${selectedText}; DOM: ${await html(page)}`);
    });
}

async function waitForSelectedTextOccurrence(page, expectedText, occurrenceIndex, label) {
  await page
    .waitForFunction(
      ({ text, index }) => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || selection.toString() !== text) return false;
        const range = selection.getRangeAt(0);
        const editor = document.querySelector('[aria-label="Chapter editor"]');
        if (!editor || !editor.contains(range.startContainer)) return false;
        const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        let currentIndex = 0;
        while (node) {
          const value = node.textContent ?? "";
          let offset = value.indexOf(text);
          while (offset >= 0) {
            if (node === range.startContainer && offset === range.startOffset) {
              return currentIndex === index;
            }
            currentIndex += 1;
            offset = value.indexOf(text, offset + text.length);
          }
          node = walker.nextNode();
        }
        return false;
      },
      { text: expectedText, index: occurrenceIndex },
      { timeout: 5000 }
    )
    .catch(async () => {
      const selectedText = await page.evaluate(() => String(window.getSelection()?.toString() ?? ""));
      throw new Error(`${label} did not select ${expectedText} occurrence ${occurrenceIndex}. Selection: ${selectedText}; DOM: ${await html(page)}`);
    });
}

async function selectEditorNode(page, selector) {
  await page.getByLabel("Chapter editor").evaluate((editor, targetSelector) => {
    const target = editor.querySelector(targetSelector);
    if (!target) throw new Error(`Editor node not found: ${targetSelector}`);
    const range = document.createRange();
    range.selectNode(target);
    const selection = window.getSelection();
    editor.focus();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  }, selector);
}

async function uploadQaImage(page, name = "qa-image.png") {
  const chooserPromise = page.waitForEvent("filechooser");
  await clickButton(page, "Insert image");
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name,
    mimeType: "image/png",
    buffer: Buffer.from("qa-image")
  });
  await waitForEditorHtml(page, /data-asset-id="asset-/, true, "Image asset id");
  await page.getByRole("status").filter({ hasText: "Image inserted." }).waitFor({ state: "visible", timeout: 5000 });
}

async function chooseQaImageAfter(page, action, name = "qa-image.png") {
  const chooserPromise = page.waitForEvent("filechooser");
  await clickButton(page, "Insert image");
  const chooser = await chooserPromise;
  await action();
  await chooser.setFiles({
    name,
    mimeType: "image/png",
    buffer: Buffer.from("qa-image")
  });
}

async function applyToolbarLink(page, href) {
  await clickButton(page, "Insert link");
  const input = page.getByLabel("Link URL");
  await input.waitFor({ state: "visible", timeout: 5000 });
  await input.fill(href);
  await clickButton(page, "Apply link");
}

async function pasteHtmlIntoEditor(page, htmlContent) {
  await page.getByLabel("Chapter editor").evaluate((editor, pastedHtml) => {
    const text = pastedHtml.replace(/<[^>]*>/g, "");
    const event = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: new DataTransfer()
    });
    event.clipboardData?.setData("text/html", pastedHtml);
    event.clipboardData?.setData("text/plain", text);
    editor.dispatchEvent(event);
  }, htmlContent);
}

async function pastePlainTextIntoEditor(page, plainText) {
  await page.getByLabel("Chapter editor").evaluate((editor, pastedText) => {
    const event = new ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: new DataTransfer()
    });
    event.clipboardData?.setData("text/plain", pastedText);
    editor.dispatchEvent(event);
  }, plainText);
}

async function ensureFindReplaceOpen(page) {
  const popover = page.locator(".find-replace-popover.visible");
  if ((await popover.count()) === 0) {
    await clickButton(page, "Find and replace");
  }
  await page.getByLabel("Find text").waitFor({ state: "visible", timeout: 5000 });
  await page.getByLabel("Find text").fill("");
  await page.getByLabel("Replace text").fill("");
  await waitForToolbarInputValue(page, "Find text", "", "Find query reset");
  await waitForToolbarInputValue(page, "Replace text", "", "Replace query reset");
}

function assertIncludes(source, pattern, label) {
  const ok = pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern);
  if (!ok) throw new Error(`${label} did not change editor DOM as expected. DOM: ${source}`);
}

function assertSelectionReplacedByBlock(source, pattern, label) {
  assertIncludes(source, pattern, label);
  if (source.includes("beta")) {
    throw new Error(`${label} left selected text in place. DOM: ${source}`);
  }
}

async function assertBlockInsertReplacesSelectionWithUndoRedo(page, options) {
  await resetEditor(page, "Alpha beta gamma");
  await selectEditorText(page, "beta");
  await options.insert();
  assertSelectionReplacedByBlock(await html(page), options.pattern, `${options.label} selected text replacement`);

  await clickButton(page, "Undo");
  const afterUndo = await html(page);
  assertIncludes(afterUndo, "Alpha beta gamma", `${options.label} replacement undo restored selected text`);
  if (options.pattern.test(afterUndo)) {
    throw new Error(`${options.label} replacement undo left inserted block. DOM: ${afterUndo}`);
  }

  await clickButton(page, "Redo");
  assertSelectionReplacedByBlock(await html(page), options.pattern, `${options.label} replacement redo restored inserted block`);
}

async function assertFootnotePreservesSelection(page, undo, redo, label) {
  await resetEditor(page, "Alpha beta gamma");
  await selectEditorText(page, "beta");
  await clickButton(page, "Insert footnote");
  let current = await html(page);
  assertIncludes(current, /beta[\s\S]*footnote-reference-node[\s\S]*gamma/, `${label} inserted after selected text`);

  await undo();
  current = await html(page);
  assertIncludes(current, "Alpha beta gamma", `${label} undo preserved manuscript text`);
  if (/footnote-reference-node/.test(current)) throw new Error(`${label} undo left the footnote marker. DOM: ${current}`);

  await redo();
  current = await html(page);
  assertIncludes(current, /beta[\s\S]*footnote-reference-node[\s\S]*gamma/, `${label} redo restored marker after selected text`);
}

async function assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, options) {
  await resetEditor(page, "Alpha beta gamma");
  await selectEditorText(page, "beta");
  await options.insert();
  assertSelectionReplacedByBlock(await html(page), options.pattern, `${options.label} keyboard replacement`);

  await page.keyboard.press("Control+Z");
  const afterUndo = await html(page);
  assertIncludes(afterUndo, "Alpha beta gamma", `${options.label} keyboard undo restored selected text`);
  if (options.pattern.test(afterUndo)) {
    throw new Error(`${options.label} keyboard undo left inserted block. DOM: ${afterUndo}`);
  }

  await page.keyboard.press("Control+Y");
  assertSelectionReplacedByBlock(await html(page), options.pattern, `${options.label} keyboard redo restored inserted block`);
}

async function assertSelectedObjectDeleteWithKeyboardUndoRedo(page, options) {
  await resetEditor(page);
  if (options.insert) {
    await options.insert();
  } else {
    await clickButton(page, options.button);
  }
  const node = page.locator(options.selector);
  await node.waitFor({ state: "visible", timeout: 5000 });
  await waitForStoredProjectToInclude(page, [options.storedType], `${options.label} keyboard delete setup`);

  if (options.select) {
    await options.select(node);
  } else {
    await node.click();
  }
  await page.keyboard.press("Delete");
  await waitForEditorHtml(page, options.pattern, false, `${options.label} keyboard Delete removed object`);
  await waitForStoredProjectToExclude(page, [options.storedType], `${options.label} keyboard Delete storage removed object`);

  await page.keyboard.press("Control+Z");
  await waitForEditorHtml(page, options.pattern, true, `${options.label} keyboard undo restored object`);
  await waitForStoredProjectToInclude(page, [options.storedType], `${options.label} keyboard undo storage restored object`);

  await page.keyboard.press("Control+Y");
  await waitForEditorHtml(page, options.pattern, false, `${options.label} keyboard redo removed object again`);
  await waitForStoredProjectToExclude(page, [options.storedType], `${options.label} keyboard redo storage removed object again`);
}

async function waitForEditorHtml(page, pattern, expected, label) {
  const deadline = Date.now() + 1500;
  let current = await html(page);
  while (Date.now() < deadline) {
    const found = pattern instanceof RegExp ? pattern.test(current) : current.includes(pattern);
    if (found === expected) return current;
    await page.waitForTimeout(50);
    current = await html(page);
  }
  if (expected) {
    throw new Error(`${label} did not change editor DOM as expected. DOM: ${current}`);
  }
  throw new Error(`${label} left editor DOM in the old state. DOM: ${current}`);
}

async function waitForEditorText(page, pattern, expected, label) {
  const deadline = Date.now() + 1500;
  let current = await page.getByLabel("Chapter editor").evaluate((node) => node.textContent ?? "");
  while (Date.now() < deadline) {
    const found = pattern instanceof RegExp ? pattern.test(current) : current.includes(pattern);
    if (found === expected) return current;
    await page.waitForTimeout(50);
    current = await page.getByLabel("Chapter editor").evaluate((node) => node.textContent ?? "");
  }
  if (expected) {
    throw new Error(`${label} did not change editor text as expected. Text: ${current}`);
  }
  throw new Error(`${label} left editor text in the old state. Text: ${current}`);
}

async function toolbarButtonState(page, name) {
  return page.getByRole("button", { name, exact: true }).evaluate((button) => ({
    className: button.className,
    disabled: button.hasAttribute("disabled")
  }));
}

async function waitForToolbarButtonActive(page, name, expected, label) {
  const deadline = Date.now() + 1500;
  let state = await toolbarButtonState(page, name);
  while (Date.now() < deadline) {
    const active = String(state.className).split(/\s+/).includes("active");
    if (active === expected) return state;
    await page.waitForTimeout(50);
    state = await toolbarButtonState(page, name);
  }
  throw new Error(`${label} active state was ${state.className}, expected active=${expected}`);
}

async function waitForToolbarButtonDisabled(page, name, expected, label) {
  const deadline = Date.now() + 3000;
  let state = await toolbarButtonState(page, name);
  while (Date.now() < deadline) {
    if (Boolean(state.disabled) === expected) return state;
    await page.waitForTimeout(50);
    state = await toolbarButtonState(page, name);
  }
  throw new Error(`${label} disabled state was ${state.disabled}, expected disabled=${expected}`);
}

async function waitForToolbarSelectValue(page, name, expected, label) {
  const select = page.getByLabel(name);
  const deadline = Date.now() + 1500;
  let value = await select.inputValue();
  while (Date.now() < deadline) {
    if (value === expected) return value;
    await page.waitForTimeout(50);
    value = await select.inputValue();
  }
  throw new Error(`${label} select value was ${value}, expected ${expected}`);
}

async function waitForToolbarInputValue(page, name, expected, label) {
  const input = page.getByLabel(name);
  const deadline = Date.now() + 1500;
  let value = await input.inputValue();
  while (Date.now() < deadline) {
    if (value.toLowerCase() === expected.toLowerCase()) return value;
    await page.waitForTimeout(50);
    value = await input.inputValue();
  }
  throw new Error(`${label} input value was ${value}, expected ${expected}`);
}

async function waitForToolbarControlDisabled(page, name, expected, label) {
  const control = page.getByLabel(name);
  const deadline = Date.now() + 1500;
  let disabled = await control.evaluate((element) => Boolean(element.disabled));
  while (Date.now() < deadline) {
    if (disabled === expected) return disabled;
    await page.waitForTimeout(50);
    disabled = await control.evaluate((element) => Boolean(element.disabled));
  }
  throw new Error(`${label} disabled state was ${disabled}, expected disabled=${expected}`);
}

async function waitForTextToolbarDisabled(page, expected, label) {
  for (const name of ["Bold", "Italic", "Underline", "Format painter", "Align left", "Ordered list", "Insert footnote", "Insert link"]) {
    await waitForToolbarButtonDisabled(page, name, expected, `${label} ${name}`);
  }
  if (expected) {
    await waitForToolbarButtonDisabled(page, "Clear formatting", true, `${label} Clear formatting`);
  }
  for (const name of ["Paragraph style", "Font family", "Font size", "Text color", "Highlight color", "Line spacing"]) {
    await waitForToolbarControlDisabled(page, name, expected, `${label} ${name}`);
  }
}

const blockInsertButtonNames = [
  "Insert image",
  "Insert table",
  "Page break",
  "Insert scene break",
  "Insert ornamental break",
  "Insert poem block",
  "Insert written note",
  "Insert text message block",
  "Divider"
];

async function waitForBlockInsertButtonsDisabled(page, expected, label) {
  for (const name of blockInsertButtonNames) {
    await waitForToolbarButtonDisabled(page, name, expected, `${label} ${name}`);
  }
}

async function waitForEditorToolbarUnavailable(page, expected, label) {
  await waitForToolbarButtonDisabled(page, "Find and replace", expected, `${label} Find and replace`);
  await waitForTextToolbarDisabled(page, expected, label);
  await waitForBlockInsertButtonsDisabled(page, expected, label);
}

const tableToolButtonNames = [
  "Add row before",
  "Add row after",
  "Delete row",
  "Add column before",
  "Add column after",
  "Delete column",
  "Toggle header row",
  "Delete table"
];

async function waitForTableToolsVisible(page, expected, label) {
  const group = page.getByRole("group", { name: "Table tools", exact: true });
  const deadline = Date.now() + 1500;
  let count = await group.count();
  while (Date.now() < deadline) {
    if ((count > 0) === expected) return count;
    await page.waitForTimeout(50);
    count = await group.count();
  }
  throw new Error(`${label} visibility count was ${count}, expected visible=${expected}`);
}

async function waitForImagePropertiesVisible(page, expected, label) {
  const dialog = page.getByRole("dialog", { name: "Image properties", exact: true });
  const deadline = Date.now() + 1500;
  let count = await dialog.count();
  while (Date.now() < deadline) {
    if ((count > 0) === expected) return count;
    await page.waitForTimeout(50);
    count = await dialog.count();
  }
  throw new Error(`${label} visibility count was ${count}, expected visible=${expected}`);
}

async function assertLocatorWithinViewport(page, locator, label) {
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error(`${label} did not have a measurable box`);
  const tolerance = 1;
  if (box.x < -tolerance || box.y < -tolerance || box.x + box.width > viewport.width + tolerance || box.y + box.height > viewport.height + tolerance) {
    throw new Error(`${label} overflowed viewport. Box: ${JSON.stringify(box)}, viewport: ${JSON.stringify(viewport)}`);
  }
}

async function assertToolbarDoesNotCoverOutline(page, label) {
  const toolbarBox = await page.locator(".top-toolbar").boundingBox();
  const outlineBox = await page.locator(".outline-panel").boundingBox();
  if (!toolbarBox || !outlineBox) throw new Error(`${label} did not have measurable toolbar/outline boxes`);
  if (toolbarBox.y + toolbarBox.height > outlineBox.y + 1) {
    throw new Error(`${label} toolbar overlapped outline. Toolbar: ${JSON.stringify(toolbarBox)}, outline: ${JSON.stringify(outlineBox)}`);
  }
}

async function waitForStoredProjectToInclude(page, snippets, label) {
  await page.waitForFunction(
    (expectedSnippets) => {
      const projects = localStorage.getItem("kdp-editor.projects") ?? "";
      return expectedSnippets.every((snippet) => projects.includes(snippet));
    },
    snippets,
    { timeout: 5000 }
  ).catch(async () => {
    const stored = await page.evaluate(() => localStorage.getItem("kdp-editor.projects") ?? "");
    throw new Error(`${label} was not saved before reload. Stored projects: ${stored.slice(0, 500)}`);
  });
}

async function waitForStoredProjectToExclude(page, snippets, label) {
  await page.waitForFunction(
    (excludedSnippets) => {
      const projects = localStorage.getItem("kdp-editor.projects") ?? "";
      return excludedSnippets.every((snippet) => !projects.includes(snippet));
    },
    snippets,
    { timeout: 5000 }
  ).catch(async () => {
    const stored = await page.evaluate(() => localStorage.getItem("kdp-editor.projects") ?? "");
    throw new Error(`${label} was still saved before reload. Stored projects: ${stored.slice(0, 500)}`);
  });
}

async function reloadAfterSetup(page, snippets, label) {
  await waitForStoredProjectToInclude(page, snippets, label);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
  await openWritingWorkspace(page);
}

async function editorListState(page, itemText, listTag) {
  return page.getByLabel("Chapter editor").evaluate(
    (editor, options) => {
      const html = editor.innerHTML;
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      let listItem = null;
      while (node) {
        if ((node.textContent ?? "").includes(options.itemText)) {
          listItem = node.parentElement?.closest("li") ?? null;
          break;
        }
        node = walker.nextNode();
      }

      const listTags = [];
      let parent = listItem?.parentElement ?? null;
      while (parent && parent !== editor) {
        if (parent.matches("ol, ul")) listTags.push(parent.tagName.toLowerCase());
        parent = parent.parentElement;
      }

      return {
        html,
        itemDepth: listTags.length,
        nestedListCount: editor.querySelectorAll("ol ol, ol ul, ul ol, ul ul").length,
        matchingNestedListCount: editor.querySelectorAll(`${options.listTag} ${options.listTag}`).length,
        hasTextIndent: /text-indent\s*:/i.test(html)
      };
    },
    { itemText, listTag }
  );
}

async function editorTextState(page, itemText) {
  return page.getByLabel("Chapter editor").evaluate((editor, selectedText) => {
    const html = editor.innerHTML;
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      if ((node.textContent ?? "").includes(selectedText)) {
        const element = node.parentElement;
        return {
          html,
          insideListItem: Boolean(element?.closest("li")),
          smartBlockType: element?.closest("[data-type]")?.getAttribute("data-type") ?? null
        };
      }
      node = walker.nextNode();
    }
    throw new Error(`Text not found in editor: ${selectedText}. DOM: ${html}`);
  }, itemText);
}

async function tableCellMatrix(page) {
  return page.getByLabel("Chapter editor").evaluate((editor) =>
    [...editor.querySelectorAll("table tr")].map((row) => [...row.children].map((cell) => (cell.textContent ?? "").trim()))
  );
}

async function waitForTableMatrix(page, expectedRows, label) {
  await page.waitForFunction(
    (expected) => {
      const matrix = [...document.querySelectorAll('[aria-label="Chapter editor"] table tr')].map((row) =>
        [...row.children].map((cell) => (cell.textContent ?? "").trim())
      );
      return JSON.stringify(matrix) === JSON.stringify(expected);
    },
    expectedRows,
    { timeout: 5000 }
  ).catch(async () => {
    const matrix = await tableCellMatrix(page);
    throw new Error(`${label} matrix was ${JSON.stringify(matrix)}, expected ${JSON.stringify(expectedRows)}`);
  });
}

async function waitForFirstTableRowTag(page, tagName, label) {
  await page.waitForFunction(
    (expectedTagName) => {
      const firstRow = document.querySelector('[aria-label="Chapter editor"] table tr');
      return Boolean(firstRow) && [...firstRow.children].every((cell) => cell.tagName.toLowerCase() === expectedTagName);
    },
    tagName,
    { timeout: 5000 }
  ).catch(async () => {
    const firstRowTags = await page
      .getByLabel("Chapter editor")
      .evaluate((editor) => [...(editor.querySelector("table tr")?.children ?? [])].map((cell) => cell.tagName.toLowerCase()));
    throw new Error(`${label} first row tags were ${JSON.stringify(firstRowTags)}, expected all ${tagName}`);
  });
}

async function firstTableHtml(page) {
  return page.getByLabel("Chapter editor").evaluate((editor) => editor.querySelector("table")?.outerHTML ?? "");
}

async function storedTextMessageEntries(page) {
  return page.evaluate(() => {
    const projects = JSON.parse(localStorage.getItem("kdp-editor.projects") ?? "[]");
    const activeProjectId = localStorage.getItem("kdp-editor.activeProjectId");
    const project = projects.find((item) => item.id === activeProjectId) ?? projects[0];
    const chapters = project?.book?.chapters ?? [];
    for (const chapter of chapters) {
      const block = (chapter.content ?? []).find((item) => item.type === "text-message");
      if (block) return block.entries ?? [];
    }
    return [];
  });
}

async function expectStoredTextMessageEntries(page, expectedEntries, label) {
  await page
    .waitForFunction(
      (expected) => {
        const projects = JSON.parse(localStorage.getItem("kdp-editor.projects") ?? "[]");
        const activeProjectId = localStorage.getItem("kdp-editor.activeProjectId");
        const project = projects.find((item) => item.id === activeProjectId) ?? projects[0];
        const chapters = project?.book?.chapters ?? [];
        const block = chapters.flatMap((chapter) => chapter.content ?? []).find((item) => item.type === "text-message");
        const entries = (block?.entries ?? []).map(({ sender, text, direction }) => ({ sender, text, direction }));
        return JSON.stringify(entries) === JSON.stringify(expected);
      },
      expectedEntries,
      { timeout: 5000 }
    )
    .catch(async () => {
      const actual = await storedTextMessageEntries(page);
      throw new Error(`${label} entries were ${JSON.stringify(actual)}, expected ${JSON.stringify(expectedEntries)}`);
    });
}

function assertListNesting(state, expectedDepth, label) {
  if (state.itemDepth !== expectedDepth) {
    throw new Error(`${label} list item depth was ${state.itemDepth}, expected ${expectedDepth}. DOM: ${state.html}`);
  }
  if (expectedDepth > 1 && state.matchingNestedListCount < 1) {
    throw new Error(`${label} did not create a nested list. DOM: ${state.html}`);
  }
  if (expectedDepth === 1 && state.nestedListCount > 0) {
    throw new Error(`${label} left nested list markup after outdent. DOM: ${state.html}`);
  }
  if (state.hasTextIndent) {
    throw new Error(`${label} changed list indentation with text-indent instead of list nesting. DOM: ${state.html}`);
  }
}

async function assertTypedListButtonFlow(page, options) {
  await resetEditor(page, "");
  await clickButton(page, options.buttonName);
  await page.keyboard.insertText(options.firstItem);
  assertListNesting(await editorListState(page, options.firstItem, options.listTag), 1, `${options.label} first item`);

  await page.keyboard.press("Enter");
  await page.keyboard.insertText(options.secondItem);
  assertListNesting(await editorListState(page, options.secondItem, options.listTag), 1, `${options.label} second item`);

  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText(options.afterText);

  const afterExit = await editorTextState(page, options.afterText);
  if (afterExit.insideListItem) {
    throw new Error(`${options.label} did not exit the list after empty item Enter. DOM: ${afterExit.html}`);
  }
  assertIncludes(
    afterExit.html,
    new RegExp(`<${options.listTag}[\\s\\S]*${options.firstItem}[\\s\\S]*${options.secondItem}[\\s\\S]*<\\/${options.listTag}>[\\s\\S]*<p[^>]*>${options.afterText}<\\/p>`),
    `${options.label} typed list and exit`
  );

  await reloadAfterSetup(page, [options.firstItem, options.secondItem, options.afterText], `${options.label} reload setup`);
  assertListNesting(await editorListState(page, options.firstItem, options.listTag), 1, `${options.label} first item after reload`);
  assertListNesting(await editorListState(page, options.secondItem, options.listTag), 1, `${options.label} second item after reload`);
  const afterReloadExit = await editorTextState(page, options.afterText);
  if (afterReloadExit.insideListItem) {
    throw new Error(`${options.label} reload put after-list text back inside the list. DOM: ${afterReloadExit.html}`);
  }
  assertIncludes(
    afterReloadExit.html,
    new RegExp(`<${options.listTag}[\\s\\S]*${options.firstItem}[\\s\\S]*${options.secondItem}[\\s\\S]*<\\/${options.listTag}>[\\s\\S]*<p[^>]*>${options.afterText}<\\/p>`),
    `${options.label} reload`
  );
}

async function runStep(results, label, action, viewport = { width: 1440, height: 920 }) {
  if (stepFilter && !label.toLowerCase().includes(stepFilter)) return;
  let context;
  try {
    context = await browser.newContext({ viewport });
  } catch (error) {
    if (!(error instanceof Error) || !/browser has been closed|Target page, context or browser has been closed/i.test(error.message)) {
      throw error;
    }
    await browser.close().catch(() => {});
    browser = await launchBrowser();
    context = await browser.newContext({ viewport });
  }
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await action(page);
    results.push({ label, status: "pass" });
  } catch (error) {
    const screenshot = path.join(outputDir, `${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`);
    await page.screenshot({ path: screenshot, fullPage: false }).catch(() => {});
    results.push({ label, status: "fail", message: error instanceof Error ? error.message : String(error), screenshot });
  } finally {
    await context.close();
  }
}

async function verifyToolbarQaAppReady() {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    if (!response?.ok()) {
      throw new Error(`received HTTP ${response?.status() ?? "unknown"}`);
    }
    await openWritingWorkspace(page);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Toolbar QA requires a running KDP Editor at ${url}. Start the local app before running qa:toolbar. ${detail}`);
  } finally {
    await context.close();
  }
}

await fs.mkdir(outputDir, { recursive: true });

let browser = await launchBrowser();
const results = [];

try {
  await verifyToolbarQaAppReady();

  await runStep(results, "bold button", async (page) => {
    await resetEditor(page, "Bolded Plain");
    await selectEditorText(page, "Bolded");
    await clickButton(page, "Bold");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Bolded[\s\S]*<\/(strong|b)>/, true, "Bold");
    await placeCursorAfterEditorText(page, "Bolded");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold active on styled text");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Bolded[\s\S]*<\/(strong|b)>/, false, "Bold undo");
    await waitForToolbarButtonActive(page, "Bold", false, "Bold inactive after undo");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Bolded[\s\S]*<\/(strong|b)>/, true, "Bold redo");
    await placeCursorAfterEditorText(page, "Bolded");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold active after redo");

    await selectEditorText(page, "Bolded");
    await clickButton(page, "Bold");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Bolded[\s\S]*<\/(strong|b)>/, false, "Bold toggle off");
    await waitForToolbarButtonActive(page, "Bold", false, "Bold inactive after toggle off");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Bolded[\s\S]*<\/(strong|b)>/, true, "Bold undo after toggle off");
    await waitForStoredProjectToInclude(page, ["Bolded Plain"], "Bold reload setup");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Bolded[\s\S]*<\/(strong|b)>/, true, "Bold reload");
    await placeCursorAfterEditorText(page, "Bolded");
    await waitForToolbarButtonActive(page, "Bold", true, "Reloaded bold active state");
    await placeCursorAfterEditorText(page, "Plain");
    await waitForToolbarButtonActive(page, "Bold", false, "Reloaded bold inactive on plain text");
  });

  await runStep(results, "bold button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard bold plain");
    await selectEditorText(page, "Keyboard bold");
    await clickButton(page, "Bold");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Keyboard bold[\s\S]*<\/(strong|b)>/, true, "Bold button keyboard setup");

    const boldButton = page.getByRole("button", { name: "Bold", exact: true });
    await boldButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Keyboard bold[\s\S]*<\/(strong|b)>/, false, "Bold button keyboard undo removed bold");
    await waitForEditorHtml(page, "Keyboard bold plain", true, "Bold button keyboard undo preserved text");
    await placeCursorAfterEditorText(page, "Keyboard bold");
    await waitForToolbarButtonActive(page, "Bold", false, "Bold inactive after button keyboard undo");

    await boldButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Keyboard bold[\s\S]*<\/(strong|b)>/, true, "Bold button keyboard redo restored bold");
    await waitForEditorHtml(page, "plain", true, "Bold button keyboard redo preserved trailing text");
    await placeCursorAfterEditorText(page, "Keyboard bold");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold active after button keyboard redo");
  });

  await runStep(results, "italic button", async (page) => {
    await resetEditor(page, "Italicized Plain");
    await selectEditorText(page, "Italicized");
    await clickButton(page, "Italic");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Italicized[\s\S]*<\/(em|i)>/, true, "Italic");
    await placeCursorAfterEditorText(page, "Italicized");
    await waitForToolbarButtonActive(page, "Italic", true, "Italic active on styled text");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Italicized[\s\S]*<\/(em|i)>/, false, "Italic undo");
    await waitForToolbarButtonActive(page, "Italic", false, "Italic inactive after undo");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Italicized[\s\S]*<\/(em|i)>/, true, "Italic redo");
    await placeCursorAfterEditorText(page, "Italicized");
    await waitForToolbarButtonActive(page, "Italic", true, "Italic active after redo");

    await selectEditorText(page, "Italicized");
    await clickButton(page, "Italic");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Italicized[\s\S]*<\/(em|i)>/, false, "Italic toggle off");
    await waitForToolbarButtonActive(page, "Italic", false, "Italic inactive after toggle off");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Italicized[\s\S]*<\/(em|i)>/, true, "Italic undo after toggle off");
    await waitForStoredProjectToInclude(page, ["Italicized Plain"], "Italic reload setup");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Italicized[\s\S]*<\/(em|i)>/, true, "Italic reload");
    await placeCursorAfterEditorText(page, "Italicized");
    await waitForToolbarButtonActive(page, "Italic", true, "Reloaded italic active state");
    await placeCursorAfterEditorText(page, "Plain");
    await waitForToolbarButtonActive(page, "Italic", false, "Reloaded italic inactive on plain text");
  });

  await runStep(results, "italic button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard italic plain");
    await selectEditorText(page, "Keyboard italic");
    await clickButton(page, "Italic");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Keyboard italic[\s\S]*<\/(em|i)>/, true, "Italic button keyboard setup");

    const italicButton = page.getByRole("button", { name: "Italic", exact: true });
    await italicButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Keyboard italic[\s\S]*<\/(em|i)>/, false, "Italic button keyboard undo removed italic");
    await waitForEditorHtml(page, "Keyboard italic plain", true, "Italic button keyboard undo preserved text");
    await placeCursorAfterEditorText(page, "Keyboard italic");
    await waitForToolbarButtonActive(page, "Italic", false, "Italic inactive after button keyboard undo");

    await italicButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Keyboard italic[\s\S]*<\/(em|i)>/, true, "Italic button keyboard redo restored italic");
    await waitForEditorHtml(page, "plain", true, "Italic button keyboard redo preserved trailing text");
    await placeCursorAfterEditorText(page, "Keyboard italic");
    await waitForToolbarButtonActive(page, "Italic", true, "Italic active after button keyboard redo");
  });

  await runStep(results, "italic empty cursor state controls follow-up typing", async (page) => {
    await resetEditor(page, "");
    await clickButton(page, "Italic");
    await waitForToolbarButtonActive(page, "Italic", true, "Italic active at empty cursor before typing");
    await page.keyboard.insertText("Typed italic");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*Typed italic[\s\S]*<\/(em|i)>/, true, "Italic empty cursor typed text");
    await waitForToolbarButtonActive(page, "Italic", true, "Italic active after typed italic text");

    await clickButton(page, "Italic");
    await waitForToolbarButtonActive(page, "Italic", false, "Italic inactive after cursor toggle off");
    await page.keyboard.insertText(" plain");
    const afterPlain = await html(page);
    assertIncludes(afterPlain, /<(em|i)[\s\S]*Typed italic[\s\S]*<\/(em|i)>/, "Italic typed text stayed italic");
    if (/<(em|i)[\s\S]*plain[\s\S]*<\/(em|i)>/.test(afterPlain)) {
      throw new Error(`Italic cursor toggle off left plain text italic. DOM: ${afterPlain}`);
    }
  });

  await runStep(results, "cursor inline format keeps typing history separate", async (page) => {
    await resetEditor(page, "");
    await page.keyboard.insertText("plain");
    await clickButton(page, "Bold");
    await page.keyboard.insertText("styled");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*styled[\s\S]*<\/(strong|b)>/, true, "Cursor Bold follow-up typing");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, "plain", true, "Cursor Bold Undo preserved earlier typing");
    await waitForEditorHtml(page, "styled", false, "Cursor Bold Undo removed later typing");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, "plain", true, "Cursor Bold Redo preserved earlier typing");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*styled[\s\S]*<\/(strong|b)>/, true, "Cursor Bold Redo restored later typing");

    await resetEditor(page, "");
    await page.keyboard.insertText("plain");
    await page.getByLabel("Font size").selectOption("12pt");
    await page.keyboard.insertText("styled");
    await waitForEditorHtml(page, /font-size:\s*12pt[\s\S]*styled/, true, "Cursor font size follow-up typing");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, "plain", true, "Cursor font size Undo preserved earlier typing");
    await waitForEditorHtml(page, "styled", false, "Cursor font size Undo removed later typing");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, "plain", true, "Cursor font size Redo preserved earlier typing");
    await waitForEditorHtml(page, /font-size:\s*12pt[\s\S]*styled/, true, "Cursor font size Redo restored later typing");
  });

  await runStep(results, "underline button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Underline");
    assertIncludes(await html(page), /<(u)[\s>]/, "Underline");
  });

  await runStep(results, "underline undo redo and reload", async (page) => {
    await resetEditor(page, "Underlined Plain");
    await selectEditorText(page, "Underlined");
    await clickButton(page, "Underline");
    await waitForEditorHtml(page, /<u[\s\S]*Underlined[\s\S]*<\/u>/, true, "Underline before undo");
    await placeCursorAfterEditorText(page, "Underlined");
    await waitForToolbarButtonActive(page, "Underline", true, "Underline active on styled text");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<u[\s\S]*Underlined[\s\S]*<\/u>/, false, "Underline undo");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<u[\s\S]*Underlined[\s\S]*<\/u>/, true, "Underline redo");

    await reloadAfterSetup(page, ["Underlined"], "Underline reload setup");
    await waitForEditorHtml(page, /<u[\s\S]*Underlined[\s\S]*<\/u>/, true, "Reloaded underline");
    await placeCursorAfterEditorText(page, "Underlined");
    await waitForToolbarButtonActive(page, "Underline", true, "Reloaded underline active state");
    await placeCursorAfterEditorText(page, "Plain");
    await waitForToolbarButtonActive(page, "Underline", false, "Reloaded underline inactive on plain text");
  });

  await runStep(results, "underline button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard underline plain");
    await selectEditorText(page, "Keyboard underline");
    await clickButton(page, "Underline");
    await waitForEditorHtml(page, /<u[\s\S]*Keyboard underline[\s\S]*<\/u>/, true, "Underline button keyboard setup");

    const underlineButton = page.getByRole("button", { name: "Underline", exact: true });
    await underlineButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<u[\s\S]*Keyboard underline[\s\S]*<\/u>/, false, "Underline button keyboard undo removed underline");
    await waitForEditorHtml(page, "Keyboard underline plain", true, "Underline button keyboard undo preserved text");
    await placeCursorAfterEditorText(page, "Keyboard underline");
    await waitForToolbarButtonActive(page, "Underline", false, "Underline inactive after button keyboard undo");

    await underlineButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<u[\s\S]*Keyboard underline[\s\S]*<\/u>/, true, "Underline button keyboard redo restored underline");
    await waitForEditorHtml(page, "plain", true, "Underline button keyboard redo preserved trailing text");
    await placeCursorAfterEditorText(page, "Keyboard underline");
    await waitForToolbarButtonActive(page, "Underline", true, "Underline active after button keyboard redo");
  });

  await runStep(results, "heading style select", async (page) => {
    for (const level of [1, 2, 3, 4]) {
      await resetEditor(page, `Heading ${level}`);
      await page.getByLabel("Paragraph style").selectOption(`h${level}`);
      await waitForEditorHtml(page, new RegExp(`<h${level}[\\s>]`), true, `Heading ${level}`);
      await placeCursorAfterEditorText(page, `Heading ${level}`);
      await waitForToolbarSelectValue(page, "Paragraph style", `h${level}`, `Heading ${level} select state`);
      await reloadAfterSetup(page, [`"level":${level}`, `Heading ${level}`], `Heading ${level} reload setup`);
      await waitForEditorHtml(page, new RegExp(`<h${level}[\\s>]`), true, `Reloaded Heading ${level}`);
      await placeCursorAfterEditorText(page, `Heading ${level}`);
      await waitForToolbarSelectValue(page, "Paragraph style", `h${level}`, `Reloaded Heading ${level} select state`);
    }
  });

  await runStep(results, "heading style returns to body", async (page) => {
    for (const level of [2, 4]) {
      await resetEditor(page, `Body after heading ${level}`);
      await page.getByLabel("Paragraph style").selectOption(`h${level}`);
      await waitForEditorHtml(page, new RegExp(`<h${level}[\\s>]`), true, `Heading ${level} before returning to body`);
      await page.getByLabel("Paragraph style").selectOption("body");
      await waitForEditorHtml(page, new RegExp(`<h${level}[\\s>]`), false, `Heading ${level} removed after returning to body`);
      await waitForEditorHtml(page, /<p[\s>]/, true, `Body paragraph after heading ${level}`);
      await placeCursorAfterEditorText(page, `Body after heading ${level}`);
      await waitForToolbarSelectValue(page, "Paragraph style", "body", `Body select state after heading ${level}`);
      await reloadAfterSetup(page, [`Body after heading ${level}`], `Heading ${level} to body reload setup`);
      await waitForEditorHtml(page, new RegExp(`<h${level}[\\s>]`), false, `Reloaded heading ${level} stayed body`);
      await waitForToolbarSelectValue(page, "Paragraph style", "body", `Reloaded body select state after heading ${level}`);
    }
  });

  await runStep(results, "paragraph style select focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Select Focus Heading");
    await page.getByLabel("Paragraph style").selectOption("h2");
    await waitForEditorHtml(page, /<h2[\s>]/, true, "Paragraph style select focus setup");

    const paragraphStyleSelect = page.getByLabel("Paragraph style");
    await paragraphStyleSelect.focus();
    const selectHasFocus = await paragraphStyleSelect.evaluate((select) => document.activeElement === select);
    if (!selectHasFocus) {
      throw new Error("Paragraph style select did not receive focus for keyboard Undo/Redo coverage");
    }

    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<h2[\s>]/, false, "Paragraph style select focus keyboard undo");
    await waitForEditorHtml(page, /<p[\s>]/, true, "Paragraph style select focus keyboard undo restored paragraph");
    await placeCursorAfterEditorText(page, "Select Focus Heading");
    await waitForToolbarSelectValue(page, "Paragraph style", "body", "Paragraph style select state after keyboard undo");

    await paragraphStyleSelect.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<h2[\s>]/, true, "Paragraph style select focus keyboard redo");
    await placeCursorAfterEditorText(page, "Select Focus Heading");
    await waitForToolbarSelectValue(page, "Paragraph style", "h2", "Paragraph style select state after keyboard redo");
  });

  await runStep(results, "heading style keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "");
    await page.getByLabel("Paragraph style").selectOption("h2");
    await page.keyboard.insertText("Typed heading");
    await waitForEditorHtml(page, /<h2[\s\S]*Typed heading[\s\S]*<\/h2>/, true, "Heading follow-up setup");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /<h2[\s>]/, "Heading follow-up typing undo kept heading");
    if (/Typed heading/.test(afterUndo)) {
      throw new Error(`Heading follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<h2[\s\S]*Typed heading[\s\S]*<\/h2>/, true, "Heading follow-up redo");
  });

  await runStep(results, "heading style applies and returns across selected paragraphs", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p>Heading first paragraph</p><p>Heading second paragraph</p><p>Plain after headings</p>");
    await reloadAfterSetup(page, ["Heading first paragraph", "Heading second paragraph", "Plain after headings"], "Multi-paragraph heading history setup");
    await selectEditorTextRange(page, "Heading first paragraph", "Heading second paragraph");
    await page.getByLabel("Paragraph style").selectOption("h2");
    let afterHeading = await html(page);
    assertIncludes(afterHeading, /<h2[^>]*>Heading first paragraph<\/h2>/, "Multi-paragraph heading first");
    assertIncludes(afterHeading, /<h2[^>]*>Heading second paragraph<\/h2>/, "Multi-paragraph heading second");
    assertIncludes(afterHeading, /<p[^>]*>Plain after headings<\/p>/, "Multi-paragraph heading leaves following paragraph");
    await placeCursorAfterEditorText(page, "Heading first paragraph");
    await waitForToolbarSelectValue(page, "Paragraph style", "h2", "Multi-paragraph heading toolbar state");

    await clickButton(page, "Undo");
    afterHeading = await html(page);
    assertIncludes(afterHeading, /<p[^>]*>Heading first paragraph<\/p>/, "Undo multi-paragraph heading first");
    assertIncludes(afterHeading, /<p[^>]*>Heading second paragraph<\/p>/, "Undo multi-paragraph heading second");
    if (/<h2[\s>][\s\S]*Heading (first|second) paragraph/.test(afterHeading)) {
      throw new Error(`Undo multi-paragraph heading left heading markup. DOM: ${afterHeading}`);
    }

    await clickButton(page, "Redo");
    afterHeading = await html(page);
    assertIncludes(afterHeading, /<h2[^>]*>Heading first paragraph<\/h2>/, "Redo multi-paragraph heading first");
    assertIncludes(afterHeading, /<h2[^>]*>Heading second paragraph<\/h2>/, "Redo multi-paragraph heading second");

    await selectEditorTextRange(page, "Heading first paragraph", "Heading second paragraph");
    await page.getByLabel("Paragraph style").selectOption("body");
    afterHeading = await html(page);
    assertIncludes(afterHeading, /<p[^>]*>Heading first paragraph<\/p>/, "Multi-paragraph body first");
    assertIncludes(afterHeading, /<p[^>]*>Heading second paragraph<\/p>/, "Multi-paragraph body second");
    if (/<h2[\s>][\s\S]*Heading (first|second) paragraph/.test(afterHeading)) {
      throw new Error(`Multi-paragraph body return left heading markup. DOM: ${afterHeading}`);
    }
    await placeCursorAfterEditorText(page, "Heading second paragraph");
    await waitForToolbarSelectValue(page, "Paragraph style", "body", "Multi-paragraph body toolbar state");

    await clickButton(page, "Undo");
    afterHeading = await html(page);
    assertIncludes(afterHeading, /<h2[^>]*>Heading first paragraph<\/h2>/, "Undo multi-paragraph body return first");
    assertIncludes(afterHeading, /<h2[^>]*>Heading second paragraph<\/h2>/, "Undo multi-paragraph body return second");

    await clickButton(page, "Redo");
    afterHeading = await html(page);
    assertIncludes(afterHeading, /<p[^>]*>Heading first paragraph<\/p>/, "Redo multi-paragraph body first");
    assertIncludes(afterHeading, /<p[^>]*>Heading second paragraph<\/p>/, "Redo multi-paragraph body second");
    if (/<h2[\s>][\s\S]*Heading (first|second) paragraph/.test(afterHeading)) {
      throw new Error(`Redo multi-paragraph body return left heading markup. DOM: ${afterHeading}`);
    }
  });

  await runStep(results, "font size select", async (page) => {
    for (const size of ["8pt", "30pt", "72pt"]) {
      await resetEditor(page, `Font size ${size}`);
      await page.getByLabel("Font size").selectOption(size);
      await waitForEditorHtml(page, new RegExp(`font-size:\\s*${size}`), true, `Font size ${size}`);
      await placeCursorAfterEditorText(page, `Font size ${size}`);
      await waitForToolbarSelectValue(page, "Font size", size, `Font size ${size} select state`);
    }
  });

  await runStep(results, "font size endpoint reload", async (page) => {
    for (const size of ["8pt", "72pt"]) {
      await resetEditor(page, `Reload font ${size}`);
      await page.getByLabel("Font size").selectOption(size);
      await waitForEditorHtml(page, new RegExp(`font-size:\\s*${size}`), true, `Font size ${size} reload setup`);
      await reloadAfterSetup(page, [size, `Reload font ${size}`], `Font size ${size} reload setup`);
      await waitForEditorHtml(page, new RegExp(`font-size:\\s*${size}`), true, `Reloaded font size ${size}`);
      await placeCursorAfterEditorText(page, `Reload font ${size}`);
      await waitForToolbarSelectValue(page, "Font size", size, `Reloaded font size ${size} select state`);
    }
  });

  await runStep(results, "font size stepper buttons", async (page) => {
    await resetEditor(page, "Stepper size");
    await selectEditorText(page, "Stepper size");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Font size stepper default");

    await clickButton(page, "Larger text");
    await waitForEditorHtml(page, /font-size:\s*12pt/, true, "Font size stepper increase");
    await waitForToolbarSelectValue(page, "Font size", "12pt", "Font size stepper increased state");

    await clickButton(page, "Smaller text");
    await waitForEditorHtml(page, /font-size:\s*12pt/, false, "Font size stepper decrease clears default");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Font size stepper decreased state");

    await page.getByLabel("Font size").selectOption("72pt");
    await waitForToolbarButtonDisabled(page, "Larger text", true, "Font size increase disabled at max");
    await page.getByLabel("Font size").selectOption("8pt");
    await waitForToolbarButtonDisabled(page, "Smaller text", true, "Font size decrease disabled at min");

    await page.getByLabel("Font size").selectOption("60pt");
    await clickButton(page, "Larger text");
    await waitForEditorHtml(page, /font-size:\s*72pt/, true, "Font size stepper reaches max");
    await reloadAfterSetup(page, ["Stepper size", "72pt"], "Font size stepper reload setup");
    await placeCursorAfterEditorText(page, "Stepper size");
    await waitForToolbarSelectValue(page, "Font size", "72pt", "Reloaded font size stepper state");
  });

  await runStep(results, "font size stepper button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard stepper plain");
    await selectEditorText(page, "Keyboard stepper");
    await clickButton(page, "Larger text");
    await waitForEditorHtml(page, /font-size:\s*12pt/, true, "Font size stepper button keyboard setup");

    const largerTextButton = page.getByRole("button", { name: "Larger text", exact: true });
    await largerTextButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /font-size:\s*12pt/, false, "Font size stepper button keyboard undo removed stepped size");
    await waitForEditorHtml(page, "Keyboard stepper plain", true, "Font size stepper button keyboard undo preserved text");
    await placeCursorAfterEditorText(page, "Keyboard stepper");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Font size stepper button keyboard undo state");

    await largerTextButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /font-size:\s*12pt/, true, "Font size stepper button keyboard redo restored stepped size");
    await waitForEditorHtml(page, "plain", true, "Font size stepper button keyboard redo preserved trailing text");
    await placeCursorAfterEditorText(page, "Keyboard stepper");
    await waitForToolbarSelectValue(page, "Font size", "12pt", "Font size stepper button keyboard redo state");
  });

  await runStep(results, "font size smaller stepper button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard smaller plain");
    await selectEditorText(page, "Keyboard smaller");
    await page.getByLabel("Font size").selectOption("18pt");
    await clickButton(page, "Smaller text");
    await waitForEditorHtml(page, /font-size:\s*16pt/, true, "Smaller font size stepper button keyboard setup");

    const smallerTextButton = page.getByRole("button", { name: "Smaller text", exact: true });
    await smallerTextButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /font-size:\s*18pt/, true, "Smaller font size stepper button keyboard undo restored original size");
    await waitForEditorHtml(page, /font-size:\s*16pt/, false, "Smaller font size stepper button keyboard undo removed stepped size");
    await placeCursorAfterEditorText(page, "Keyboard smaller");
    await waitForToolbarSelectValue(page, "Font size", "18pt", "Smaller font size stepper button keyboard undo state");

    await smallerTextButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /font-size:\s*16pt/, true, "Smaller font size stepper button keyboard redo restored stepped size");
    await waitForEditorHtml(page, /font-size:\s*18pt/, false, "Smaller font size stepper button keyboard redo removed original size");
    await waitForEditorHtml(page, "plain", true, "Smaller font size stepper button keyboard redo preserved trailing text");
    await placeCursorAfterEditorText(page, "Keyboard smaller");
    await waitForToolbarSelectValue(page, "Font size", "16pt", "Smaller font size stepper button keyboard redo state");
  });

  await runStep(results, "undo redo font family formatting", async (page) => {
    await resetEditor(page, "Family Alpha Plain");
    await selectEditorText(page, "Family Alpha");
    await page.getByLabel("Font family").selectOption("Georgia");
    await waitForEditorHtml(page, /font-family:\s*Georgia/, true, "Font family first change");
    await page.getByLabel("Font family").selectOption("Noto Sans");
    await waitForEditorHtml(page, /font-family:\s*(&quot;|")?Noto Sans(&quot;|")?/, true, "Font family second change");
    await waitForEditorHtml(page, /font-family:\s*Georgia/, false, "Font family second change replaces first");
    await placeCursorAfterEditorText(page, "Family Alpha");
    await waitForToolbarSelectValue(page, "Font family", "Noto Sans", "Font family toolbar state before undo");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /font-family:\s*Georgia/, true, "Font family first undo");
    await waitForEditorHtml(page, /font-family:\s*(&quot;|")?Noto Sans(&quot;|")?/, false, "Font family first undo removes second");
    await placeCursorAfterEditorText(page, "Family Alpha");
    await waitForToolbarSelectValue(page, "Font family", "Georgia", "Font family toolbar state after first undo");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /font-family:\s*Georgia/, false, "Font family second undo");
    await placeCursorAfterEditorText(page, "Family Alpha");
    await waitForToolbarSelectValue(page, "Font family", "Noto Serif", "Font family toolbar state after second undo");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /font-family:\s*Georgia/, true, "Font family first redo");
    await placeCursorAfterEditorText(page, "Family Alpha");
    await waitForToolbarSelectValue(page, "Font family", "Georgia", "Font family toolbar state after first redo");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /font-family:\s*(&quot;|")?Noto Sans(&quot;|")?/, true, "Font family second redo");
    await waitForEditorHtml(page, /font-family:\s*Georgia/, false, "Font family second redo removes first");
    await placeCursorAfterEditorText(page, "Family Alpha");
    await waitForToolbarSelectValue(page, "Font family", "Noto Sans", "Font family toolbar state after second redo");

    await reloadAfterSetup(page, ["Family Alpha", "Noto Sans"], "Font family redo reload setup");
    await waitForEditorHtml(page, /font-family:\s*(&quot;|")?Noto Sans(&quot;|")?/, true, "Reloaded font family redo");
    await placeCursorAfterEditorText(page, "Family Alpha");
    await waitForToolbarSelectValue(page, "Font family", "Noto Sans", "Reloaded font family state after redo");
    await placeCursorAfterEditorText(page, "Plain");
    await waitForToolbarSelectValue(page, "Font family", "Noto Serif", "Reloaded plain font family state");
  });

  await runStep(results, "font family select focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Select Focus Family Plain");
    await selectEditorText(page, "Select Focus");
    await page.getByLabel("Font family").selectOption("Georgia");
    await waitForEditorHtml(page, /font-family:\s*Georgia/, true, "Font family select focus setup");

    const fontFamilySelect = page.getByLabel("Font family");
    await fontFamilySelect.focus();
    const selectHasFocus = await fontFamilySelect.evaluate((select) => document.activeElement === select);
    if (!selectHasFocus) {
      throw new Error("Font family select did not receive focus for keyboard Undo/Redo coverage");
    }

    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /font-family:\s*Georgia/, false, "Font family select focus keyboard undo");
    await placeCursorAfterEditorText(page, "Select Focus");
    await waitForToolbarSelectValue(page, "Font family", "Noto Serif", "Font family select state after keyboard undo");

    await fontFamilySelect.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /font-family:\s*Georgia/, true, "Font family select focus keyboard redo");
    await placeCursorAfterEditorText(page, "Select Focus");
    await waitForToolbarSelectValue(page, "Font family", "Georgia", "Font family select state after keyboard redo");
  });

  await runStep(results, "font family keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Family text");
    await selectEditorText(page, "Family");
    await page.getByLabel("Font family").selectOption("Georgia");
    await waitForEditorHtml(page, /font-family:\s*Georgia[\s\S]*Family/, true, "Font family follow-up setup");
    await placeCursorAfterEditorText(page, "Family");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Family tail", true, "Typed after font family");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /font-family:\s*Georgia[\s\S]*Family/, "Font family follow-up typing undo kept font family");
    if (/tail/.test(afterUndo)) {
      throw new Error(`Font family follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /font-family:\s*Georgia[\s\S]*Family/, "Font family follow-up typing redo kept font family");
    assertIncludes(afterRedo, "Family tail", "Font family follow-up typing redo restored text");
  });

  await runStep(results, "undo redo bold formatting", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await clickButton(page, "Bold");
    await waitForEditorHtml(page, /<(strong|b)[\s>]/, true, "Bold before undo");
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<(strong|b)[\s>]/, false, "Bold undo");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<(strong|b)[\s>]/, true, "Bold redo");
  });

  await runStep(results, "undo redo font size formatting", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await page.getByLabel("Font size").selectOption("18pt");
    await waitForEditorHtml(page, /font-size:\s*18pt/, true, "Font size first change");
    await page.getByLabel("Font size").selectOption("30pt");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Font size second change");
    await waitForEditorHtml(page, /font-size:\s*18pt/, false, "Font size second change replaces first");
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /font-size:\s*18pt/, true, "Font size first undo");
    await waitForEditorHtml(page, /font-size:\s*30pt/, false, "Font size first undo removes second");
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /font-size:\s*18pt/, false, "Font size second undo");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /font-size:\s*18pt/, true, "Font size first redo");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Font size second redo");
  });

  await runStep(results, "font size select focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Select Focus Size Plain");
    await selectEditorText(page, "Select Focus");
    await page.getByLabel("Font size").selectOption("30pt");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Font size select focus setup");

    const fontSizeSelect = page.getByLabel("Font size");
    await fontSizeSelect.focus();
    const selectHasFocus = await fontSizeSelect.evaluate((select) => document.activeElement === select);
    if (!selectHasFocus) {
      throw new Error("Font size select did not receive focus for keyboard Undo/Redo coverage");
    }

    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /font-size:\s*30pt/, false, "Font size select focus keyboard undo");
    await placeCursorAfterEditorText(page, "Select Focus");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Font size select state after keyboard undo");

    await fontSizeSelect.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Font size select focus keyboard redo");
    await placeCursorAfterEditorText(page, "Select Focus");
    await waitForToolbarSelectValue(page, "Font size", "30pt", "Font size select state after keyboard redo");
  });

  await runStep(results, "font size keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Sized text");
    await selectEditorText(page, "Sized");
    await page.getByLabel("Font size").selectOption("30pt");
    await waitForEditorHtml(page, /font-size:\s*30pt[\s\S]*Sized/, true, "Font size follow-up setup");
    await placeCursorAfterEditorText(page, "Sized");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Sized tail", true, "Typed after font size");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /font-size:\s*30pt[\s\S]*Sized/, "Font size follow-up typing undo kept font size");
    if (/tail/.test(afterUndo)) {
      throw new Error(`Font size follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /font-size:\s*30pt[\s\S]*Sized/, "Font size follow-up typing redo kept font size");
    assertIncludes(afterRedo, "Sized tail", "Font size follow-up typing redo restored text");
  });

  await runStep(results, "undo redo text input", async (page) => {
    await resetEditor(page, "Alpha beta");
    await reloadAfterSetup(page, ["Alpha beta"], "Text input setup");
    await placeCursorAfterEditorText(page, "beta");
    await page.keyboard.insertText(" gamma");
    await waitForEditorHtml(page, "Alpha beta gamma", true, "Text input before undo");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, "Alpha beta gamma", false, "Text input undo");
    await waitForEditorHtml(page, "Alpha beta", true, "Text input undo restored previous text");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, "Alpha beta gamma", true, "Text input redo");
  });

  await runStep(results, "undo redo toolbar button focus keyboard history", async (page) => {
    await resetEditor(page, "Keyboard toolbar history");
    await reloadAfterSetup(page, ["Keyboard toolbar history"], "Undo toolbar button focus history setup");
    await placeCursorAfterEditorText(page, "history");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Keyboard toolbar history tail", true, "Undo toolbar button focus setup");

    const undoButton = page.getByRole("button", { name: "Undo", exact: true });
    await undoButton.focus();
    const undoHasFocus = await undoButton.evaluate((button) => document.activeElement === button);
    if (!undoHasFocus) {
      throw new Error("Undo button did not receive focus for keyboard history coverage");
    }
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Keyboard toolbar history tail", false, "Undo button focus keyboard undo removed typed text");
    await waitForEditorHtml(page, "Keyboard toolbar history", true, "Undo button focus keyboard undo restored original text");

    const redoButton = page.getByRole("button", { name: "Redo", exact: true });
    await redoButton.focus();
    const redoHasFocus = await redoButton.evaluate((button) => document.activeElement === button);
    if (!redoHasFocus) {
      throw new Error("Redo button did not receive focus for keyboard history coverage");
    }
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, "Keyboard toolbar history tail", true, "Redo button focus keyboard redo restored typed text");
  });

  await runStep(results, "toolbar button focus keyboard book history", async (page) => {
    await resetEditor(page, "Book history body");
    await reloadAfterSetup(page, ["Book history body"], "Toolbar button focus keyboard book history setup");
    await page.getByTitle("Add chapter after Chapter 1").click();
    await page.getByTestId("chapter-outline-title").filter({ hasText: "Chapter 2" }).waitFor({ state: "visible", timeout: 5000 });

    const undoButton = page.getByRole("button", { name: "Undo", exact: true });
    await undoButton.focus();
    await page.keyboard.press("Control+Z");
    await page.getByTestId("chapter-outline-title").filter({ hasText: "Chapter 2" }).waitFor({ state: "hidden", timeout: 5000 });

    const redoButton = page.getByRole("button", { name: "Redo", exact: true });
    await redoButton.focus();
    await page.keyboard.press("Control+Y");
    await page.getByTestId("chapter-outline-title").filter({ hasText: "Chapter 2" }).waitFor({ state: "visible", timeout: 5000 });
  });

  await runStep(results, "toolbar state follows undo redo", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await clickButton(page, "Bold");
    await page.getByLabel("Font size").selectOption("30pt");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*beta[\s\S]*<\/(strong|b)>/, true, "Bold before toolbar undo");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Font size before toolbar undo");
    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold toolbar state before undo");
    await waitForToolbarSelectValue(page, "Font size", "30pt", "Font size toolbar state before undo");

    await clickButton(page, "Undo");
    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Font size toolbar state after undo");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold toolbar state after font size undo");

    await clickButton(page, "Undo");
    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarButtonActive(page, "Bold", false, "Bold toolbar state after bold undo");

    await clickButton(page, "Redo");
    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold toolbar state after bold redo");

    await clickButton(page, "Redo");
    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarSelectValue(page, "Font size", "30pt", "Font size toolbar state after font size redo");
  });

  await runStep(results, "redo availability follows editor history", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await waitForToolbarButtonDisabled(page, "Redo", true, "Redo starts disabled");

    await selectEditorText(page, "beta");
    await clickButton(page, "Bold");
    await waitForEditorHtml(page, /<(strong|b)[^>]*>beta<\/(strong|b)>/, true, "Redo setup bold");
    await waitForToolbarButtonDisabled(page, "Redo", true, "Redo stays disabled after new edit");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<(strong|b)[^>]*>beta<\/(strong|b)>/, false, "Redo availability undo");
    await waitForToolbarButtonDisabled(page, "Redo", false, "Redo enabled after undo");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<(strong|b)[^>]*>beta<\/(strong|b)>/, true, "Redo availability redo");
    await waitForToolbarButtonDisabled(page, "Redo", true, "Redo disabled after consuming redo");
  });

  await runStep(results, "toolbar active state follows cursor", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await clickButton(page, "Bold");
    await waitForEditorHtml(page, /<(strong|b)[^>]*>beta<\/(strong|b)>/, true, "Bold selection");

    await applyToolbarLink(page, "https://example.com/beta");
    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold cursor state");
    await waitForToolbarButtonActive(page, "Insert link", true, "Link cursor state");

    await placeCursorAfterEditorText(page, "gamma");
    await waitForToolbarButtonActive(page, "Bold", false, "Bold plain cursor state");
    await waitForToolbarButtonActive(page, "Insert link", false, "Link plain cursor state");

    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<ol><li>Numbered item</li></ol><p>Plain paragraph</p>");
    await placeCursorAfterEditorText(page, "Numbered item");
    await waitForToolbarButtonActive(page, "Ordered list", true, "Ordered list cursor state");
    await placeCursorAfterEditorText(page, "Plain paragraph");
    await waitForToolbarButtonActive(page, "Ordered list", false, "Ordered list plain cursor state");
  });

  await runStep(results, "toolbar italic and indent state follows cursor", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, '<p style="text-indent: 2em">Alpha <em>beta</em> gamma</p><p>Plain paragraph</p>');
    await reloadAfterSetup(page, ["Alpha", "beta", "Plain paragraph"], "Italic and indent cursor state setup");

    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarButtonActive(page, "Italic", true, "Italic active inside indented italic text");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Outdent enabled inside indented italic text");

    await placeCursorAfterEditorText(page, "gamma");
    await waitForToolbarButtonActive(page, "Italic", false, "Italic inactive inside indented plain text");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Outdent stays enabled inside indented plain text");

    await placeCursorAfterEditorText(page, "Plain paragraph");
    await waitForToolbarButtonActive(page, "Italic", false, "Italic inactive inside unindented plain paragraph");
    await waitForToolbarButtonDisabled(page, "Outdent", true, "Outdent disabled inside unindented plain paragraph");
  });

  await runStep(results, "toolbar italic and indent state follows mixed selection", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<p style="text-indent: 2em"><em>Italic indent start</em></p><p>Plain middle text</p><p style="text-indent: 2em"><em>Italic indent end</em></p>'
    );
    await reloadAfterSetup(page, ["Italic indent start", "Plain middle text", "Italic indent end"], "Mixed italic and indent state setup");

    await selectEditorTextRange(page, "Italic indent start", "Plain middle text");
    await waitForToolbarButtonActive(page, "Italic", true, "Mixed selection starting in italic text");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Mixed selection with an indented paragraph can outdent");

    await selectEditorTextRange(page, "Plain middle text", "Italic indent end");
    await waitForToolbarButtonActive(page, "Italic", false, "Mixed selection starting in plain text");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Mixed selection can outdent when later paragraph is indented");
  });

  await runStep(results, "toolbar state follows mouse and keyboard navigation", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p><strong>Bold mouse</strong></p><p>Plain keyboard</p>");

    await clickEditorText(page, "Bold mouse");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold state after mouse click");

    await page.keyboard.press("ArrowDown");
    await waitForToolbarButtonActive(page, "Bold", false, "Bold state after keyboard ArrowDown");

    await page.keyboard.press("ArrowUp");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold state after keyboard ArrowUp");
  });

  await runStep(results, "toolbar mixed selection follows selection start", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p><strong>Bold start</strong> plain end</p><p>Plain start <strong>bold end</strong></p>");

    await selectEditorTextRange(page, "Bold start", "plain end");
    await waitForToolbarButtonActive(page, "Bold", true, "Mixed selection starting in bold");

    await selectEditorTextRange(page, "Plain start", "bold end");
    await waitForToolbarButtonActive(page, "Bold", false, "Mixed selection starting in plain text");
  });

  await runStep(results, "toolbar link state follows edit and remove", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://old.example");
    await placeCursorInFirstEditorLink(page);
    await waitForToolbarButtonActive(page, "Insert link", true, "Link state before edit");

    await clickButton(page, "Insert link");
    const input = page.getByLabel("Link URL");
    await input.waitFor({ state: "visible", timeout: 5000 });
    await input.fill("https://new.example");
    await clickButton(page, "Apply link");
    await placeCursorInFirstEditorLink(page);
    await waitForToolbarButtonActive(page, "Insert link", true, "Link state after edit");

    await clickButton(page, "Insert link");
    await clickButton(page, "Remove link");
    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarButtonActive(page, "Insert link", false, "Link state after remove");
  });

  await runStep(results, "toolbar list state follows indent outdent", async (page) => {
    for (const [listTag, activeName, inactiveName] of [
      ["ol", "Ordered list", "Unordered list"],
      ["ul", "Unordered list", "Ordered list"]
    ]) {
      await resetEditor(page);
      await pasteHtmlIntoEditor(page, `<${listTag}><li>Parent item</li><li>Child item</li></${listTag}>`);
      await placeCursorAfterEditorText(page, "Child item");
      await waitForToolbarButtonActive(page, activeName, true, `${activeName} before indent`);
      await waitForToolbarButtonActive(page, inactiveName, false, `${inactiveName} before indent`);

      await clickButton(page, "Indent");
      await placeCursorAfterEditorText(page, "Child item");
      await waitForToolbarButtonActive(page, activeName, true, `${activeName} after indent`);
      await waitForToolbarButtonActive(page, inactiveName, false, `${inactiveName} after indent`);

      await clickButton(page, "Outdent");
      await placeCursorAfterEditorText(page, "Child item");
      await waitForToolbarButtonActive(page, activeName, true, `${activeName} after outdent`);
      await waitForToolbarButtonActive(page, inactiveName, false, `${inactiveName} after outdent`);
    }
  });

  await runStep(results, "toolbar table and image state follows selection", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<table><tbody><tr><td>Cell value</td></tr></tbody></table><p>After table</p><p><img src="data:image/png;base64,iVBORw0KGgo=" alt="Tiny image"></p><p>After image</p>'
    );

    await placeCursorAfterEditorText(page, "Cell value");
    await waitForToolbarButtonActive(page, "Insert table", true, "Table state inside table");
    await waitForToolbarButtonActive(page, "Insert image", false, "Image state inside table");
    await waitForTableToolsVisible(page, true, "Table tools inside table");
    for (const name of ["Add row before", "Add row after", "Add column before", "Add column after", "Toggle header row", "Delete table"]) {
      await waitForToolbarButtonDisabled(page, name, false, `Table tools inside 1x1 table ${name}`);
    }
    await waitForToolbarButtonDisabled(page, "Delete row", true, "Table tools inside 1x1 table Delete row");
    await waitForToolbarButtonDisabled(page, "Delete column", true, "Table tools inside 1x1 table Delete column");

    await placeCursorAfterEditorText(page, "After table");
    await waitForToolbarButtonActive(page, "Insert table", false, "Table state outside table");
    await waitForTableToolsVisible(page, false, "Table tools outside table");

    await clickFirstEditorImage(page);
    await waitForToolbarButtonActive(page, "Insert image", true, "Image state on selected image");
    await waitForToolbarButtonActive(page, "Insert table", false, "Table state on selected image");
    await waitForTableToolsVisible(page, false, "Table tools on selected image");

    await placeCursorAfterEditorText(page, "After image");
    await waitForToolbarButtonActive(page, "Insert image", false, "Image state outside image");
  });

  await runStep(results, "object tools hide behind find and link popovers", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<table><tbody><tr><td>Cell link target</td><td>Cell 2</td></tr><tr><td>Cell 3</td><td>Cell 4</td></tr></tbody></table><p>After table</p>'
    );

    await placeCursorAfterEditorText(page, "Cell link target");
    await waitForTableToolsVisible(page, true, "Table tools before find popover");
    await clickToolbarButton(page, "Find and replace");
    await page.getByLabel("Find text").waitFor({ state: "visible", timeout: 5000 });
    await waitForTableToolsVisible(page, false, "Table tools hidden behind find popover");
    await clickToolbarButton(page, "Close search");
    await waitForTableToolsVisible(page, true, "Table tools restored after closing find popover");

    await selectEditorText(page, "Cell link target");
    await clickToolbarButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
    await waitForTableToolsVisible(page, false, "Table tools hidden behind link popover");
    await clickToolbarButton(page, "Close link editor");

    await resetEditor(page, "Before image");
    await placeCursorAfterEditorText(page, "Before image");
    await uploadQaImage(page, "qa-object-popover-image.png");
    await clickFirstEditorImage(page);
    await waitForImagePropertiesVisible(page, true, "Image properties before find popover");
    await clickToolbarButton(page, "Find and replace");
    await page.getByLabel("Find text").waitFor({ state: "visible", timeout: 5000 });
    await waitForImagePropertiesVisible(page, false, "Image properties hidden behind find popover");
  });

  await runStep(
    results,
    "toolbar popovers fit narrow viewport",
    async (page) => {
      await resetEditor(page, "Alpha beta gamma");
      await assertToolbarDoesNotCoverOutline(page, "Narrow toolbar layout");

      await clickButton(page, "Find and replace");
      await page.getByLabel("Find text").waitFor({ state: "visible", timeout: 5000 });
      await assertLocatorWithinViewport(page, page.locator(".find-replace-popover.visible"), "Narrow find and replace popover");

      await selectEditorText(page, "beta");
      await clickButton(page, "Insert link");
      await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
      await assertLocatorWithinViewport(page, page.locator(".link-editor-popover"), "Narrow link editor popover");
      const visibleSearchPopoverCount = await page.locator(".find-replace-popover.visible").count();
      if (visibleSearchPopoverCount !== 0) {
        throw new Error(`Search popover stayed visible after opening link editor. Count: ${visibleSearchPopoverCount}`);
      }

      await clickButton(page, "Close link editor");
      await resetEditor(page);
      await clickButton(page, "Insert table");
      await page.getByRole("group", { name: "Table tools", exact: true }).waitFor({ state: "visible", timeout: 5000 });
      await assertLocatorWithinViewport(page, page.getByRole("group", { name: "Table tools", exact: true }), "Narrow table tools popover");

      await resetEditor(page, "Before image");
      await placeCursorAfterEditorText(page, "Before image");
      await uploadQaImage(page, "qa-narrow-image.png");
      await clickFirstEditorImage(page);
      await page.getByRole("dialog", { name: "Image properties", exact: true }).waitFor({ state: "visible", timeout: 5000 });
      await assertLocatorWithinViewport(page, page.getByRole("dialog", { name: "Image properties", exact: true }), "Narrow image properties popover");
    },
    { width: 390, height: 844 }
  );

  await runStep(results, "toolbar disables outside editable body", async (page) => {
    await resetEditor(page, "Editable body");
    await waitForEditorToolbarUnavailable(page, false, "Editable body toolbar");

    await clickButton(page, "Read");
    await waitForEditorToolbarUnavailable(page, true, "Read mode toolbar");

    await clickButton(page, "Board");
    await waitForEditorToolbarUnavailable(page, true, "Board mode toolbar");

    await clickButton(page, "Chapter");
    await page.getByLabel("Chapter editor").waitFor({ state: "visible", timeout: 5000 });
    await page.getByLabel("Chapter editor").click();
    await waitForEditorToolbarUnavailable(page, false, "Chapter mode toolbar restored");
  });

  await runStep(results, "toolbar disables while title input is focused", async (page) => {
    await resetEditor(page, "Title focus body");
    await page.getByLabel("Chapter title").click();
    await waitForEditorToolbarUnavailable(page, true, "Title input toolbar");

    await page.getByLabel("Chapter editor").click();
    await waitForEditorToolbarUnavailable(page, false, "Editor focus toolbar restored");
  });

  await runStep(results, "chapter title native undo resets across chapter switch", async (page) => {
    const titleInput = page.getByLabel("Chapter title");
    await titleInput.click();
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.insertText("Renamed Chapter One");
    await waitForToolbarInputValue(page, "Chapter title", "Renamed Chapter One", "Chapter one renamed before switch");

    await page.getByTitle("Add chapter after Renamed Chapter One").click();
    await page.getByRole("button", { name: "Chapter 2", exact: true }).click();
    await waitForToolbarInputValue(page, "Chapter title", "Chapter 2", "Chapter two title after switch");

    await titleInput.focus();
    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Chapter title", "Chapter 2", "Chapter two title after native Undo");
    await page.getByRole("button", { name: "Renamed Chapter One", exact: true }).click();
    await waitForToolbarInputValue(page, "Chapter title", "Renamed Chapter One", "Chapter one title preserved after switch Undo");

    await page.getByRole("button", { name: "Title Page", exact: true }).click();
    const frontMatterTitleInput = page.getByLabel("Front matter title");
    await frontMatterTitleInput.focus();
    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Front matter title", "Title Page", "Front matter title after native Undo");
    await page.getByRole("button", { name: "Renamed Chapter One", exact: true }).click();
    await waitForToolbarInputValue(page, "Chapter title", "Renamed Chapter One", "Chapter one title preserved after front matter Undo");
  });

  await runStep(results, "settings metadata native undo preserves book redo", async (page) => {
    await resetEditor(page, "Settings body");
    await reloadAfterSetup(page, ["Settings body"], "Settings control history baseline");
    await page.locator('button[data-tool="settings"]').click();
    const titleInput = page.getByLabel("Main title");
    const originalTitle = await titleInput.inputValue();
    await waitForToolbarButtonDisabled(page, "Undo", true, "Settings title native undo baseline Undo");
    await waitForToolbarButtonDisabled(page, "Redo", true, "Settings title native undo baseline Redo");

    await titleInput.click();
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.insertText("Native history title");
    await waitForToolbarInputValue(page, "Main title", "Native history title", "Settings title before native undo");

    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Main title", originalTitle, "Settings title native undo restored original");
    await titleInput.blur();
    await waitForToolbarButtonDisabled(page, "Undo", true, "Settings title native undo exhausted Book Undo");
    await waitForToolbarButtonDisabled(page, "Redo", false, "Settings title native undo preserved Book Redo");

    await clickButton(page, "Redo");
    await waitForToolbarInputValue(page, "Main title", "Native history title", "Settings title toolbar redo restored edit");

    await placeCursorAfterEditorText(page, "Settings body");
    await page.keyboard.insertText(" edit");
    await waitForEditorHtml(page, "Settings body edit", true, "Settings title cross-history manuscript setup");
    await titleInput.focus();
    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Main title", originalTitle, "Settings title Book undo restored original");
    await waitForEditorHtml(page, "Settings body edit", true, "Settings title Book undo preserved later manuscript edit");
    await page.keyboard.press(redoKey);
    await waitForToolbarInputValue(page, "Main title", "Native history title", "Settings title Book redo restored edit");
    await waitForEditorHtml(page, "Settings body edit", true, "Settings title Book redo preserved later manuscript edit");

    await resetEditor(page, "Settings body");

    await reloadAfterSetup(page, ["Native history title", "Settings body"], "Settings control Book history reset");
    await page.locator('button[data-tool="settings"]').click();

    await placeCursorAfterEditorText(page, "Settings body");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Settings body tail", true, "Settings controls editor history setup");

    // Page size and page numbers moved to the export window; Reading direction is the Settings select that remains.
    const readingDirection = page.getByLabel("Reading direction");
    const originalDirection = await readingDirection.inputValue();
    await readingDirection.selectOption(originalDirection === "rtl" ? "ltr" : "rtl");
    await readingDirection.focus();
    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Reading direction", originalDirection, "Settings direction Undo restored setting");
    await waitForEditorHtml(page, "Settings body tail", true, "Settings direction Undo preserved manuscript edit");
    await readingDirection.focus();
    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Reading direction", originalDirection, "Settings exhausted direction Undo kept setting");
    await waitForEditorHtml(page, "Settings body tail", true, "Settings exhausted direction Undo preserved manuscript edit");
  });

  await runStep(results, "toolbar disables while node form fields are focused", async (page) => {
    await resetEditor(page, "Before message");
    await placeCursorAfterEditorText(page, "Before message");
    await clickButton(page, "Insert text message block");
    await page.getByLabel("Message 1 text").click();
    await waitForEditorToolbarUnavailable(page, true, "Text message field toolbar");

    await resetEditor(page, "Sentence with footnote");
    await placeCursorAfterEditorText(page, "footnote");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").click();
    await waitForEditorToolbarUnavailable(page, true, "Footnote field toolbar");
  });

  await runStep(results, "toolbar disables while node form buttons are focused", async (page) => {
    await resetEditor(page, "Before message buttons");
    await placeCursorAfterEditorText(page, "Before message buttons");
    await clickButton(page, "Insert text message block");
    await clickButton(page, "Add message");
    await waitForEditorToolbarUnavailable(page, true, "Text message add button toolbar");

    await clickEditorText(page, "Before message buttons");
    await waitForEditorToolbarUnavailable(page, false, "Toolbar restored after text message add button");
    await clickButton(page, "Set message 1 outgoing");
    await waitForEditorToolbarUnavailable(page, true, "Text message direction button toolbar");

    await clickEditorText(page, "Before message buttons");
    await waitForEditorToolbarUnavailable(page, false, "Toolbar restored after text message direction button");
    await clickButton(page, "Remove message 2");
    await waitForEditorToolbarUnavailable(page, true, "Text message remove button toolbar");

    await resetEditor(page, "Sentence with footnote buttons");
    await placeCursorAfterEditorText(page, "footnote");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });
    await clickButton(page, "Done");
    await waitForToolbarButtonDisabled(page, "Find and replace", false, "Footnote done restored editor toolbar");
    await waitForTextToolbarDisabled(page, true, "Footnote done marker selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Footnote done marker selection");

    await placeCursorAfterEditorText(page, "Sentence");
    await waitForEditorToolbarUnavailable(page, false, "Toolbar restored after footnote done button");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });
    const removeFootnote = page.getByRole("button", { name: "Remove", exact: true });
    await removeFootnote.hover();
    await page.mouse.down();
    await waitForEditorToolbarUnavailable(page, true, "Footnote remove button toolbar");
    await page.mouse.up();
    await removeFootnote.waitFor({ state: "detached", timeout: 5000 });
    await placeCursorAfterEditorText(page, "Sentence");
    await waitForEditorToolbarUnavailable(page, false, "Toolbar restored after footnote remove button");
  });

  await runStep(results, "text toolbar disables on selected object nodes", async (page) => {
    await resetEditor(page, "Before image");
    await placeCursorAfterEditorText(page, "Before image");
    await uploadQaImage(page, "qa-disabled-text-tools.png");
    await clickFirstEditorImage(page);
    await waitForTextToolbarDisabled(page, true, "Image selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Image selection");
    await placeCursorAfterEditorText(page, "Before image");
    await waitForTextToolbarDisabled(page, false, "Text after image");
    await waitForBlockInsertButtonsDisabled(page, false, "Text after image");

    await resetEditor(page, "Before page break");
    await clickButton(page, "Page break");
    await selectEditorNode(page, '[data-type="page-break"]');
    await waitForToolbarButtonActive(page, "Page break", true, "Page break selected state");
    await waitForTextToolbarDisabled(page, true, "Page break selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Page break selection");

    await resetEditor(page, "Before divider");
    await clickButton(page, "Divider");
    await page.getByLabel("Chapter editor").locator("hr").first().click();
    await waitForToolbarButtonActive(page, "Divider", true, "Divider selected state");
    await waitForTextToolbarDisabled(page, true, "Divider selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Divider selection");

    await resetEditor(page, "Before scene break");
    await clickButton(page, "Insert scene break");
    await selectEditorNode(page, '[data-type="scene-break"]');
    await waitForTextToolbarDisabled(page, true, "Scene break selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Scene break selection");

    await resetEditor(page, "Before ornamental break");
    await clickButton(page, "Insert ornamental break");
    await selectEditorNode(page, '[data-type="ornamental-break"]');
    await waitForTextToolbarDisabled(page, true, "Ornamental break selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Ornamental break selection");

    await resetEditor(page, "Sentence with footnote");
    await placeCursorAfterEditorText(page, "footnote");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.locator(".footnote-reference-node.is-selected, .footnote-reference-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });
    await waitForToolbarButtonActive(page, "Insert footnote", true, "Footnote direct marker selected state");
    await waitForTextToolbarDisabled(page, true, "Footnote direct marker selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Footnote direct marker selection");

    await resetEditor(page, "Sentence with footnote");
    await placeCursorAfterEditorText(page, "footnote");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").fill("Object selection footnote");
    await clickButton(page, "Done");
    await placeCursorAfterEditorText(page, "Sentence");
    await waitForEditorToolbarUnavailable(page, false, "Footnote done restored before object selection find");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Object selection footnote");
    await waitForToolbarInputValue(page, "Find text", "Object selection footnote", "Footnote object selection query");
    await clickButton(page, "Find next");
    await page.locator(".footnote-reference-node.is-selected, .footnote-reference-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });
    await waitForToolbarButtonActive(page, "Insert footnote", true, "Footnote reference selected state");
    await waitForTextToolbarDisabled(page, true, "Footnote reference selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Footnote reference selection");
  });

  await runStep(results, "toolbar smart block state follows selection", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Insert scene break");
    const sceneBreak = page.locator('[data-type="scene-break"]').first();
    await sceneBreak.waitFor({ state: "visible", timeout: 5000 });
    await sceneBreak.click();
    await waitForToolbarButtonActive(page, "Insert scene break", true, "Scene break state on selected node");

    await resetEditor(page);
    await clickButton(page, "Insert ornamental break");
    const ornamentalBreak = page.locator('[data-type="ornamental-break"]').first();
    await ornamentalBreak.waitFor({ state: "visible", timeout: 5000 });
    await ornamentalBreak.click();
    await waitForToolbarButtonActive(page, "Insert ornamental break", true, "Ornamental break state on selected node");

    await resetEditor(page);
    await clickButton(page, "Insert poem block");
    const verse = page.locator('[data-type="verse"]').first();
    await verse.waitFor({ state: "visible", timeout: 5000 });
    await verse.click();
    await page.keyboard.insertText("Poem line");
    await placeCursorAfterEditorText(page, "Poem line");
    await waitForToolbarButtonActive(page, "Insert poem block", true, "Poem block state inside verse");

    await resetEditor(page);
    await clickButton(page, "Insert written note");
    const note = page.locator('[data-type="written-note"]').first();
    await note.waitFor({ state: "visible", timeout: 5000 });
    await note.click();
    await page.keyboard.insertText("Note line");
    await placeCursorAfterEditorText(page, "Note line");
    await waitForToolbarButtonActive(page, "Insert written note", true, "Written note state inside note");
  });

  await runStep(results, "toolbar select state follows cursor", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p>Styled line</p><p>Heading line</p><p>Plain line</p>");

    await selectEditorText(page, "Styled line");
    await page.getByLabel("Font family").selectOption("Noto Sans");
    await page.getByLabel("Font size").selectOption("30pt");
    await page.getByLabel("Line spacing").selectOption("1.75");
    await waitForEditorHtml(page, /font-family:\s*(&quot;|")?Noto Sans(&quot;|")?/, true, "Styled paragraph font family");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Styled paragraph font size");
    await waitForEditorHtml(page, /line-height:\s*1.75/, true, "Styled paragraph line spacing");

    await selectEditorText(page, "Heading line");
    await page.getByLabel("Paragraph style").selectOption("h3");
    await waitForEditorHtml(page, /<h3[\s>]/, true, "Heading paragraph style");

    await placeCursorAfterEditorText(page, "Styled line");
    await waitForToolbarSelectValue(page, "Paragraph style", "body", "Paragraph style on styled paragraph");
    await waitForToolbarSelectValue(page, "Font family", "Noto Sans", "Font family on styled paragraph");
    await waitForToolbarSelectValue(page, "Font size", "30pt", "Font size on styled paragraph");
    await waitForToolbarSelectValue(page, "Line spacing", "1.75", "Line spacing on styled paragraph");

    await placeCursorAfterEditorText(page, "Heading line");
    await waitForToolbarSelectValue(page, "Paragraph style", "h3", "Paragraph style on heading");

    await placeCursorAfterEditorText(page, "Plain line");
    await waitForToolbarSelectValue(page, "Paragraph style", "body", "Paragraph style on plain paragraph");
    await waitForToolbarSelectValue(page, "Font family", "Noto Serif", "Font family on plain paragraph");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Font size on plain paragraph");
    await waitForToolbarSelectValue(page, "Line spacing", "1.5", "Line spacing on plain paragraph");
  });

  await runStep(results, "toolbar color state follows cursor", async (page) => {
    await resetEditor(page, "Colorful plain");
    await selectEditorText(page, "Colorful");
    await page.getByLabel("Text color").fill("#c1121f");
    await page.getByLabel("Highlight color").fill("#22cc88");
    await waitForEditorHtml(page, /color:\s*(#c1121f|rgb\(193,\s*18,\s*31\))/, true, "Text color on styled text");
    await waitForEditorHtml(page, /background-color:\s*(#22cc88|rgb\(34,\s*204,\s*136\))/, true, "Highlight color on styled text");

    await placeCursorAfterEditorText(page, "Colorful");
    await waitForToolbarInputValue(page, "Text color", "#c1121f", "Text color on styled text");
    await waitForToolbarInputValue(page, "Highlight color", "#22cc88", "Highlight color on styled text");

    await placeCursorAfterEditorText(page, "plain");
    await waitForToolbarInputValue(page, "Text color", "#111111", "Text color on plain text");
    await waitForToolbarInputValue(page, "Highlight color", "#fff2a8", "Highlight color on plain text");
  });

  await runStep(results, "toolbar state follows pasted styles", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<p><span style="font-family: Noto Sans; font-size: 18pt; color: #123456; background-color: #22cc88">Pasted style</span></p><p>Plain paste</p>'
    );

    await placeCursorAfterEditorText(page, "Pasted style");
    await waitForToolbarSelectValue(page, "Font family", "Noto Sans", "Font family on pasted style");
    await waitForToolbarSelectValue(page, "Font size", "18pt", "Font size on pasted style");
    await waitForToolbarInputValue(page, "Text color", "#123456", "Text color on pasted style");
    await waitForToolbarInputValue(page, "Highlight color", "#22cc88", "Highlight color on pasted style");

    await placeCursorAfterEditorText(page, "Plain paste");
    await waitForToolbarSelectValue(page, "Font family", "Noto Serif", "Font family after pasted style");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Font size after pasted style");
    await waitForToolbarInputValue(page, "Text color", "#111111", "Text color after pasted style");
    await waitForToolbarInputValue(page, "Highlight color", "#fff2a8", "Highlight color after pasted style");
  });

  await runStep(results, "toolbar state shows custom pasted font values after reload", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<p style="line-height: 1.33"><span style="font-family: Trebuchet MS; font-size: 13pt; color: #654321; background-color: #abcdef">Custom pasted style</span></p><p>Plain custom paste</p>'
    );
    await waitForStoredProjectToInclude(page, ["Custom pasted style", "Trebuchet", "13pt", "1.33"], "Custom pasted style reload setup");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);

    await placeCursorAfterEditorText(page, "Custom pasted style");
    await waitForToolbarSelectValue(page, "Font family", "Trebuchet MS", "Custom pasted font family after reload");
    await waitForToolbarSelectValue(page, "Font size", "13pt", "Custom pasted font size after reload");
    await waitForToolbarSelectValue(page, "Line spacing", "1.33", "Custom pasted line spacing after reload");
    await waitForToolbarInputValue(page, "Text color", "#654321", "Custom pasted text color after reload");
    await waitForToolbarInputValue(page, "Highlight color", "#abcdef", "Custom pasted highlight color after reload");

    await placeCursorAfterEditorText(page, "Plain custom paste");
    await waitForToolbarSelectValue(page, "Font family", "Noto Serif", "Plain font family after custom pasted style");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Plain font size after custom pasted style");
    await waitForToolbarSelectValue(page, "Line spacing", "1.5", "Plain line spacing after custom pasted style");
  });

  await runStep(results, "toolbar state normalizes pasted hsl and named highlight colors after reload", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<p><span style="color: hsl(210, 50%, 40%); background-color: gold">Named color pasted style</span></p><p>Plain named color check</p>'
    );
    await waitForStoredProjectToInclude(page, ["Named color pasted style"], "Named color reload setup");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);

    await placeCursorAfterEditorText(page, "Named color pasted style");
    await waitForToolbarInputValue(page, "Text color", "#336699", "HSL text color after reload");
    await waitForEditorHtml(page, /background-color:\s*(gold|rgb\(255,\s*215,\s*0\))/, true, "Named highlight color after reload");
    await waitForToolbarInputValue(page, "Highlight color", "#ffd700", "Named highlight color after reload");
  });

  await runStep(results, "toolbar state survives reload", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await clickButton(page, "Bold");
    await page.getByLabel("Font family").selectOption("Georgia");
    await page.getByLabel("Font size").selectOption("30pt");
    await page.getByLabel("Text color").fill("#123456");
    await page.getByLabel("Highlight color").fill("#22cc88");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*beta[\s\S]*<\/(strong|b)>/, true, "Reload setup bold");
    await waitForEditorHtml(page, /font-family:\s*(&quot;|")?Georgia(&quot;|")?/, true, "Reload setup font family");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Reload setup font size");
    await waitForEditorHtml(page, /color:\s*(#123456|rgb\(18,\s*52,\s*86\))/, true, "Reload setup text color");
    await waitForEditorHtml(page, /background-color:\s*(#22cc88|rgb\(34,\s*204,\s*136\))/, true, "Reload setup highlight color");

    await waitForStoredProjectToInclude(page, ["beta", "Georgia", "30pt", "#123456", "#22cc88"], "Reload setup");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);

    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarButtonActive(page, "Bold", true, "Bold state after reload");
    await waitForToolbarSelectValue(page, "Font family", "Georgia", "Font family state after reload");
    await waitForToolbarSelectValue(page, "Font size", "30pt", "Font size state after reload");
    await waitForToolbarInputValue(page, "Text color", "#123456", "Text color state after reload");
    await waitForToolbarInputValue(page, "Highlight color", "#22cc88", "Highlight color state after reload");

    await placeCursorAfterEditorText(page, "gamma");
    await waitForToolbarButtonActive(page, "Bold", false, "Bold plain state after reload");
    await waitForToolbarSelectValue(page, "Font family", "Noto Serif", "Font family plain state after reload");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Font size plain state after reload");
    await waitForToolbarInputValue(page, "Text color", "#111111", "Text color plain state after reload");
    await waitForToolbarInputValue(page, "Highlight color", "#fff2a8", "Highlight color plain state after reload");
  });

  await runStep(results, "empty selection style elements inheritance and boundary", async (page) => {
    // Flow 1: Reset to defaults using toolbar controls
    await resetEditor(page, "");
    await page.getByLabel("Font size").selectOption("30pt");
    await page.getByLabel("Text color").fill("#c1121f");
    await page.keyboard.insertText("Styled");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Styled font size");
    await waitForEditorHtml(page, /color:\s*(#c1121f|rgb\(193,\s*18,\s*31\))/, true, "Styled color");

    await page.keyboard.press("ArrowRight");

    await page.getByLabel("Font size").selectOption("11pt");
    await page.getByLabel("Text color").fill("#111111");

    await page.keyboard.insertText(" Ordinary");
    const html1 = await html(page);
    assertIncludes(html1, /Styled/, "Flow 1 Styled exists");
    assertIncludes(html1, /Ordinary/, "Flow 1 Ordinary exists");
    assertIncludes(html1, /font-size:\s*30pt/, "Flow 1 Styled preserves size");
    if (html1.includes("11pt") || html1.includes("#111111")) {
      throw new Error(`Flow 1: Ordinary text was contaminated with default values markup. DOM: ${html1}`);
    }
    if (/<span style="[^"]*(font-size|color)[^"]*">[^<]*Ordinary/.test(html1)) {
      throw new Error(`Flow 1: Ordinary text was contaminated with active style. DOM: ${html1}`);
    }

    // Flow 2: Clear formatting button in empty selection
    await resetEditor(page, "");
    await page.getByLabel("Font size").selectOption("30pt");
    await page.getByLabel("Text color").fill("#c1121f");
    await page.keyboard.insertText("StyledTwo");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "StyledTwo font size");
    await waitForEditorHtml(page, /color:\s*(#c1121f|rgb\(193,\s*18,\s*31\))/, true, "StyledTwo color");

    await page.keyboard.press("ArrowRight");
    await clickButton(page, "Clear formatting");
    await page.keyboard.insertText(" OrdinaryTwo");

    const html2 = await html(page);
    assertIncludes(html2, /StyledTwo/, "Flow 2 StyledTwo exists");
    assertIncludes(html2, /OrdinaryTwo/, "Flow 2 OrdinaryTwo exists");
    if (/font-size\s*:|color\s*:/.test(html2)) {
      throw new Error(`Flow 2: Clear formatting left the adjacent run or new input styled. DOM: ${html2}`);
    }
  });

  await runStep(results, "front matter toolbar edits stay isolated", async (page) => {
    await resetEditor(page, "Chapter safe body");
    await waitForStoredProjectToInclude(page, ["Chapter safe body"], "Chapter setup before front matter edit");

    await page.getByTestId("front-matter-outline-title").filter({ hasText: "Title Page" }).click();
    await page.getByLabel("Front matter editor").waitFor({ state: "visible", timeout: 5000 });
    await resetLabeledEditor(page, "Front matter editor", "Front Alpha beta");
    await selectEditorTextIn(page, "Front matter editor", "beta");
    await clickButton(page, "Bold");
    await page.getByLabel("Font size").selectOption("24pt");
    await applyToolbarLink(page, "https://front.example");

    const frontHtml = await editorHtml(page, "Front matter editor");
    assertIncludes(frontHtml, /<a[^>]+href="https:\/\/front\.example"[^>]*>[\s\S]*beta[\s\S]*<\/a>/, "Front matter linked text");
    assertIncludes(frontHtml, /<(strong|b)[\s\S]*beta[\s\S]*<\/(strong|b)>/, "Front matter bold text");
    assertIncludes(frontHtml, /font-size:\s*24pt/, "Front matter font size");
    await waitForStoredProjectToInclude(page, ["Front Alpha", "front.example", "24pt"], "Front matter stored styles");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await page.getByTestId("front-matter-outline-title").filter({ hasText: "Title Page" }).click();
    await page.getByLabel("Front matter editor").waitFor({ state: "visible", timeout: 5000 });
    await selectEditorTextIn(page, "Front matter editor", "beta");
    await waitForToolbarButtonActive(page, "Bold", true, "Front matter bold state after reload");
    await waitForToolbarSelectValue(page, "Font size", "24pt", "Front matter font size after reload");
    await waitForToolbarButtonActive(page, "Insert link", true, "Front matter link state after reload");

    await page.getByTestId("chapter-outline-title").filter({ hasText: "Chapter 1" }).click();
    await page.getByLabel("Chapter editor").waitFor({ state: "visible", timeout: 5000 });
    const chapterHtml = await html(page);
    assertIncludes(chapterHtml, "Chapter safe body", "Chapter content after front matter edit");
    if (/front\.example|Front Alpha|24pt/.test(chapterHtml)) {
      throw new Error(`Front matter content leaked into chapter editor. DOM: ${chapterHtml}`);
    }
  });

  await runStep(results, "image insertion cancels after target switch", async (page) => {
    await resetEditor(page, "Chapter image guard");
    await waitForStoredProjectToInclude(page, ["Chapter image guard"], "Chapter setup before image guard");

    await chooseQaImageAfter(
      page,
      async () => {
        await page.getByTestId("front-matter-outline-title").filter({ hasText: "Title Page" }).click();
        await page.getByLabel("Front matter editor").waitFor({ state: "visible", timeout: 5000 });
      },
      "qa-cross-target-image.png"
    );

    await page
      .getByRole("status")
      .filter({ hasText: "Image insertion canceled because the editing target changed." })
      .waitFor({ state: "visible", timeout: 5000 });
    await waitForStoredProjectToExclude(page, ["qa-cross-target-image.png", '"type":"image"'], "Canceled cross-target image insert");

    await page.getByTestId("chapter-outline-title").filter({ hasText: "Chapter 1" }).click();
    await page.getByLabel("Chapter editor").waitFor({ state: "visible", timeout: 5000 });
    const chapterHtml = await html(page);
    if (/<img[\s>]|data-asset-id="asset-/.test(chapterHtml)) {
      throw new Error(`Canceled image leaked into chapter editor. DOM: ${chapterHtml}`);
    }
  });

  await runStep(results, "image success status clears on chapter title focus", async (page) => {
    await resetEditor(page, "Chapter image status");
    await uploadQaImage(page, "qa-title-focus-image.png");
    await page.getByLabel("Chapter title").focus();

    if ((await page.getByRole("status").filter({ hasText: "Image inserted." }).count()) !== 0) {
      throw new Error("Chapter title focus left a stale image success status");
    }
    await waitForEditorHtml(page, /data-asset-id="asset-/, true, "Title focus preserved inserted image");
    await waitForStoredProjectToInclude(page, ['"type":"image"', "qa-title-focus-image.png"], "Title focus preserved image storage");
  });

  await runStep(results, "italic and first-line indent survive reload", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await clickButton(page, "Italic");
    await waitForEditorHtml(page, /<(em|i)[\s\S]*beta[\s\S]*<\/(em|i)>/, true, "Italic reload setup");
    await page.keyboard.press(`${modKey}+A`);
    await clickButton(page, "Indent");
    await waitForEditorHtml(page, /text-indent:\s*2em/, true, "First-line indent reload setup");

    await reloadAfterSetup(page, ["beta", "firstLineIndent"], "Italic and first-line indent reload setup");
    const afterReload = await html(page);
    assertIncludes(afterReload, /<(em|i)[\s\S]*beta[\s\S]*<\/(em|i)>/, "Reloaded italic");
    assertIncludes(afterReload, /text-indent:\s*2em/, "Reloaded first-line indent");
    await placeCursorAfterEditorText(page, "beta");
    await waitForToolbarButtonActive(page, "Italic", true, "Reloaded italic and indent active on beta");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Reloaded outdent enabled on indented beta");
    await placeCursorAfterEditorText(page, "gamma");
    await waitForToolbarButtonActive(page, "Italic", false, "Reloaded italic inactive on plain gamma");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Reloaded outdent stays enabled for indented paragraph");

    await resetEditor(page, "Plain paragraph");
    await placeCursorAfterEditorText(page, "Plain paragraph");
    await waitForToolbarButtonActive(page, "Italic", false, "Plain paragraph italic inactive");
    await waitForToolbarButtonDisabled(page, "Outdent", true, "Plain paragraph outdent disabled");
  });

  await runStep(results, "editor history resets after reload", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await clickButton(page, "Bold");
    await waitForEditorHtml(page, /<(strong|b)[^>]*>beta<\/(strong|b)>/, true, "Reload history setup bold");
    await waitForToolbarButtonDisabled(page, "Undo", false, "Undo enabled before reload");
    await waitForStoredProjectToInclude(page, ["beta"], "Reload history setup");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);

    await waitForEditorHtml(page, /<(strong|b)[^>]*>beta<\/(strong|b)>/, true, "Reload history preserved content");
    await waitForToolbarButtonDisabled(page, "Undo", true, "Undo disabled after reload");
    await waitForToolbarButtonDisabled(page, "Redo", true, "Redo disabled after reload");

    await page.getByLabel("Chapter editor").click();
    await page.keyboard.press(`${modKey}+Z`);
    await waitForEditorHtml(page, /<(strong|b)[^>]*>beta<\/(strong|b)>/, true, "Reload history ignored stale undo");
  });

  await runStep(results, "complex editor content survives reload", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<h2>Reload Heading</h2><p>Alpha <strong><a href="https://example.com/reload">linked bold</a></strong></p><ol><li>Parent item<ol><li>Child item</li></ol></li></ol><table><tbody><tr><td>Cell A</td><td>Cell B</td></tr></tbody></table><p>After complex content</p>'
    );
    await placeCursorAfterEditorText(page, "After complex content");
    await clickButton(page, "Insert scene break");
    await waitForEditorHtml(page, /data-type="scene-break"/, true, "Complex reload scene setup");
    await placeCursorAfterEditorText(page, "After complex content");
    await clickButton(page, "Insert ornamental break");
    await waitForEditorHtml(page, /data-type="ornamental-break"/, true, "Complex reload ornamental setup");
    await placeCursorAfterEditorText(page, "After complex content");
    await clickButton(page, "Insert poem block");
    const verse = page.locator('[data-type="verse"]').first();
    await verse.waitFor({ state: "visible", timeout: 5000 });
    await verse.click();
    await page.keyboard.insertText("Reload poem");
    await placeCursorAfterEditorText(page, "After complex content");
    await clickButton(page, "Insert written note");
    const note = page.locator('[data-type="written-note"]').first();
    await note.waitFor({ state: "visible", timeout: 5000 });
    await note.click();
    await page.keyboard.insertText("Reload note");

    await waitForStoredProjectToInclude(page, ["Reload Heading", "linked bold", "Child item", "Cell B", "Reload poem", "Reload note"], "Complex reload setup");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);

    const afterReload = await html(page);
    assertIncludes(afterReload, /<h2[^>]*>Reload Heading<\/h2>/, "Reloaded heading");
    assertIncludes(afterReload, /<a[^>]+href="https:\/\/example\.com\/reload"[^>]*>[\s\S]*linked bold[\s\S]*<\/a>/, "Reloaded styled link");
    assertIncludes(afterReload, /<ol[\s\S]*Parent item[\s\S]*<ol[\s\S]*Child item[\s\S]*<\/ol>[\s\S]*<\/ol>/, "Reloaded nested list");
    assertIncludes(afterReload, /<table[\s\S]*Cell A[\s\S]*Cell B[\s\S]*<\/table>/, "Reloaded table");
    assertIncludes(afterReload, /data-type="scene-break"/, "Reloaded scene break");
    assertIncludes(afterReload, /data-type="ornamental-break"/, "Reloaded ornamental break");
    assertIncludes(afterReload, /data-type="verse"[\s\S]*Reload poem/, "Reloaded poem block");
    assertIncludes(afterReload, /data-type="written-note"[\s\S]*Reload note/, "Reloaded written note");

    await placeCursorInFirstEditorLink(page);
    await waitForToolbarButtonActive(page, "Insert link", true, "Reloaded link toolbar state");
    await waitForToolbarButtonActive(page, "Bold", true, "Reloaded bold link toolbar state");

    await placeCursorAfterEditorText(page, "Child item");
    await waitForToolbarButtonActive(page, "Ordered list", true, "Reloaded list toolbar state");
    await waitForToolbarButtonActive(page, "Insert link", false, "Reloaded list link toolbar state");
  });

  await runStep(results, "toolbar state follows styled container content after reload", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      [
        '<table><tbody><tr><td><span style="font-family: Georgia; font-size: 18pt; color: #884422; background-color: #ddffee">Styled table cell</span></td></tr></tbody></table>',
        '<ul><li><span style="font-family: Verdana; font-size: 16pt; color: #225588; background-color: #ffeeaa">Styled list item</span></li></ul>',
        '<blockquote><span style="font-family: Courier New; font-size: 14pt; color: #663399; background-color: #dde8ff">Styled quote item</span></blockquote>',
        '<p>Plain container check</p>'
      ].join("")
    );
    await waitForStoredProjectToInclude(page, ["Styled table cell", "Styled list item", "Styled quote item"], "Styled container reload setup");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);

    await placeCursorAfterEditorText(page, "Styled table cell");
    await waitForToolbarButtonActive(page, "Insert table", true, "Styled table cell table state");
    await waitForToolbarSelectValue(page, "Font family", "Georgia", "Styled table cell font family");
    await waitForToolbarSelectValue(page, "Font size", "18pt", "Styled table cell font size");
    await waitForToolbarInputValue(page, "Text color", "#884422", "Styled table cell text color");
    await waitForToolbarInputValue(page, "Highlight color", "#ddffee", "Styled table cell highlight color");

    await placeCursorAfterEditorText(page, "Styled list item");
    await waitForToolbarButtonActive(page, "Unordered list", true, "Styled list item list state");
    await waitForToolbarSelectValue(page, "Font family", "Verdana", "Styled list item font family");
    await waitForToolbarSelectValue(page, "Font size", "16pt", "Styled list item font size");
    await waitForToolbarInputValue(page, "Text color", "#225588", "Styled list item text color");
    await waitForToolbarInputValue(page, "Highlight color", "#ffeeaa", "Styled list item highlight color");

    await placeCursorAfterEditorText(page, "Styled quote item");
    await waitForToolbarButtonActive(page, "Block quote", true, "Styled quote item blockquote state");
    await waitForToolbarSelectValue(page, "Font family", "Courier New", "Styled quote item font family");
    await waitForToolbarSelectValue(page, "Font size", "14pt", "Styled quote item font size");
    await waitForToolbarInputValue(page, "Text color", "#663399", "Styled quote item text color");
    await waitForToolbarInputValue(page, "Highlight color", "#dde8ff", "Styled quote item highlight color");
  });

  await runStep(results, "text color input", async (page) => {
    await resetEditor(page);
    await page.getByLabel("Text color").fill("#c1121f");
    assertIncludes(await html(page), /color:/, "Text color");
  });

  await runStep(results, "highlight color input", async (page) => {
    await resetEditor(page);
    await page.getByLabel("Highlight color").fill("#22cc88");
    assertIncludes(await html(page), /background-color:/, "Highlight color");
  });

  await runStep(results, "text and highlight color undo redo updates toolbar state", async (page) => {
    await resetEditor(page, "Color target plain");
    await selectEditorText(page, "Color target");
    await page.getByLabel("Text color").fill("#225588");
    await page.getByLabel("Highlight color").fill("#ffeeaa");
    await waitForEditorHtml(page, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))/, true, "Color undo setup text color");
    await waitForEditorHtml(page, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))/, true, "Color undo setup highlight");
    await placeCursorAfterEditorText(page, "Color target");
    await waitForToolbarInputValue(page, "Text color", "#225588", "Color toolbar text before undo");
    await waitForToolbarInputValue(page, "Highlight color", "#ffeeaa", "Color toolbar highlight before undo");

    await clickButton(page, "Undo");
    await placeCursorAfterEditorText(page, "Color target");
    await waitForToolbarInputValue(page, "Highlight color", "#fff2a8", "Color toolbar highlight after first undo");
    await waitForToolbarInputValue(page, "Text color", "#225588", "Color toolbar text after first undo");
    await waitForEditorHtml(page, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))/, false, "Color highlight removed after first undo");

    await clickButton(page, "Undo");
    await placeCursorAfterEditorText(page, "Color target");
    await waitForToolbarInputValue(page, "Text color", "#111111", "Color toolbar text after second undo");
    await waitForEditorHtml(page, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))/, false, "Color text removed after second undo");

    await clickButton(page, "Redo");
    await placeCursorAfterEditorText(page, "Color target");
    await waitForToolbarInputValue(page, "Text color", "#225588", "Color toolbar text after first redo");

    await clickButton(page, "Redo");
    await placeCursorAfterEditorText(page, "Color target");
    await waitForToolbarInputValue(page, "Highlight color", "#ffeeaa", "Color toolbar highlight after second redo");
    await waitForEditorHtml(page, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))/, true, "Color text restored after redo");
    await waitForEditorHtml(page, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))/, true, "Color highlight restored after redo");
  });

  await runStep(results, "text and highlight colors keep follow-up typing history separate", async (page) => {
    await resetEditor(page, "Color text");
    await selectEditorText(page, "Color");
    await page.getByLabel("Text color").fill("#225588");
    await page.getByLabel("Highlight color").fill("#ffeeaa");
    await waitForEditorHtml(page, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))[\s\S]*Color/, true, "Color follow-up text setup");
    await waitForEditorHtml(page, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))[\s\S]*Color/, true, "Color follow-up highlight setup");
    await placeCursorAfterEditorText(page, "Color");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Color tail", true, "Typed after colors");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))[\s\S]*Color/, "Color follow-up typing undo kept text color");
    assertIncludes(afterUndo, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))[\s\S]*Color/, "Color follow-up typing undo kept highlight");
    if (/tail/.test(afterUndo)) {
      throw new Error(`Color follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))[\s\S]*Color/, "Color follow-up typing redo kept text color");
    assertIncludes(afterRedo, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))[\s\S]*Color/, "Color follow-up typing redo kept highlight");
    assertIncludes(afterRedo, "Color tail", "Color follow-up typing redo restored text");
  });

  await runStep(results, "inline style controls apply across selected paragraphs", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p>First styled paragraph</p><p>Second styled paragraph</p>");
    await selectEditorTextRange(page, "First styled paragraph", "Second styled paragraph");
    await page.getByLabel("Font size").selectOption("24pt");
    await page.getByLabel("Text color").fill("#225588");
    await page.getByLabel("Highlight color").fill("#ffeeaa");

    const afterStyle = await html(page);
    const textColorPattern = String.raw`color:\s*(#225588|rgb\(34,\s*85,\s*136\))`;
    const highlightColorPattern = String.raw`background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))`;
    for (const text of ["First styled paragraph", "Second styled paragraph"]) {
      assertIncludes(
        afterStyle,
        new RegExp(`font-size:\\s*24pt[\\s\\S]*${textColorPattern}[\\s\\S]*${highlightColorPattern}[\\s\\S]*${text}`),
        `Inline style controls applied to ${text}`
      );
    }
  });

  await runStep(results, "align center button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Align center");
    assertIncludes(await html(page), /text-align:\s*center/, "Align center");
  });

  await runStep(results, "align left and right buttons", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Align center");
    await waitForEditorHtml(page, /text-align:\s*center/, true, "Align center setup");
    await clickButton(page, "Align right");
    await waitForEditorHtml(page, /text-align:\s*right/, true, "Align right");
    await clickButton(page, "Align left");
    const afterLeft = await html(page);
    if (/text-align:\s*(center|right)/.test(afterLeft)) {
      throw new Error(`Align left did not clear previous alignment. DOM: ${afterLeft}`);
    }
  });

  await runStep(results, "alignment button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard align paragraph");
    await clickButton(page, "Align center");
    await waitForEditorHtml(page, /text-align:\s*center/, true, "Align center button keyboard setup");

    const alignCenterButton = page.getByRole("button", { name: "Align center", exact: true });
    await alignCenterButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /text-align:\s*center/, false, "Align center button keyboard undo removed alignment");
    await waitForEditorHtml(page, "Keyboard align paragraph", true, "Align center button keyboard undo preserved text");

    await alignCenterButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /text-align:\s*center/, true, "Align center button keyboard redo restored alignment");
    await waitForEditorHtml(page, "Keyboard align paragraph", true, "Align center button keyboard redo preserved text");

    await clickButton(page, "Align right");
    await waitForEditorHtml(page, /text-align:\s*right/, true, "Align left button keyboard setup right aligned");
    const alignLeftButton = page.getByRole("button", { name: "Align left", exact: true });
    await alignLeftButton.focus();
    await page.keyboard.press("Enter");
    await waitForEditorHtml(page, /text-align:\s*(center|right)/, false, "Align left button keyboard setup cleared alignment");

    await alignLeftButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /text-align:\s*right/, true, "Align left button keyboard undo restored right alignment");

    await alignLeftButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /text-align:\s*(center|right)/, false, "Align left button keyboard redo cleared alignment again");
  });

  await runStep(results, "alignment keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Aligned body");
    await selectEditorText(page, "Aligned");
    await clickButton(page, "Align center");
    await waitForEditorHtml(page, /text-align:\s*center[\s\S]*Aligned/, true, "Alignment follow-up setup");
    await placeCursorAfterEditorText(page, "Aligned");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Aligned tail body", true, "Typed after alignment");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /text-align:\s*center[\s\S]*Aligned/, "Alignment follow-up typing undo kept alignment");
    if (/tail/.test(afterUndo)) {
      throw new Error(`Alignment follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /text-align:\s*center[\s\S]*Aligned/, "Alignment follow-up typing redo kept alignment");
    assertIncludes(afterRedo, "Aligned tail body", "Alignment follow-up typing redo restored text");
  });

  await runStep(results, "line spacing select", async (page) => {
    await resetEditor(page);
    await page.getByLabel("Line spacing").selectOption("1.75");
    assertIncludes(await html(page), /line-height:\s*1.75/, "Line spacing");
  });

  await runStep(results, "line spacing select focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Select Focus Spacing");
    await page.getByLabel("Line spacing").selectOption("1.75");
    await waitForEditorHtml(page, /line-height:\s*1.75/, true, "Line spacing select focus setup");

    const lineSpacingSelect = page.getByLabel("Line spacing");
    await lineSpacingSelect.focus();
    const selectHasFocus = await lineSpacingSelect.evaluate((select) => document.activeElement === select);
    if (!selectHasFocus) {
      throw new Error("Line spacing select did not receive focus for keyboard Undo/Redo coverage");
    }

    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /line-height:\s*1.75/, false, "Line spacing select focus keyboard undo");
    await placeCursorAfterEditorText(page, "Select Focus Spacing");
    await waitForToolbarSelectValue(page, "Line spacing", "1.5", "Line spacing select state after keyboard undo");

    await lineSpacingSelect.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /line-height:\s*1.75/, true, "Line spacing select focus keyboard redo");
    await placeCursorAfterEditorText(page, "Select Focus Spacing");
    await waitForToolbarSelectValue(page, "Line spacing", "1.75", "Line spacing select state after keyboard redo");
  });

  await runStep(results, "line spacing keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Spaced text");
    await selectEditorText(page, "Spaced");
    await page.getByLabel("Line spacing").selectOption("1.75");
    await waitForEditorHtml(page, /line-height:\s*1.75[\s\S]*Spaced/, true, "Line spacing follow-up setup");
    await placeCursorAfterEditorText(page, "Spaced");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Spaced tail", true, "Typed after line spacing");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /line-height:\s*1.75[\s\S]*Spaced/, "Line spacing follow-up typing undo kept line spacing");
    if (/tail/.test(afterUndo)) {
      throw new Error(`Line spacing follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /line-height:\s*1.75[\s\S]*Spaced/, "Line spacing follow-up typing redo kept line spacing");
    assertIncludes(afterRedo, "Spaced tail", "Line spacing follow-up typing redo restored text");
  });

  await runStep(results, "alignment and line spacing apply across selected paragraphs", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p>Align first paragraph</p><p>Align second paragraph</p>");
    await reloadAfterSetup(page, ["Align first paragraph", "Align second paragraph"], "Alignment and line spacing history setup");
    await selectEditorTextRange(page, "Align first", "paragraph");
    await clickButton(page, "Align right");
    await page.getByLabel("Line spacing").selectOption("2");

    let afterApply = await html(page);
    for (const text of ["Align first paragraph", "Align second paragraph"]) {
      const pattern = new RegExp(`<p[^>]*style="[^"]*text-align:\\s*right[^"]*line-height:\\s*2[^"]*"[^>]*>${text}</p>`);
      assertIncludes(afterApply, pattern, `Alignment and line spacing applied to ${text}`);
    }

    await clickButton(page, "Undo");
    afterApply = await html(page);
    for (const text of ["Align first paragraph", "Align second paragraph"]) {
      const pattern = new RegExp(`<p[^>]*style="[^"]*text-align:\\s*right[^"]*"[^>]*>${text}</p>`);
      assertIncludes(afterApply, pattern, `Undo line spacing kept alignment for ${text}`);
    }
    if (/line-height\s*:\s*2/.test(afterApply)) {
      throw new Error(`Undo line spacing left line-height. DOM: ${afterApply}`);
    }

    await clickButton(page, "Undo");
    afterApply = await html(page);
    for (const text of ["Align first paragraph", "Align second paragraph"]) {
      assertIncludes(afterApply, new RegExp(`<p[^>]*>${text}</p>`), `Undo alignment kept text for ${text}`);
    }
    if (/text-align\s*:\s*right|line-height\s*:\s*2/.test(afterApply)) {
      throw new Error(`Undo alignment left paragraph formatting. DOM: ${afterApply}`);
    }

    await clickButton(page, "Redo");
    afterApply = await html(page);
    for (const text of ["Align first paragraph", "Align second paragraph"]) {
      const pattern = new RegExp(`<p[^>]*style="[^"]*text-align:\\s*right[^"]*"[^>]*>${text}</p>`);
      assertIncludes(afterApply, pattern, `Redo alignment restored for ${text}`);
    }

    await clickButton(page, "Redo");
    afterApply = await html(page);
    for (const text of ["Align first paragraph", "Align second paragraph"]) {
      const pattern = new RegExp(`<p[^>]*style="[^"]*text-align:\\s*right[^"]*line-height:\\s*2[^"]*"[^>]*>${text}</p>`);
      assertIncludes(afterApply, pattern, `Redo line spacing restored for ${text}`);
    }

    await waitForStoredProjectToInclude(page, ["Align first paragraph", "Align second paragraph", "textAlign\":\"right", "lineHeight\":\"2"], "Alignment and line spacing reload setup");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    afterApply = await html(page);
    for (const text of ["Align first paragraph", "Align second paragraph"]) {
      const pattern = new RegExp(`<p[^>]*style="[^"]*text-align:\\s*right[^"]*line-height:\\s*2[^"]*"[^>]*>${text}</p>`);
      assertIncludes(afterApply, pattern, `Reloaded alignment and line spacing for ${text}`);
    }
  });

  await runStep(results, "first-line indent buttons", async (page) => {
    await resetEditor(page);
    await waitForToolbarButtonDisabled(page, "Outdent", true, "Outdent starts disabled on unindented paragraph");
    await clickButton(page, "Indent");
    assertIncludes(await html(page), /text-indent:\s*2em/, "Indent");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Outdent enabled after indent");
    await clickButton(page, "Outdent");
    const afterOutdent = await html(page);
    if (/text-indent:\s*2em/.test(afterOutdent)) {
      throw new Error(`Outdent did not remove first-line indent. DOM: ${afterOutdent}`);
    }
    await waitForToolbarButtonDisabled(page, "Outdent", true, "Outdent disabled after removing indent");

    for (let index = 0; index < 4; index += 1) {
      await clickButton(page, "Indent");
    }
    await waitForEditorHtml(page, /text-indent:\s*8em/, true, "Indent upper bound");
    await waitForToolbarButtonDisabled(page, "Indent", true, "Indent disabled at upper bound");
  });

  await runStep(results, "first-line indent button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard indent paragraph");
    await clickButton(page, "Indent");
    await waitForEditorHtml(page, /text-indent:\s*2em/, true, "Indent button keyboard setup");

    const indentButton = page.getByRole("button", { name: "Indent", exact: true });
    await indentButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /text-indent:\s*2em/, false, "Indent button keyboard undo removed indent");
    await waitForEditorHtml(page, "Keyboard indent paragraph", true, "Indent button keyboard undo preserved text");
    await placeCursorAfterEditorText(page, "Keyboard indent paragraph");
    await waitForToolbarButtonDisabled(page, "Outdent", true, "Outdent disabled after indent keyboard undo");

    await indentButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /text-indent:\s*2em/, true, "Indent button keyboard redo restored indent");
    await waitForEditorHtml(page, "Keyboard indent paragraph", true, "Indent button keyboard redo preserved text");
    await placeCursorAfterEditorText(page, "Keyboard indent paragraph");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Outdent enabled after indent keyboard redo");

    await clickButton(page, "Indent");
    await waitForEditorHtml(page, /text-indent:\s*4em/, true, "Outdent button keyboard setup doubled indent");
    const outdentButton = page.getByRole("button", { name: "Outdent", exact: true });
    await outdentButton.focus();
    await page.keyboard.press("Enter");
    await waitForEditorHtml(page, /text-indent:\s*2em/, true, "Outdent button keyboard setup decreased indent");

    await outdentButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /text-indent:\s*4em/, true, "Outdent button keyboard undo restored indent");

    await outdentButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /text-indent:\s*2em/, true, "Outdent button keyboard redo decreased indent again");
    await waitForEditorHtml(page, /text-indent:\s*4em/, false, "Outdent button keyboard redo removed restored indent");
  });

  await runStep(results, "first-line indent keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Indented body");
    await selectEditorText(page, "Indented");
    await clickButton(page, "Indent");
    await waitForEditorHtml(page, /text-indent:\s*2em[\s\S]*Indented/, true, "First-line indent follow-up setup");
    await placeCursorAfterEditorText(page, "Indented");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Indented tail body", true, "Typed after first-line indent");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /text-indent:\s*2em[\s\S]*Indented/, "First-line indent follow-up typing undo kept indent");
    if (/tail/.test(afterUndo)) {
      throw new Error(`First-line indent follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /text-indent:\s*2em[\s\S]*Indented/, "First-line indent follow-up typing redo kept indent");
    assertIncludes(afterRedo, "Indented tail body", "First-line indent follow-up typing redo restored text");
  });

  await runStep(results, "first-line indent state follows mixed selected paragraphs", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, '<p style="text-indent: 8em">Max paragraph</p><p style="text-indent: 6em">Almost max paragraph</p>');
    await reloadAfterSetup(page, ["Max paragraph", "Almost max paragraph"], "Mixed first-line indent state setup");
    await selectEditorTextRange(page, "Max", "paragraph");

    await waitForToolbarButtonDisabled(page, "Indent", false, "Mixed first-line indent enabled before cap");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Mixed first-line outdent enabled before cap");

    await clickButton(page, "Indent");
    const afterIndent = await html(page);
    assertIncludes(afterIndent, /<p[^>]*style="[^"]*text-indent:\s*8em[^"]*"[^>]*>Max paragraph<\/p>/, "Mixed first paragraph stayed capped");
    assertIncludes(afterIndent, /<p[^>]*style="[^"]*text-indent:\s*8em[^"]*"[^>]*>Almost max paragraph<\/p>/, "Mixed second paragraph reached cap");
    await waitForToolbarButtonDisabled(page, "Indent", true, "Mixed first-line indent disabled after cap");
    await waitForToolbarButtonDisabled(page, "Outdent", false, "Mixed first-line outdent stays enabled after cap");
  });

  await runStep(results, "first-line indent applies across selected paragraphs", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p>First paragraph</p><p>Second paragraph</p>");
    await reloadAfterSetup(page, ["First paragraph", "Second paragraph"], "First-line indent history setup");
    await selectEditorTextRange(page, "First", "paragraph");
    await clickButton(page, "Indent");
    let afterIndent = await html(page);
    if (!/<p[^>]*style="[^"]*text-indent:\s*2em[^"]*"[^>]*>First paragraph<\/p>/.test(afterIndent)) {
      throw new Error(`First paragraph was not indented. DOM: ${afterIndent}`);
    }
    if (!/<p[^>]*style="[^"]*text-indent:\s*2em[^"]*"[^>]*>Second paragraph<\/p>/.test(afterIndent)) {
      throw new Error(`Second paragraph was not indented. DOM: ${afterIndent}`);
    }

    await page.getByLabel("Line spacing").selectOption("2");
    afterIndent = await html(page);
    for (const text of ["First paragraph", "Second paragraph"]) {
      const pattern = new RegExp(
        `<p(?=[^>]*style="[^"]*text-indent:\\s*2em)(?=[^>]*style="[^"]*line-height:\\s*2)[^>]*>${text}</p>`,
      );
      assertIncludes(afterIndent, pattern, `First-line indent plus line spacing applied to ${text}`);
    }

    await clickButton(page, "Undo");
    afterIndent = await html(page);
    for (const text of ["First paragraph", "Second paragraph"]) {
      const pattern = new RegExp(`<p[^>]*style="[^"]*text-indent:\\s*2em[^"]*"[^>]*>${text}</p>`);
      assertIncludes(afterIndent, pattern, `Undo line spacing kept first-line indent for ${text}`);
    }
    if (/line-height\s*:\s*2/.test(afterIndent)) {
      throw new Error(`Undo line spacing left line-height on indented paragraphs. DOM: ${afterIndent}`);
    }

    await clickButton(page, "Redo");
    afterIndent = await html(page);
    for (const text of ["First paragraph", "Second paragraph"]) {
      const pattern = new RegExp(
        `<p(?=[^>]*style="[^"]*text-indent:\\s*2em)(?=[^>]*style="[^"]*line-height:\\s*2)[^>]*>${text}</p>`,
      );
      assertIncludes(afterIndent, pattern, `Redo line spacing restored first-line indent paragraph for ${text}`);
    }

    await clickButton(page, "Undo");
    await clickButton(page, "Outdent");
    afterIndent = await html(page);
    if (/text-indent:\s*2em/.test(afterIndent)) {
      throw new Error(`Multi-paragraph outdent left first-line indent. DOM: ${afterIndent}`);
    }
  });

  await runStep(results, "list indent and outdent buttons", async (page) => {
    for (const [listTag, label] of [
      ["ol", "Ordered list"],
      ["ul", "Unordered list"]
    ]) {
      await resetEditor(page);
      await pasteHtmlIntoEditor(page, `<${listTag}><li>Parent item</li><li>Child item</li></${listTag}>`);
      assertIncludes(await html(page), new RegExp(`<${listTag}[\\s>]`), `${label} setup`);
      await reloadAfterSetup(page, ["Parent item", "Child item"], `${label} setup`);

      assertListNesting(await editorListState(page, "Child item", listTag), 1, `${label} before indent`);
      await clickEditorText(page, "Parent item");
      await waitForToolbarButtonDisabled(page, "Indent", true, `${label} first item indent disabled`);
      await clickEditorText(page, "Child item");
      await waitForToolbarButtonDisabled(page, "Indent", false, `${label} child item indent enabled`);
      await clickButton(page, "Indent");
      const afterIndent = await editorListState(page, "Child item", listTag);
      assertIncludes(afterIndent.html, new RegExp(`<${listTag}[\\s\\S]*<${listTag}[\\s>]`), `${label} indent`);
      assertListNesting(afterIndent, 2, `${label} indent`);
      await waitForToolbarButtonDisabled(page, "Outdent", false, `${label} nested item outdent enabled`);

      await clickButton(page, "Undo");
      assertListNesting(await editorListState(page, "Child item", listTag), 1, `${label} indent undo`);

      await clickButton(page, "Redo");
      assertListNesting(await editorListState(page, "Child item", listTag), 2, `${label} indent redo`);

      await clickEditorText(page, "Child item");
      await clickButton(page, "Outdent");
      assertListNesting(await editorListState(page, "Child item", listTag), 1, `${label} outdent`);

      await clickButton(page, "Undo");
      assertListNesting(await editorListState(page, "Child item", listTag), 2, `${label} outdent undo`);

      await clickButton(page, "Redo");
      assertListNesting(await editorListState(page, "Child item", listTag), 1, `${label} outdent redo`);
    }
  });

  await runStep(results, "list keyboard tab and shift tab", async (page) => {
    for (const [listTag, label] of [
      ["ol", "Ordered list"],
      ["ul", "Unordered list"]
    ]) {
      await resetEditor(page);
      await pasteHtmlIntoEditor(page, `<${listTag}><li>Parent item</li><li>Child item</li></${listTag}>`);
      await reloadAfterSetup(page, ["Parent item", "Child item"], `${label} keyboard setup`);
      assertListNesting(await editorListState(page, "Child item", listTag), 1, `${label} keyboard before tab`);

      await clickEditorText(page, "Child item");
      await page.keyboard.press("Tab");
      assertListNesting(await editorListState(page, "Child item", listTag), 2, `${label} keyboard Tab`);

      await clickButton(page, "Undo");
      assertListNesting(await editorListState(page, "Child item", listTag), 1, `${label} keyboard Tab undo`);

      await clickButton(page, "Redo");
      assertListNesting(await editorListState(page, "Child item", listTag), 2, `${label} keyboard Tab redo`);

      await clickEditorText(page, "Child item");
      await page.keyboard.press("Shift+Tab");
      assertListNesting(await editorListState(page, "Child item", listTag), 1, `${label} keyboard Shift+Tab`);

      await clickButton(page, "Undo");
      assertListNesting(await editorListState(page, "Child item", listTag), 2, `${label} keyboard Shift+Tab undo`);

      await clickButton(page, "Redo");
      assertListNesting(await editorListState(page, "Child item", listTag), 1, `${label} keyboard Shift+Tab redo`);
    }
  });

  await runStep(results, "list keyboard enter creates sibling and exits", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<ul><li>First item</li></ul>");

    await placeCursorAfterEditorText(page, "First item");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("Second item");
    assertListNesting(await editorListState(page, "Second item", "ul"), 1, "Enter sibling item");

    await placeCursorAfterEditorText(page, "Second item");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("After list");

    const afterExit = await editorTextState(page, "After list");
    if (afterExit.insideListItem) {
      throw new Error(`Enter on an empty list item did not exit the list. DOM: ${afterExit.html}`);
    }
    assertIncludes(afterExit.html, /<ul[\s\S]*First item[\s\S]*Second item[\s\S]*<\/ul>[\s\S]*<p[^>]*>After list<\/p>/, "Enter exits list");
  });

  await runStep(results, "list buttons create type reload and exit", async (page) => {
    for (const options of [
      {
        listTag: "ol",
        buttonName: "Ordered list",
        label: "Ordered list button flow",
        firstItem: "Ordered button item one",
        secondItem: "Ordered button item two",
        afterText: "After ordered button list"
      },
      {
        listTag: "ul",
        buttonName: "Unordered list",
        label: "Unordered list button flow",
        firstItem: "Unordered button item one",
        secondItem: "Unordered button item two",
        afterText: "After unordered button list"
      }
    ]) {
      await assertTypedListButtonFlow(page, options);
    }
  });

  await runStep(results, "list buttons keep follow-up typing history separate", async (page) => {
    await resetEditor(page, "");
    await clickButton(page, "Ordered list");
    await page.keyboard.insertText("First typed item");
    assertListNesting(await editorListState(page, "First typed item", "ol"), 1, "Ordered list typed item before undo");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /<ol[\s\S]*<\/ol>/, "Ordered list follow-up typing undo kept list");
    if (/First typed item/.test(afterUndo)) {
      throw new Error(`Ordered list follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    assertListNesting(await editorListState(page, "First typed item", "ol"), 1, "Ordered list typed item after redo");
  });

  await runStep(results, "ordered list button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Ordered list");
    assertIncludes(await html(page), /<ol[\s>]/, "Ordered list");
  });

  await runStep(results, "ordered list button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard ordered item");
    await clickButton(page, "Ordered list");
    await waitForEditorHtml(page, /<ol[\s>]/, true, "Ordered list button keyboard setup");

    const orderedListButton = page.getByRole("button", { name: "Ordered list", exact: true });
    await orderedListButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<ol[\s>]/, false, "Ordered list button keyboard undo");
    await waitForEditorHtml(page, "Keyboard ordered item", true, "Ordered list button keyboard undo preserved text");

    await orderedListButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<ol[\s>]/, true, "Ordered list button keyboard redo");
    await waitForEditorHtml(page, "Keyboard ordered item", true, "Ordered list button keyboard redo preserved text");
  });

  await runStep(results, "unordered list button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Unordered list");
    assertIncludes(await html(page), /<ul[\s>]/, "Unordered list");
  });

  await runStep(results, "unordered list button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard unordered item");
    await clickButton(page, "Unordered list");
    await waitForEditorHtml(page, /<ul[\s>]/, true, "Unordered list button keyboard setup");

    const unorderedListButton = page.getByRole("button", { name: "Unordered list", exact: true });
    await unorderedListButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<ul[\s>]/, false, "Unordered list button keyboard undo");
    await waitForEditorHtml(page, "Keyboard unordered item", true, "Unordered list button keyboard undo preserved text");

    await unorderedListButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<ul[\s>]/, true, "Unordered list button keyboard redo");
    await waitForEditorHtml(page, "Keyboard unordered item", true, "Unordered list button keyboard redo preserved text");
  });

  await runStep(results, "blockquote button", async (page) => {
    await resetEditor(page, "Quoted toolbar line");
    await clickButton(page, "Block quote");
    await waitForEditorHtml(page, /<blockquote[\s>]/, true, "Block quote");
    await waitForToolbarButtonActive(page, "Block quote", true, "Block quote active after apply");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<blockquote[\s>]/, false, "Block quote undo");
    await waitForToolbarButtonActive(page, "Block quote", false, "Block quote inactive after undo");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<blockquote[\s>]/, true, "Block quote redo");
    await waitForStoredProjectToInclude(page, ['"type":"blockquote"', "Quoted toolbar line"], "Block quote reload setup");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await waitForEditorHtml(page, /<blockquote[\s>]/, true, "Block quote reload");
    await placeCursorAfterEditorText(page, "Quoted toolbar line");
    await waitForToolbarButtonActive(page, "Block quote", true, "Block quote active after reload");

    await clickButton(page, "Block quote");
    await waitForEditorHtml(page, /<blockquote[\s>]/, false, "Block quote toggle off");
    await waitForToolbarButtonActive(page, "Block quote", false, "Block quote inactive after toggle off");
    await waitForStoredProjectToExclude(page, ['"type":"blockquote"'], "Block quote toggle off");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await waitForEditorHtml(page, /<blockquote[\s>]/, false, "Block quote toggle off reload");
  });

  await runStep(results, "blockquote button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Keyboard quote line");
    await clickButton(page, "Block quote");
    await waitForEditorHtml(page, /<blockquote[\s>]/, true, "Block quote button keyboard setup");

    const blockQuoteButton = page.getByRole("button", { name: "Block quote", exact: true });
    await blockQuoteButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<blockquote[\s>]/, false, "Block quote button keyboard undo");
    await waitForEditorHtml(page, "Keyboard quote line", true, "Block quote button keyboard undo preserved text");

    await blockQuoteButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<blockquote[\s>]/, true, "Block quote button keyboard redo");
    await waitForEditorHtml(page, "Keyboard quote line", true, "Block quote button keyboard redo preserved text");
  });

  await runStep(results, "blockquote keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "");
    await clickButton(page, "Block quote");
    await page.keyboard.insertText("Quoted follow-up");
    await waitForEditorHtml(page, /<blockquote[\s\S]*Quoted follow-up[\s\S]*<\/blockquote>/, true, "Block quote follow-up setup");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /<blockquote[\s\S]*<\/blockquote>/, "Block quote follow-up typing undo kept quote");
    if (/Quoted follow-up/.test(afterUndo)) {
      throw new Error(`Block quote follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<blockquote[\s\S]*Quoted follow-up[\s\S]*<\/blockquote>/, true, "Block quote follow-up redo");
  });

  await runStep(results, "blockquote keyboard exit and reload", async (page) => {
    await resetEditor(page, "Quoted exit line");
    await clickButton(page, "Block quote");
    await waitForEditorHtml(page, /<blockquote[\s>]/, true, "Block quote exit setup");

    await placeCursorAfterEditorText(page, "Quoted exit line");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("After quote");

    const afterExit = await html(page);
    assertIncludes(afterExit, /<blockquote[\s\S]*Quoted exit line[\s\S]*<\/blockquote>[\s\S]*<p[^>]*>After quote<\/p>/, "Block quote keyboard exit");
    await placeCursorAfterEditorText(page, "After quote");
    await waitForToolbarButtonActive(page, "Block quote", false, "Block quote inactive after keyboard exit");
    await waitForStoredProjectToInclude(page, ['"type":"blockquote"', "After quote"], "Block quote keyboard exit reload setup");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    assertIncludes(afterReload, /<blockquote[\s\S]*Quoted exit line[\s\S]*<\/blockquote>[\s\S]*<p[^>]*>After quote<\/p>/, "Block quote keyboard exit reload");
  });

  await runStep(results, "divider button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Divider");
    assertIncludes(await html(page), /<hr[\s>]/, "Divider");
  });

  await runStep(results, "divider button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before divider After divider");
    await placeCursorAfterEditorText(page, "Before divider");
    await clickButton(page, "Divider");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Divider keyboard undo setup");

    const dividerButton = page.getByRole("button", { name: "Divider", exact: true });
    await dividerButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<hr[\s>]/, false, "Divider keyboard undo removed block");
    await waitForEditorHtml(page, "Before divider After divider", true, "Divider keyboard undo preserved text");

    await dividerButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Divider keyboard redo restored block");
    await waitForEditorHtml(page, "Before divider", true, "Divider keyboard redo preserved before text");
    await waitForEditorHtml(page, "After divider", true, "Divider keyboard redo preserved after text");
  });

  await runStep(results, "divider selection and delete", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Divider");
    const rule = page.locator("hr");
    await rule.waitFor({ state: "visible", timeout: 5000 });
    await rule.click();
    await page.keyboard.press("Delete");
    const afterDelete = await html(page);
    if (/<hr[\s>]/.test(afterDelete)) {
      throw new Error(`Divider stayed after click + Delete. DOM: ${afterDelete}`);
    }
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Undo restored immediately deleted divider");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<hr[\s>]/, false, "Redo immediately deleted divider");
  });

  await runStep(results, "divider reload and backspace delete", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Divider");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Divider reload setup");
    await reloadAfterSetup(page, ['"type":"divider"'], "Divider reload setup");
    const rule = page.locator("hr");
    await rule.waitFor({ state: "visible", timeout: 5000 });
    await rule.click();
    await page.keyboard.press("Backspace");
    const afterBackspace = await html(page);
    if (/<hr[\s>]/.test(afterBackspace)) {
      throw new Error(`Divider stayed after reload + Backspace. DOM: ${afterBackspace}`);
    }
    await waitForStoredProjectToExclude(page, ['"type":"divider"'], "Backspace deleted divider");
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Undo restored backspace-deleted divider");
    await waitForStoredProjectToInclude(page, ['"type":"divider"'], "Undo restored backspace-deleted divider storage");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<hr[\s>]/, false, "Redo backspace-deleted divider");
    await waitForStoredProjectToExclude(page, ['"type":"divider"'], "Redo backspace-deleted divider storage");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (/<hr[\s>]/.test(afterReload)) {
      throw new Error(`Backspace-deleted divider returned after reload. DOM: ${afterReload}`);
    }
  });

  await runStep(results, "divider reload and delete", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Divider");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Divider reload delete setup");
    await reloadAfterSetup(page, ['"type":"divider"'], "Divider reload delete setup");
    const rule = page.locator("hr");
    await rule.waitFor({ state: "visible", timeout: 5000 });
    await rule.click();
    await page.keyboard.press("Delete");
    const afterDelete = await html(page);
    if (/<hr[\s>]/.test(afterDelete)) {
      throw new Error(`Divider stayed after reload + Delete. DOM: ${afterDelete}`);
    }
    await waitForStoredProjectToExclude(page, ['"type":"divider"'], "Delete removed divider");
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Undo restored Delete-removed divider");
    await waitForStoredProjectToInclude(page, ['"type":"divider"'], "Undo restored Delete-removed divider storage");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<hr[\s>]/, false, "Redo Delete-removed divider");
    await waitForStoredProjectToExclude(page, ['"type":"divider"'], "Redo Delete-removed divider storage");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (/<hr[\s>]/.test(afterReload)) {
      throw new Error(`Delete-removed divider returned after reload. DOM: ${afterReload}`);
    }
  });

  await runStep(results, "divider adjacent cursor deletion", async (page) => {
    await resetEditor(page, "Before After");
    await placeCursorAfterEditorText(page, "Before");
    await clickButton(page, "Divider");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Divider adjacent delete setup");
    await placeCursorAfterEditorText(page, "Before");
    await page.keyboard.press("Delete");
    let afterDelete = await html(page);
    if (/<hr[\s>]/.test(afterDelete) || !afterDelete.includes("Before") || !afterDelete.includes("After")) {
      throw new Error(`Divider adjacent Delete failed. DOM: ${afterDelete}`);
    }

    await resetEditor(page, "Before After");
    await placeCursorAfterEditorText(page, "Before");
    await clickButton(page, "Divider");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Divider adjacent backspace setup");
    await clickEditorText(page, "After");
    await page.keyboard.press("Home");
    await page.keyboard.press("Backspace");
    afterDelete = await html(page);
    if (/<hr[\s>]/.test(afterDelete) || !afterDelete.includes("Before") || !afterDelete.includes("After")) {
      throw new Error(`Divider adjacent Backspace failed. DOM: ${afterDelete}`);
    }
  });

  await runStep(results, "divider keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Before After");
    await placeCursorAfterEditorText(page, "Before");
    await clickButton(page, "Divider");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Divider before follow-up typing");

    await placeCursorAfterEditorText(page, "After");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, /After tail/, true, "Typed after divider");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /After tail/, false, "Undo typed text after divider");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Undo typed text kept divider");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /After tail/, true, "Redo typed text after divider");
    await waitForEditorHtml(page, /<hr[\s>]/, true, "Redo typed text kept divider");
  });

  await runStep(results, "page break button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Page break");
    assertIncludes(await html(page), /data-type="page-break"/, "Page break");
  });

  await runStep(results, "page break button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before page break After page break");
    await placeCursorAfterEditorText(page, "Before page break");
    await clickButton(page, "Page break");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Page break keyboard undo setup");

    const pageBreakButton = page.getByRole("button", { name: "Page break", exact: true });
    await pageBreakButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /data-type="page-break"/, false, "Page break keyboard undo removed block");
    await waitForEditorHtml(page, "Before page break After page break", true, "Page break keyboard undo preserved text");

    await pageBreakButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Page break keyboard redo restored block");
    await waitForEditorHtml(page, "Before page break", true, "Page break keyboard redo preserved before text");
    await waitForEditorHtml(page, "After page break", true, "Page break keyboard redo preserved after text");
  });

  await runStep(results, "page break selection and delete", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Page break");
    const pageBreak = page.locator('[data-type="page-break"]');
    await pageBreak.waitFor({ state: "visible", timeout: 5000 });
    await pageBreak.click();
    await page.keyboard.press("Delete");
    const afterDelete = await html(page);
    if (/data-type="page-break"/.test(afterDelete)) {
      throw new Error(`Page break stayed after click + Delete. DOM: ${afterDelete}`);
    }
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Undo restored immediately deleted page break");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /data-type="page-break"/, false, "Redo immediately deleted page break");
  });

  await runStep(results, "page break reload and backspace delete", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Page break");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Page break reload setup");
    await reloadAfterSetup(page, ['"type":"page-break"'], "Page break reload setup");
    const pageBreak = page.locator('[data-type="page-break"]');
    await pageBreak.waitFor({ state: "visible", timeout: 5000 });
    await pageBreak.click();
    await page.keyboard.press("Backspace");
    const afterBackspace = await html(page);
    if (/data-type="page-break"/.test(afterBackspace)) {
      throw new Error(`Page break stayed after reload + Backspace. DOM: ${afterBackspace}`);
    }
    await waitForStoredProjectToExclude(page, ['"type":"page-break"'], "Backspace deleted page break");
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Undo restored backspace-deleted page break");
    await waitForStoredProjectToInclude(page, ['"type":"page-break"'], "Undo restored backspace-deleted page break storage");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /data-type="page-break"/, false, "Redo backspace-deleted page break");
    await waitForStoredProjectToExclude(page, ['"type":"page-break"'], "Redo backspace-deleted page break storage");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (/data-type="page-break"/.test(afterReload)) {
      throw new Error(`Backspace-deleted page break returned after reload. DOM: ${afterReload}`);
    }
  });

  await runStep(results, "page break reload and delete", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Page break");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Page break reload delete setup");
    await reloadAfterSetup(page, ['"type":"page-break"'], "Page break reload delete setup");
    const pageBreak = page.locator('[data-type="page-break"]');
    await pageBreak.waitFor({ state: "visible", timeout: 5000 });
    await pageBreak.click();
    await page.keyboard.press("Delete");
    const afterDelete = await html(page);
    if (/data-type="page-break"/.test(afterDelete)) {
      throw new Error(`Page break stayed after reload + Delete. DOM: ${afterDelete}`);
    }
    await waitForStoredProjectToExclude(page, ['"type":"page-break"'], "Delete removed page break");
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Undo restored Delete-removed page break");
    await waitForStoredProjectToInclude(page, ['"type":"page-break"'], "Undo restored Delete-removed page break storage");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /data-type="page-break"/, false, "Redo Delete-removed page break");
    await waitForStoredProjectToExclude(page, ['"type":"page-break"'], "Redo Delete-removed page break storage");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (/data-type="page-break"/.test(afterReload)) {
      throw new Error(`Delete-removed page break returned after reload. DOM: ${afterReload}`);
    }
  });

  await runStep(results, "page break adjacent cursor deletion", async (page) => {
    await resetEditor(page, "Before After");
    await placeCursorAfterEditorText(page, "Before");
    await clickButton(page, "Page break");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Page break adjacent delete setup");
    await placeCursorAfterEditorText(page, "Before");
    await page.keyboard.press("Delete");
    let afterDelete = await html(page);
    if (/data-type="page-break"/.test(afterDelete) || !afterDelete.includes("Before") || !afterDelete.includes("After")) {
      throw new Error(`Page break adjacent Delete failed. DOM: ${afterDelete}`);
    }

    await resetEditor(page, "Before After");
    await placeCursorAfterEditorText(page, "Before");
    await clickButton(page, "Page break");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Page break adjacent backspace setup");
    await clickEditorText(page, "After");
    await page.keyboard.press("Home");
    await page.keyboard.press("Backspace");
    afterDelete = await html(page);
    if (/data-type="page-break"/.test(afterDelete) || !afterDelete.includes("Before") || !afterDelete.includes("After")) {
      throw new Error(`Page break adjacent Backspace failed. DOM: ${afterDelete}`);
    }
  });

  await runStep(results, "page break keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Before After");
    await placeCursorAfterEditorText(page, "Before");
    await clickButton(page, "Page break");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Page break before follow-up typing");

    await placeCursorAfterEditorText(page, "After");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, /After tail/, true, "Typed after page break");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /After tail/, false, "Undo typed text after page break");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Undo typed text kept page break");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /After tail/, true, "Redo typed text after page break");
    await waitForEditorHtml(page, /data-type="page-break"/, true, "Redo typed text kept page break");
  });

  await runStep(results, "insert table button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Insert table");
    assertIncludes(await html(page), /<table[\s>]/, "Insert table");
    await clickButton(page, "Toggle header row");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table th').length > 0);
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Undo immediate table header kept inserted table");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table th').length === 0);
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Redo immediate table header kept inserted table");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table th').length > 0);
  });

  await runStep(results, "insert table button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before table After table");
    await placeCursorAfterEditorText(page, "Before table");
    await clickButton(page, "Insert table");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Insert table keyboard undo setup");

    const insertTableButton = page.getByRole("button", { name: "Insert table", exact: true });
    await insertTableButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Insert table keyboard undo removed table");
    await waitForEditorHtml(page, "Before table After table", true, "Insert table keyboard undo preserved text");

    await insertTableButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Insert table keyboard redo restored table");
    await waitForEditorHtml(page, "Before table", true, "Insert table keyboard redo preserved before text");
    await waitForEditorHtml(page, "After table", true, "Insert table keyboard redo preserved after text");
  });

  await runStep(results, "insert table keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Before table After table");
    await placeCursorAfterEditorText(page, "Before table");
    await clickButton(page, "Insert table");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Inserted table before follow-up typing");

    await placeCursorAfterEditorText(page, "After table");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, /After table tail/, true, "Typed after inserted table");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /After table tail/, false, "Undo typed text after inserted table");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Undo typed text kept inserted table");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /After table tail/, true, "Redo typed text after inserted table");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Redo typed text kept inserted table");
  });

  await runStep(results, "block insert buttons replace saved selection", async (page) => {
    await assertBlockInsertReplacesSelectionWithUndoRedo(page, {
      label: "Divider",
      pattern: /Alpha[\s\S]*<hr[\s\S]*gamma/,
      insert: () => clickButton(page, "Divider")
    });

    await assertBlockInsertReplacesSelectionWithUndoRedo(page, {
      label: "Page break",
      pattern: /Alpha[\s\S]*data-type="page-break"[\s\S]*gamma/,
      insert: () => clickButton(page, "Page break")
    });

    await assertBlockInsertReplacesSelectionWithUndoRedo(page, {
      label: "Table",
      pattern: /Alpha[\s\S]*<table[\s\S]*<\/table>[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert table")
    });

    await assertBlockInsertReplacesSelectionWithUndoRedo(page, {
      label: "Image",
      pattern: /Alpha[\s\S]*<img[\s\S]*gamma/,
      insert: () => uploadQaImage(page, "qa-selection-image.png")
    });

    await assertFootnotePreservesSelection(page, () => clickButton(page, "Undo"), () => clickButton(page, "Redo"), "Footnote selection");

    await assertBlockInsertReplacesSelectionWithUndoRedo(page, {
      label: "Scene break",
      pattern: /Alpha[\s\S]*data-type="scene-break"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert scene break")
    });

    await assertBlockInsertReplacesSelectionWithUndoRedo(page, {
      label: "Ornamental break",
      pattern: /Alpha[\s\S]*data-type="ornamental-break"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert ornamental break")
    });

    await assertBlockInsertReplacesSelectionWithUndoRedo(page, {
      label: "Poem",
      pattern: /Alpha[\s\S]*data-type="verse"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert poem block")
    });

    await assertBlockInsertReplacesSelectionWithUndoRedo(page, {
      label: "Written note",
      pattern: /Alpha[\s\S]*data-type="written-note"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert written note")
    });

    await assertBlockInsertReplacesSelectionWithUndoRedo(page, {
      label: "Text message",
      pattern: /Alpha[\s\S]*data-type="text-message"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert text message block")
    });
  });

  await runStep(results, "block insert buttons keyboard undo redo", async (page) => {
    await assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, {
      label: "Divider",
      pattern: /Alpha[\s\S]*<hr[\s\S]*gamma/,
      insert: () => clickButton(page, "Divider")
    });

    await assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, {
      label: "Page break",
      pattern: /Alpha[\s\S]*data-type="page-break"[\s\S]*gamma/,
      insert: () => clickButton(page, "Page break")
    });

    await assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, {
      label: "Table",
      pattern: /Alpha[\s\S]*<table[\s\S]*<\/table>[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert table")
    });

    await assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, {
      label: "Image",
      pattern: /Alpha[\s\S]*<img[\s\S]*gamma/,
      insert: () => uploadQaImage(page, "qa-selection-image-keyboard.png")
    });

    await assertFootnotePreservesSelection(
      page,
      () => page.keyboard.press("Control+Z"),
      () => page.keyboard.press("Control+Y"),
      "Footnote keyboard selection"
    );

    await assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, {
      label: "Scene break",
      pattern: /Alpha[\s\S]*data-type="scene-break"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert scene break")
    });

    await assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, {
      label: "Ornamental break",
      pattern: /Alpha[\s\S]*data-type="ornamental-break"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert ornamental break")
    });

    await assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, {
      label: "Poem",
      pattern: /Alpha[\s\S]*data-type="verse"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert poem block")
    });

    await assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, {
      label: "Written note",
      pattern: /Alpha[\s\S]*data-type="written-note"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert written note")
    });

    await assertBlockInsertReplacesSelectionWithKeyboardUndoRedo(page, {
      label: "Text message",
      pattern: /Alpha[\s\S]*data-type="text-message"[\s\S]*gamma/,
      insert: () => clickButton(page, "Insert text message block")
    });
  });

  await runStep(results, "selected object delete keyboard undo redo", async (page) => {
    await assertSelectedObjectDeleteWithKeyboardUndoRedo(page, {
      label: "Divider",
      button: "Divider",
      selector: "hr",
      pattern: /<hr[\s>]/,
      storedType: '"type":"divider"'
    });

    await assertSelectedObjectDeleteWithKeyboardUndoRedo(page, {
      label: "Page break",
      button: "Page break",
      selector: '[data-type="page-break"]',
      pattern: /data-type="page-break"/,
      storedType: '"type":"page-break"'
    });

    await assertSelectedObjectDeleteWithKeyboardUndoRedo(page, {
      label: "Scene break",
      button: "Insert scene break",
      selector: '[data-type="scene-break"]',
      pattern: /data-type="scene-break"/,
      storedType: '"type":"scene-break"'
    });

    await assertSelectedObjectDeleteWithKeyboardUndoRedo(page, {
      label: "Ornamental break",
      button: "Insert ornamental break",
      selector: '[data-type="ornamental-break"]',
      pattern: /data-type="ornamental-break"/,
      storedType: '"type":"ornamental-break"'
    });
  });

  await runStep(results, "complex object delete keyboard undo redo", async (page) => {
    await assertSelectedObjectDeleteWithKeyboardUndoRedo(page, {
      label: "Image",
      insert: () => uploadQaImage(page, "qa-image-complex-delete-keyboard.png"),
      selector: "img",
      select: () => clickFirstEditorImage(page),
      pattern: /<img[\s\S]*data-asset-id="asset-/,
      storedType: '"type":"image"'
    });

    await resetEditor(page);
    await clickButton(page, "Insert table");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Table keyboard delete setup");
    await waitForStoredProjectToInclude(page, ['"type":"table"'], "Table keyboard delete storage setup");
    await page.getByLabel("Chapter editor").locator("th, td").first().click();
    await clickButton(page, "Delete table");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Table toolbar delete before keyboard undo");
    await waitForStoredProjectToExclude(page, ['"type":"table"'], "Table toolbar delete storage before keyboard undo");
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Table keyboard undo restored deleted table");
    await waitForStoredProjectToInclude(page, ['"type":"table"'], "Table keyboard undo restored table storage");
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Table keyboard redo removed table again");
    await waitForStoredProjectToExclude(page, ['"type":"table"'], "Table keyboard redo removed table storage");

    await assertSelectedObjectDeleteWithKeyboardUndoRedo(page, {
      label: "Text message",
      insert: async () => {
        await clickButton(page, "Insert text message block");
        await page.getByLabel("Message 1 sender").fill("Keyboard sender");
        await page.getByLabel("Message 1 text").fill("Complex keyboard message");
      },
      selector: ".text-message-node-body",
      select: (node) =>
        node.first().evaluate((target) => {
          target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        }),
      pattern: /data-type="text-message"/,
      storedType: "Complex keyboard message"
    });

    await assertSelectedObjectDeleteWithKeyboardUndoRedo(page, {
      label: "Footnote",
      insert: async () => {
        await resetEditor(page, "Sentence with complex note");
        await placeCursorAfterEditorText(page, "note");
        await clickButton(page, "Insert footnote");
        await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
        await clickButton(page, "Edit footnote");
        await page.getByLabel("Footnote text").fill("Complex keyboard footnote");
        await clickButton(page, "Done");
      },
      selector: ".footnote-reference-node",
      pattern: /footnote-reference-node/,
      storedType: "Complex keyboard footnote"
    });
  });

  await runStep(results, "image object controls insert edit and reload", async (page) => {
    await resetEditor(page);
    await uploadQaImage(page);
    await clickFirstEditorImage(page);
    await page.getByLabel("Image alt text").fill("QA alt text");
    await page.getByLabel("Image caption").fill("QA caption");
    await page.getByLabel("Image display width").selectOption("small");
    await waitForStoredProjectToInclude(page, ["QA alt text", "QA caption", "displayWidth\":\"small"], "Image object controls");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const reloaded = await html(page);
    assertIncludes(reloaded, 'alt="QA alt text"', "Reloaded image alt");
    assertIncludes(reloaded, 'data-caption="QA caption"', "Reloaded image caption");
    assertIncludes(reloaded, 'data-display-width="small"', "Reloaded image width");

    await clickFirstEditorImage(page);
    await waitForToolbarButtonActive(page, "Insert image", true, "Reloaded image selected state");
    await waitForTextToolbarDisabled(page, true, "Reloaded image selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Reloaded image selection");
    const reloadedAlt = await page.getByLabel("Image alt text").inputValue();
    const reloadedCaption = await page.getByLabel("Image caption").inputValue();
    const reloadedWidth = await page.getByLabel("Image display width").inputValue();
    if (reloadedAlt !== "QA alt text" || reloadedCaption !== "QA caption" || reloadedWidth !== "small") {
      throw new Error(`Reloaded image properties were wrong: ${JSON.stringify({ reloadedAlt, reloadedCaption, reloadedWidth })}`);
    }
    await clickButton(page, "Delete image");
    await waitForEditorHtml(page, /data-asset-id="asset-/, false, "Delete image");
    await waitForStoredProjectToExclude(page, ['"type":"image"'], "Deleted image");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /data-asset-id="asset-/, true, "Undo restored deleted image");
    await waitForStoredProjectToInclude(page, ['"type":"image"', "QA alt text", "QA caption"], "Undo restored deleted image storage");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /data-asset-id="asset-/, false, "Redo deleted image again");
    await waitForStoredProjectToExclude(page, ['"type":"image"'], "Redo deleted image storage");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterDeleteReload = await html(page);
    if (/data-asset-id="asset-/.test(afterDeleteReload) || /<img[\s>]/.test(afterDeleteReload)) {
      throw new Error(`Deleted image returned after reload. DOM: ${afterDeleteReload}`);
    }
  });

  await runStep(results, "image insert keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Before image After image");
    await placeCursorAfterEditorText(page, "Before image");
    await uploadQaImage(page, "qa-image-insert-followup.png");
    await waitForEditorHtml(page, /data-asset-id="asset-/, true, "Inserted image before follow-up typing");

    await placeCursorAfterEditorText(page, "After image");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, /After image tail/, true, "Typed after inserted image");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /data-asset-id="asset-/, "Image insert follow-up typing undo kept image");
    if (/After image tail/.test(afterUndo)) {
      throw new Error(`Image insert follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /data-asset-id="asset-/, "Image insert follow-up typing redo kept image");
    assertIncludes(afterRedo, "After image tail", "Image insert follow-up typing redo restored text");
  });

  await runStep(results, "image insert keyboard undo redo", async (page) => {
    await resetEditor(page, "Before image After image");
    await reloadAfterSetup(page, ["Before image After image"], "Image insert keyboard history baseline");
    await placeCursorAfterEditorText(page, "Before image");
    await uploadQaImage(page, "qa-image-insert-keyboard.png");
    await waitForEditorHtml(page, /data-asset-id="asset-/, true, "Image insert keyboard undo setup");
    await waitForStoredProjectToInclude(page, ['"type":"image"', "qa-image-insert-keyboard.png"], "Image insert keyboard storage setup");

    await placeCursorAfterEditorText(page, "After image");
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /data-asset-id="asset-/, false, "Image insert keyboard undo removed image");
    await waitForEditorHtml(page, "Before image After image", true, "Image insert keyboard undo preserved text");
    await waitForStoredProjectToExclude(page, ['"type":"image"', "qa-image-insert-keyboard.png"], "Image insert keyboard undo storage");
    await waitForToolbarButtonDisabled(page, "Undo", true, "Image insert keyboard undo exhausted visible history");
    await waitForToolbarButtonDisabled(page, "Redo", false, "Image insert keyboard undo kept editor redo available");
    if ((await page.getByRole("status").filter({ hasText: "Image inserted." }).count()) !== 0) {
      throw new Error("Image insert keyboard undo left a stale success status");
    }

    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /data-asset-id="asset-/, true, "Image insert keyboard redo restored image");
    await waitForEditorHtml(page, "Before image", true, "Image insert keyboard redo preserved before text");
    await waitForEditorHtml(page, "After image", true, "Image insert keyboard redo preserved after text");
    await waitForStoredProjectToInclude(page, ['"type":"image"', "qa-image-insert-keyboard.png"], "Image insert keyboard redo storage");
  });

  await runStep(results, "insert image button focus keyboard history", async (page) => {
    await resetEditor(page, "Image focus history");
    await reloadAfterSetup(page, ["Image focus history"], "Insert image button focus history setup");
    await placeCursorAfterEditorText(page, "history");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Image focus history tail", true, "Insert image button focus setup");

    const imageButton = page.getByRole("button", { name: "Insert image", exact: true });
    await imageButton.focus();
    const imageButtonHasFocus = await imageButton.evaluate((button) => document.activeElement === button);
    if (!imageButtonHasFocus) {
      throw new Error("Insert image button did not receive focus for keyboard history coverage");
    }
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Image focus history tail", false, "Insert image button focus keyboard undo removed typed text");
    await waitForEditorHtml(page, "Image focus history", true, "Insert image button focus keyboard undo restored original text");

    await imageButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, "Image focus history tail", true, "Insert image button focus keyboard redo restored typed text");
  });

  await runStep(results, "image delete keeps follow-up typing history separate", async (page) => {
    await resetEditor(page);
    await uploadQaImage(page, "qa-image-delete-followup.png");
    await clickFirstEditorImage(page);
    await clickButton(page, "Delete image");
    await waitForEditorHtml(page, /data-asset-id="asset-/, false, "Deleted image before typing");

    await page.keyboard.insertText("After deleting image");
    await waitForEditorHtml(page, "After deleting image", true, "Typed after deleting image");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    if (/data-asset-id="asset-|<img[\s>]/.test(afterUndo)) {
      throw new Error(`Image delete follow-up typing undo restored image. DOM: ${afterUndo}`);
    }
    if (/After deleting image/.test(afterUndo)) {
      throw new Error(`Image delete follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    if (/data-asset-id="asset-|<img[\s>]/.test(afterRedo)) {
      throw new Error(`Image delete follow-up typing redo restored image. DOM: ${afterRedo}`);
    }
    assertIncludes(afterRedo, "After deleting image", "Image delete follow-up typing redo restored text");
  });

  await runStep(results, "find and replace image metadata", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-find-replace.png");
    await clickFirstEditorImage(page);
    await page.getByLabel("Image alt text").fill("Archive map alt");
    await page.getByLabel("Image caption").fill("Archive image caption");
    await waitForStoredProjectToInclude(page, ["Archive map alt", "Archive image caption"], "Image metadata setup");

    await page.getByRole("button", { name: "Find and replace", exact: true }).evaluate((button) => button.click());
    await page.getByLabel("Find text").waitFor({ state: "visible", timeout: 5000 });
    await page.getByLabel("Find text").fill("Archive");
    await waitForToolbarInputValue(page, "Find text", "Archive", "Find query before image metadata find");
    await clickButton(page, "Find next");
    await page.locator("img.ProseMirror-selectednode, .ProseMirror-selectednode img").first().waitFor({ state: "visible", timeout: 5000 });

    await page.getByLabel("Replace text").fill("Station");
    await waitForToolbarInputValue(page, "Replace text", "Station", "Replace query before image metadata replace");
    await clickButton(page, "Replace all");
    await waitForStoredProjectToInclude(page, ["Station map alt", "Station image caption"], "Image metadata replace all");
    await waitForStoredProjectToExclude(page, ["Archive map alt", "Archive image caption"], "Image metadata replace all");

    await clickButton(page, "Find and replace");
    await clickFirstEditorImage(page);
    await waitForToolbarInputValue(page, "Image alt text", "Station map alt", "Image metadata replace popover alt");
    await waitForToolbarInputValue(page, "Image caption", "Station image caption", "Image metadata replace popover caption");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, 'alt="Archive map alt"', true, "Image metadata undo DOM alt");
    await waitForEditorHtml(page, 'data-caption="Archive image caption"', true, "Image metadata undo DOM caption");
    await waitForStoredProjectToInclude(page, ["Archive map alt", "Archive image caption"], "Image metadata undo storage");
    await waitForStoredProjectToExclude(page, ["Station map alt", "Station image caption"], "Image metadata undo storage");
    await clickFirstEditorImage(page);
    await waitForToolbarInputValue(page, "Image alt text", "Archive map alt", "Image metadata undo popover alt");
    await waitForToolbarInputValue(page, "Image caption", "Archive image caption", "Image metadata undo popover caption");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, 'alt="Station map alt"', true, "Image metadata redo DOM alt");
    await waitForEditorHtml(page, 'data-caption="Station image caption"', true, "Image metadata redo DOM caption");
    await waitForStoredProjectToInclude(page, ["Station map alt", "Station image caption"], "Image metadata redo storage");
    await waitForStoredProjectToExclude(page, ["Archive map alt", "Archive image caption"], "Image metadata redo storage");
    await clickFirstEditorImage(page);
    await waitForToolbarInputValue(page, "Image alt text", "Station map alt", "Image metadata redo popover alt");
    await waitForToolbarInputValue(page, "Image caption", "Station image caption", "Image metadata redo popover caption");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const reloaded = await html(page);
    assertIncludes(reloaded, 'alt="Station map alt"', "Reloaded replaced image alt");
    assertIncludes(reloaded, 'data-caption="Station image caption"', "Reloaded replaced image caption");
  });

  await runStep(results, "image property edits undo redo", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-property-history.png");
    await clickFirstEditorImage(page);
    await page.getByLabel("Image alt text").fill("Undoable image alt");
    await waitForEditorHtml(page, 'alt="Undoable image alt"', true, "Image alt edit before undo");
    await waitForStoredProjectToInclude(page, ["Undoable image alt"], "Image alt edit storage before undo");

    await clickFirstEditorImage(page);
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, 'alt="qa-image-property-history.png"', true, "Image alt undo restored original DOM");
    await waitForToolbarInputValue(page, "Image alt text", "qa-image-property-history.png", "Image alt undo restored popover value");
    await waitForStoredProjectToInclude(page, ["qa-image-property-history.png"], "Image alt undo restored storage");
    await waitForStoredProjectToExclude(page, ["Undoable image alt"], "Image alt undo removed edited storage");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, 'alt="Undoable image alt"', true, "Image alt redo restored edited DOM");
    await waitForToolbarInputValue(page, "Image alt text", "Undoable image alt", "Image alt redo restored popover value");
    await waitForStoredProjectToInclude(page, ["Undoable image alt"], "Image alt redo restored storage");
  });

  await runStep(results, "image width property edits undo redo", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-width-property-history.png");
    await clickFirstEditorImage(page);
    await page.getByLabel("Image display width").selectOption("small");
    await waitForToolbarInputValue(page, "Image display width", "small", "Image width edit before toolbar undo");
    await waitForEditorHtml(page, 'data-display-width="small"', true, "Image width edit DOM before toolbar undo");
    await waitForStoredProjectToInclude(page, ['"displayWidth":"small"'], "Image width edit storage before toolbar undo");

    await clickFirstEditorImage(page);
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, 'data-display-width="small"', false, "Image width toolbar undo removed DOM width");
    await waitForStoredProjectToExclude(page, ['"displayWidth":"small"'], "Image width toolbar undo removed storage width");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, 'data-display-width="small"', true, "Image width toolbar redo restored DOM width");
    await waitForToolbarInputValue(page, "Image display width", "small", "Image width toolbar redo restored popover value");
    await waitForStoredProjectToInclude(page, ['"displayWidth":"small"'], "Image width toolbar redo restored storage width");
  });

  await runStep(results, "image caption property edits undo redo", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-caption-property-history.png");
    await clickFirstEditorImage(page);
    await page.getByLabel("Image caption").fill("Undoable image caption");
    await waitForEditorHtml(page, 'data-caption="Undoable image caption"', true, "Image caption edit before toolbar undo");
    await waitForStoredProjectToInclude(page, ["Undoable image caption"], "Image caption edit storage before toolbar undo");

    await clickFirstEditorImage(page);
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, 'data-caption="Undoable image caption"', false, "Image caption toolbar undo removed DOM caption");
    await waitForToolbarInputValue(page, "Image caption", "", "Image caption toolbar undo cleared popover value");
    await waitForStoredProjectToExclude(page, ["Undoable image caption"], "Image caption toolbar undo removed storage caption");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, 'data-caption="Undoable image caption"', true, "Image caption toolbar redo restored DOM caption");
    await waitForToolbarInputValue(page, "Image caption", "Undoable image caption", "Image caption toolbar redo restored popover value");
    await waitForStoredProjectToInclude(page, ["Undoable image caption"], "Image caption toolbar redo restored storage caption");
  });

  await runStep(results, "image alt input keyboard undo syncs image", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-native-undo.png");
    await reloadAfterSetup(page, ['"type":"image"', "qa-image-native-undo.png"], "Image alt native undo history baseline");
    await clickFirstEditorImage(page);
    await waitForToolbarButtonDisabled(page, "Undo", true, "Image alt native undo baseline Undo");
    await waitForToolbarButtonDisabled(page, "Redo", true, "Image alt native undo baseline Redo");

    const altInput = page.getByLabel("Image alt text");
    await altInput.click();
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.insertText("Native undo image alt");
    await waitForToolbarInputValue(page, "Image alt text", "Native undo image alt", "Image alt input before native undo");
    await waitForEditorHtml(page, 'alt="Native undo image alt"', true, "Image alt DOM before native undo");
    await waitForStoredProjectToInclude(page, ["Native undo image alt"], "Image alt storage before native undo");

    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Image alt text", "qa-image-native-undo.png", "Image alt input native undo restored original");
    await waitForEditorHtml(page, 'alt="qa-image-native-undo.png"', true, "Image alt DOM native undo restored original");
    await waitForStoredProjectToInclude(page, ["qa-image-native-undo.png"], "Image alt storage native undo restored original");
    await waitForStoredProjectToExclude(page, ["Native undo image alt"], "Image alt storage native undo removed edited value");

    await altInput.blur();
    await waitForToolbarButtonDisabled(page, "Undo", true, "Image alt native undo exhausted editor Undo");
    await waitForToolbarButtonDisabled(page, "Redo", false, "Image alt native undo preserved editor Redo");
    await clickButton(page, "Redo");
    await waitForToolbarInputValue(page, "Image alt text", "Native undo image alt", "Image alt toolbar redo restored edited value");
    await waitForEditorHtml(page, 'alt="Native undo image alt"', true, "Image alt toolbar redo restored DOM value");
  });

  await runStep(results, "image caption input keyboard undo redo syncs image", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-caption-native-undo.png");
    await clickFirstEditorImage(page);

    const captionInput = page.getByLabel("Image caption");
    await captionInput.click();
    await page.keyboard.insertText("Native caption history");
    await waitForToolbarInputValue(page, "Image caption", "Native caption history", "Image caption input before native undo");
    await waitForEditorHtml(page, 'data-caption="Native caption history"', true, "Image caption DOM before native undo");
    await waitForStoredProjectToInclude(page, ["Native caption history"], "Image caption storage before native undo");

    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Image caption", "", "Image caption input native undo restored empty value");
    await waitForEditorHtml(page, 'data-caption="Native caption history"', false, "Image caption DOM native undo removed caption");
    await waitForStoredProjectToExclude(page, ["Native caption history"], "Image caption storage native undo removed caption");

    await page.keyboard.press(redoKey);
    await waitForToolbarInputValue(page, "Image caption", "Native caption history", "Image caption input native redo restored value");
    await waitForEditorHtml(page, 'data-caption="Native caption history"', true, "Image caption DOM native redo restored caption");
    await waitForStoredProjectToInclude(page, ["Native caption history"], "Image caption storage native redo restored caption");
  });

  await runStep(results, "image width select keyboard undo redo", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-width-keyboard.png");
    await clickFirstEditorImage(page);

    const widthSelect = page.getByLabel("Image display width");
    await widthSelect.selectOption("small");
    await widthSelect.focus();
    await waitForToolbarInputValue(page, "Image display width", "small", "Image width before keyboard undo");
    await waitForEditorHtml(page, 'data-display-width="small"', true, "Image width DOM before keyboard undo");
    await waitForStoredProjectToInclude(page, ['"displayWidth":"small"'], "Image width storage before keyboard undo");

    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, 'data-display-width="small"', false, "Image width keyboard undo removed DOM width");
    await waitForStoredProjectToExclude(page, ['"displayWidth":"small"'], "Image width keyboard undo removed storage width");

    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, 'data-display-width="small"', true, "Image width keyboard redo restored DOM width");
    await waitForStoredProjectToInclude(page, ['"displayWidth":"small"'], "Image width keyboard redo restored storage width");
  });

  await runStep(results, "image property edit keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-property-followup.png");
    await clickFirstEditorImage(page);
    await page.getByLabel("Image alt text").fill("Follow-up image alt");
    await waitForEditorHtml(page, 'alt="Follow-up image alt"', true, "Image alt before follow-up typing");

    await placeCursorAtEditorEnd(page);
    await page.keyboard.insertText(" After image property");
    await waitForEditorHtml(page, "After image property", true, "Typed after image property edit");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, 'alt="Follow-up image alt"', "Image property follow-up typing undo kept alt");
    if (/After image property/.test(afterUndo)) {
      throw new Error(`Image property follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, 'alt="Follow-up image alt"', "Image property follow-up typing redo kept alt");
    assertIncludes(afterRedo, "After image property", "Image property follow-up typing redo restored text");
  });

  await runStep(results, "image caption edit keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-caption-followup.png");
    await clickFirstEditorImage(page);
    await page.getByLabel("Image caption").fill("Follow-up image caption");
    await waitForEditorHtml(page, 'data-caption="Follow-up image caption"', true, "Image caption before follow-up typing");
    await waitForStoredProjectToInclude(page, ["Follow-up image caption"], "Image caption storage before follow-up typing");

    await placeCursorAtEditorEnd(page);
    await page.keyboard.insertText(" After image caption");
    await waitForEditorHtml(page, "After image caption", true, "Typed after image caption edit");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, 'data-caption="Follow-up image caption"', "Image caption follow-up typing undo kept caption");
    if (/After image caption/.test(afterUndo)) {
      throw new Error(`Image caption follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }
    await waitForStoredProjectToInclude(page, ["Follow-up image caption"], "Image caption storage after follow-up typing undo");

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, 'data-caption="Follow-up image caption"', "Image caption follow-up typing redo kept caption");
    assertIncludes(afterRedo, "After image caption", "Image caption follow-up typing redo restored text");
  });

  await runStep(results, "image width edit keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Before image");
    await uploadQaImage(page, "qa-image-width-followup.png");
    await clickFirstEditorImage(page);
    await page.getByLabel("Image display width").selectOption("small");
    await waitForEditorHtml(page, 'data-display-width="small"', true, "Image width before follow-up typing");
    await waitForStoredProjectToInclude(page, ['"displayWidth":"small"'], "Image width storage before follow-up typing");

    await placeCursorAtEditorEnd(page);
    await page.keyboard.insertText(" After image width");
    await waitForEditorHtml(page, "After image width", true, "Typed after image width edit");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, 'data-display-width="small"', "Image width follow-up typing undo kept width");
    if (/After image width/.test(afterUndo)) {
      throw new Error(`Image width follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }
    await waitForStoredProjectToInclude(page, ['"displayWidth":"small"'], "Image width storage after follow-up typing undo");

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, 'data-display-width="small"', "Image width follow-up typing redo kept width");
    assertIncludes(afterRedo, "After image width", "Image width follow-up typing redo restored text");
  });

  await runStep(results, "image reload and backspace delete", async (page) => {
    await resetEditor(page);
    await uploadQaImage(page, "qa-image-backspace.png");
    await reloadAfterSetup(page, ['"type":"image"'], "Image reload backspace setup");

    await clickFirstEditorImage(page);
    await page.keyboard.press("Backspace");
    await waitForEditorHtml(page, /data-asset-id="asset-/, false, "Backspace deleted image");
    await waitForStoredProjectToExclude(page, ['"type":"image"'], "Backspace deleted image");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (/data-asset-id="asset-/.test(afterReload) || /<img[\s>]/.test(afterReload)) {
      throw new Error(`Backspace-deleted image returned after reload. DOM: ${afterReload}`);
    }
  });

  await runStep(results, "image reload and delete", async (page) => {
    await resetEditor(page);
    await uploadQaImage(page, "qa-image-delete.png");
    await reloadAfterSetup(page, ['"type":"image"'], "Image reload delete setup");

    await clickFirstEditorImage(page);
    await page.keyboard.press("Delete");
    await waitForEditorHtml(page, /data-asset-id="asset-/, false, "Delete removed image");
    await waitForStoredProjectToExclude(page, ['"type":"image"'], "Delete removed image");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (/data-asset-id="asset-/.test(afterReload) || /<img[\s>]/.test(afterReload)) {
      throw new Error(`Delete-removed image returned after reload. DOM: ${afterReload}`);
    }
  });

  await runStep(results, "table object controls edit reload and delete", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Insert table");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Table inserted");
    await waitForBlockInsertButtonsDisabled(page, true, "Table selection");

    await clickButton(page, "Add row after");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table tr').length === 4);

    await clickButton(page, "Add column after");
    await page.waitForFunction(() => (document.querySelector('[aria-label="Chapter editor"] table tr')?.children.length ?? 0) === 4);

    await clickButton(page, "Delete row");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table tr').length === 3);

    await clickButton(page, "Delete column");
    await page.waitForFunction(() => (document.querySelector('[aria-label="Chapter editor"] table tr')?.children.length ?? 0) === 3);

    await clickButton(page, "Toggle header row");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table th').length > 0);
    await waitForStoredProjectToInclude(page, ["headerRow\":true"], "Table object controls");

    await clickButton(page, "Undo");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table th').length === 0);
    await waitForStoredProjectToExclude(page, ["headerRow\":true"], "Table header row undo");

    await clickButton(page, "Redo");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table th').length > 0);
    await waitForStoredProjectToInclude(page, ["headerRow\":true"], "Table header row redo");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table th').length > 0);

    await page.getByLabel("Chapter editor").locator("th, td").first().click();
    await clickButton(page, "Toggle header row");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table th').length === 0);
    await waitForStoredProjectToExclude(page, ["headerRow\":true"], "Table header row toggle off");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table th').length === 0);

    await page.getByLabel("Chapter editor").locator("th, td").first().click();
    await waitForBlockInsertButtonsDisabled(page, true, "Reloaded table selection");
    await clickButton(page, "Delete table");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Delete table");
    await waitForBlockInsertButtonsDisabled(page, false, "After deleting table");
    await waitForStoredProjectToExclude(page, ['"type":"table"'], "Deleted table");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /<table[\s>]/, true, "Undo restored deleted table");
    await waitForStoredProjectToInclude(page, ['"type":"table"'], "Undo restored deleted table storage");

    await page.getByLabel("Chapter editor").locator("th, td").first().click();
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Redo deleted table again");
    await waitForBlockInsertButtonsDisabled(page, false, "After redoing table delete");
    await waitForStoredProjectToExclude(page, ['"type":"table"'], "Redo deleted table storage");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterDeleteReload = await html(page);
    if (/<table[\s>]/.test(afterDeleteReload)) {
      throw new Error(`Deleted table returned after reload. DOM: ${afterDeleteReload}`);
    }
  });

  await runStep(results, "single-cell table keeps destructive row column buttons disabled", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>Only cell</td></tr></tbody></table>");
    await placeCursorAfterEditorText(page, "Only cell");
    await waitForToolbarButtonActive(page, "Insert table", true, "Single-cell table state");
    await waitForToolbarButtonDisabled(page, "Delete row", true, "Single-cell delete row disabled");
    await waitForToolbarButtonDisabled(page, "Delete column", true, "Single-cell delete column disabled");
    await waitForToolbarButtonDisabled(page, "Delete table", false, "Single-cell delete table enabled");

    await clickButton(page, "Delete table");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Single-cell table deleted");
    await waitForBlockInsertButtonsDisabled(page, false, "After deleting single-cell table");
  });

  await runStep(results, "table insert row and column before", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>R1C1</td><td>R1C2</td></tr><tr><td>R2C1</td><td>R2C2</td></tr></tbody></table>");
    await reloadAfterSetup(page, ["R2C2"], "Add row before setup");
    await placeCursorAfterEditorText(page, "R2C2");
    await clickButton(page, "Add row before");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table tr').length === 3);
    let matrix = await tableCellMatrix(page);
    if (matrix[0].join("|") !== "R1C1|R1C2" || matrix[2].join("|") !== "R2C1|R2C2" || matrix[1].some(Boolean)) {
      throw new Error(`Add row before did not insert an empty row above R2C2. Matrix: ${JSON.stringify(matrix)}`);
    }
    await clickButton(page, "Undo");
    await waitForTableMatrix(page, [["R1C1", "R1C2"], ["R2C1", "R2C2"]], "Undo add row before");
    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["R1C1", "R1C2"], ["", ""], ["R2C1", "R2C2"]], "Redo add row before");

    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>R1C1</td><td>R1C2</td></tr><tr><td>R2C1</td><td>R2C2</td></tr></tbody></table>");
    await reloadAfterSetup(page, ["R2C2"], "Add column before setup");
    await placeCursorAfterEditorText(page, "R2C2");
    await clickButton(page, "Add column before");
    await page.waitForFunction(() => (document.querySelector('[aria-label="Chapter editor"] table tr')?.children.length ?? 0) === 3);
    matrix = await tableCellMatrix(page);
    if (matrix[0].join("|") !== "R1C1||R1C2" || matrix[1].join("|") !== "R2C1||R2C2") {
      throw new Error(`Add column before did not insert an empty column before C2. Matrix: ${JSON.stringify(matrix)}`);
    }
    await clickButton(page, "Undo");
    await waitForTableMatrix(page, [["R1C1", "R1C2"], ["R2C1", "R2C2"]], "Undo add column before");
    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["R1C1", "", "R1C2"], ["R2C1", "", "R2C2"]], "Redo add column before");
  });

  await runStep(results, "table insert after and delete target positions", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>R1C1</td><td>R1C2</td></tr><tr><td>R2C1</td><td>R2C2</td></tr></tbody></table>");
    await reloadAfterSetup(page, ["R1C2"], "Add row after setup");
    await placeCursorAfterEditorText(page, "R1C2");
    await clickButton(page, "Add row after");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table tr').length === 3);
    let matrix = await tableCellMatrix(page);
    if (matrix[0].join("|") !== "R1C1|R1C2" || matrix[2].join("|") !== "R2C1|R2C2" || matrix[1].some(Boolean)) {
      throw new Error(`Add row after did not insert an empty row below R1C2. Matrix: ${JSON.stringify(matrix)}`);
    }
    await clickButton(page, "Undo");
    await waitForTableMatrix(page, [["R1C1", "R1C2"], ["R2C1", "R2C2"]], "Undo add row after");
    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["R1C1", "R1C2"], ["", ""], ["R2C1", "R2C2"]], "Redo add row after");

    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      "<table><tbody><tr><td>KeepTopC1</td><td>KeepTopC2</td></tr><tr><td>DeleteMeC1</td><td>DeleteMeC2</td></tr><tr><td>KeepBottomC1</td><td>KeepBottomC2</td></tr></tbody></table>"
    );
    await reloadAfterSetup(page, ["DeleteMeC2"], "Delete row setup");
    await placeCursorAfterEditorText(page, "DeleteMeC2");
    await clickButton(page, "Delete row");
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Chapter editor"] table tr').length === 2);
    matrix = await tableCellMatrix(page);
    if (matrix.map((row) => row.join("|")).join(" / ") !== "KeepTopC1|KeepTopC2 / KeepBottomC1|KeepBottomC2") {
      throw new Error(`Delete row did not remove the selected middle row. Matrix: ${JSON.stringify(matrix)}`);
    }
    await clickButton(page, "Undo");
    await waitForTableMatrix(
      page,
      [["KeepTopC1", "KeepTopC2"], ["DeleteMeC1", "DeleteMeC2"], ["KeepBottomC1", "KeepBottomC2"]],
      "Undo delete row"
    );
    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["KeepTopC1", "KeepTopC2"], ["KeepBottomC1", "KeepBottomC2"]], "Redo delete row");

    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      "<table><tbody><tr><td>R1C1</td><td>R1DeleteCol</td><td>R1C3</td></tr><tr><td>R2C1</td><td>R2DeleteCol</td><td>R2C3</td></tr></tbody></table>"
    );
    await reloadAfterSetup(page, ["R2DeleteCol"], "Delete column setup");
    await placeCursorAfterEditorText(page, "R2DeleteCol");
    await clickButton(page, "Delete column");
    await page.waitForFunction(() => (document.querySelector('[aria-label="Chapter editor"] table tr')?.children.length ?? 0) === 2);
    matrix = await tableCellMatrix(page);
    if (matrix[0].join("|") !== "R1C1|R1C3" || matrix[1].join("|") !== "R2C1|R2C3") {
      throw new Error(`Delete column did not remove the selected middle column. Matrix: ${JSON.stringify(matrix)}`);
    }
    await clickButton(page, "Undo");
    await waitForTableMatrix(page, [["R1C1", "R1DeleteCol", "R1C3"], ["R2C1", "R2DeleteCol", "R2C3"]], "Undo delete column");
    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["R1C1", "R1C3"], ["R2C1", "R2C3"]], "Redo delete column");
  });

  await runStep(results, "table delete row button focus keyboard undo redo", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      "<table><tbody><tr><td>KeepTopC1</td><td>KeepTopC2</td></tr><tr><td>DeleteMeC1</td><td>DeleteMeC2</td></tr><tr><td>KeepBottomC1</td><td>KeepBottomC2</td></tr></tbody></table>"
    );
    await reloadAfterSetup(page, ["DeleteMeC2"], "Delete row button keyboard setup");
    await placeCursorAfterEditorText(page, "DeleteMeC2");

    const deleteRowButton = page.getByRole("button", { name: "Delete row", exact: true });
    await deleteRowButton.click();
    await waitForTableMatrix(page, [["KeepTopC1", "KeepTopC2"], ["KeepBottomC1", "KeepBottomC2"]], "Deleted row before button keyboard undo");

    await deleteRowButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForTableMatrix(
      page,
      [["KeepTopC1", "KeepTopC2"], ["DeleteMeC1", "DeleteMeC2"], ["KeepBottomC1", "KeepBottomC2"]],
      "Table delete row button keyboard undo"
    );

    await deleteRowButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForTableMatrix(page, [["KeepTopC1", "KeepTopC2"], ["KeepBottomC1", "KeepBottomC2"]], "Table delete row button keyboard redo");
  });

  await runStep(results, "table delete column button focus keyboard undo redo", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      "<table><tbody><tr><td>KeepLeftR1</td><td>DeleteColR1</td><td>KeepRightR1</td></tr><tr><td>KeepLeftR2</td><td>DeleteColR2</td><td>KeepRightR2</td></tr></tbody></table>"
    );
    await reloadAfterSetup(page, ["DeleteColR2"], "Delete column button keyboard setup");
    await placeCursorAfterEditorText(page, "DeleteColR2");

    const deleteColumnButton = page.getByRole("button", { name: "Delete column", exact: true });
    await deleteColumnButton.click();
    await waitForTableMatrix(
      page,
      [["KeepLeftR1", "KeepRightR1"], ["KeepLeftR2", "KeepRightR2"]],
      "Deleted column before button keyboard undo"
    );

    await deleteColumnButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForTableMatrix(
      page,
      [["KeepLeftR1", "DeleteColR1", "KeepRightR1"], ["KeepLeftR2", "DeleteColR2", "KeepRightR2"]],
      "Table delete column button keyboard undo"
    );

    await deleteColumnButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForTableMatrix(
      page,
      [["KeepLeftR1", "KeepRightR1"], ["KeepLeftR2", "KeepRightR2"]],
      "Table delete column button keyboard redo"
    );
  });

  await runStep(results, "table add row button focus keyboard undo redo", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>BaseR1C1</td><td>BaseR1C2</td></tr><tr><td>BaseR2C1</td><td>BaseR2C2</td></tr></tbody></table>");
    await reloadAfterSetup(page, ["BaseR1C2"], "Add row button keyboard setup");
    await placeCursorAfterEditorText(page, "BaseR1C2");

    const addRowButton = page.getByRole("button", { name: "Add row after", exact: true });
    await addRowButton.click();
    await waitForTableMatrix(page, [["BaseR1C1", "BaseR1C2"], ["", ""], ["BaseR2C1", "BaseR2C2"]], "Added row before button keyboard undo");

    await addRowButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForTableMatrix(page, [["BaseR1C1", "BaseR1C2"], ["BaseR2C1", "BaseR2C2"]], "Table add row button keyboard undo");

    await addRowButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForTableMatrix(page, [["BaseR1C1", "BaseR1C2"], ["", ""], ["BaseR2C1", "BaseR2C2"]], "Table add row button keyboard redo");
  });

  await runStep(results, "table add column button focus keyboard undo redo", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>BaseR1C1</td><td>BaseR1C2</td></tr><tr><td>BaseR2C1</td><td>BaseR2C2</td></tr></tbody></table>");
    await reloadAfterSetup(page, ["BaseR1C1"], "Add column button keyboard setup");
    await placeCursorAfterEditorText(page, "BaseR1C1");

    const addColumnButton = page.getByRole("button", { name: "Add column after", exact: true });
    await addColumnButton.click();
    await waitForTableMatrix(page, [["BaseR1C1", "", "BaseR1C2"], ["BaseR2C1", "", "BaseR2C2"]], "Added column before button keyboard undo");

    await addColumnButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForTableMatrix(page, [["BaseR1C1", "BaseR1C2"], ["BaseR2C1", "BaseR2C2"]], "Table add column button keyboard undo");

    await addColumnButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForTableMatrix(page, [["BaseR1C1", "", "BaseR1C2"], ["BaseR2C1", "", "BaseR2C2"]], "Table add column button keyboard redo");
  });

  await runStep(results, "table add row keeps follow-up typing history separate", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>R1C1</td><td>R1C2</td></tr><tr><td>R2C1</td><td>R2C2</td></tr></tbody></table>");
    await reloadAfterSetup(page, ["R1C2"], "Add row typing setup");
    await placeCursorAfterEditorText(page, "R1C2");
    await clickButton(page, "Add row after");
    await waitForTableMatrix(page, [["R1C1", "R1C2"], ["", ""], ["R2C1", "R2C2"]], "Added row before typing");

    await page.locator('[aria-label="Chapter editor"] table tr').nth(1).locator("td").first().click();
    await page.keyboard.insertText("New row text");
    await waitForTableMatrix(page, [["R1C1", "R1C2"], ["New row text", ""], ["R2C1", "R2C2"]], "Typed in added row");

    await clickButton(page, "Undo");
    await waitForTableMatrix(page, [["R1C1", "R1C2"], ["", ""], ["R2C1", "R2C2"]], "Undo typed text in added row");

    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["R1C1", "R1C2"], ["New row text", ""], ["R2C1", "R2C2"]], "Redo typed text in added row");
  });

  await runStep(results, "table add column keeps follow-up typing history separate", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>R1C1</td><td>R1C2</td></tr><tr><td>R2C1</td><td>R2C2</td></tr></tbody></table>");
    await reloadAfterSetup(page, ["R1C1"], "Add column typing setup");
    await placeCursorAfterEditorText(page, "R1C1");
    await clickButton(page, "Add column after");
    await waitForTableMatrix(page, [["R1C1", "", "R1C2"], ["R2C1", "", "R2C2"]], "Added column before typing");

    await page.locator('[aria-label="Chapter editor"] table tr').first().locator("td").nth(1).click();
    await page.keyboard.insertText("New column text");
    await waitForTableMatrix(page, [["R1C1", "New column text", "R1C2"], ["R2C1", "", "R2C2"]], "Typed in added column");

    await clickButton(page, "Undo");
    await waitForTableMatrix(page, [["R1C1", "", "R1C2"], ["R2C1", "", "R2C2"]], "Undo typed text in added column");

    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["R1C1", "New column text", "R1C2"], ["R2C1", "", "R2C2"]], "Redo typed text in added column");
  });

  await runStep(results, "table delete column keeps follow-up typing history separate", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      "<table><tbody><tr><td>R1C1</td><td>R1Delete</td><td>R1C3</td></tr><tr><td>R2C1</td><td>R2Delete</td><td>R2C3</td></tr></tbody></table>"
    );
    await reloadAfterSetup(page, ["R1Delete"], "Delete column typing setup");
    await placeCursorAfterEditorText(page, "R1Delete");
    await clickButton(page, "Delete column");
    await waitForTableMatrix(page, [["R1C1", "R1C3"], ["R2C1", "R2C3"]], "Deleted column before typing");

    await placeCursorAfterEditorText(page, "R1C3");
    await page.keyboard.insertText(" tail");
    await waitForTableMatrix(page, [["R1C1", "R1C3 tail"], ["R2C1", "R2C3"]], "Typed after deleted column");

    await clickButton(page, "Undo");
    await waitForTableMatrix(page, [["R1C1", "R1C3"], ["R2C1", "R2C3"]], "Undo typed text after deleted column");

    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["R1C1", "R1C3 tail"], ["R2C1", "R2C3"]], "Redo typed text after deleted column");
  });

  await runStep(results, "table delete row keeps follow-up typing history separate", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      "<table><tbody><tr><td>KeepTopC1</td><td>KeepTopC2</td></tr><tr><td>DeleteMeC1</td><td>DeleteMeC2</td></tr><tr><td>KeepBottomC1</td><td>KeepBottomC2</td></tr></tbody></table>"
    );
    await reloadAfterSetup(page, ["DeleteMeC2"], "Delete row typing setup");
    await placeCursorAfterEditorText(page, "DeleteMeC2");
    await clickButton(page, "Delete row");
    await waitForTableMatrix(page, [["KeepTopC1", "KeepTopC2"], ["KeepBottomC1", "KeepBottomC2"]], "Deleted row before typing");

    await placeCursorAfterEditorText(page, "KeepBottomC2");
    await page.keyboard.insertText(" tail");
    await waitForTableMatrix(page, [["KeepTopC1", "KeepTopC2"], ["KeepBottomC1", "KeepBottomC2 tail"]], "Typed after deleted row");

    await clickButton(page, "Undo");
    await waitForTableMatrix(page, [["KeepTopC1", "KeepTopC2"], ["KeepBottomC1", "KeepBottomC2"]], "Undo typed text after deleted row");

    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["KeepTopC1", "KeepTopC2"], ["KeepBottomC1", "KeepBottomC2 tail"]], "Redo typed text after deleted row");
  });

  await runStep(results, "table header row button focus keyboard undo redo", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>HeaderA</td><td>HeaderB</td></tr><tr><td>BodyA</td><td>BodyB</td></tr></tbody></table>");
    await reloadAfterSetup(page, ["HeaderA"], "Header row button keyboard setup");
    await placeCursorAfterEditorText(page, "HeaderA");

    const headerRowButton = page.getByRole("button", { name: "Toggle header row", exact: true });
    await headerRowButton.click();
    await waitForFirstTableRowTag(page, "th", "Header row before button keyboard undo");

    await headerRowButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForFirstTableRowTag(page, "td", "Table header row button keyboard undo");

    await headerRowButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForFirstTableRowTag(page, "th", "Table header row button keyboard redo");
  });

  await runStep(results, "table header row keeps follow-up typing history separate", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>HeaderA</td><td>HeaderB</td></tr><tr><td>BodyA</td><td>BodyB</td></tr></tbody></table>");
    await reloadAfterSetup(page, ["HeaderA"], "Header row typing setup");
    await placeCursorAfterEditorText(page, "HeaderA");
    await clickButton(page, "Toggle header row");
    await waitForFirstTableRowTag(page, "th", "Header row before typing");

    await placeCursorAfterEditorText(page, "HeaderA");
    await page.keyboard.insertText(" tail");
    await waitForTableMatrix(page, [["HeaderA tail", "HeaderB"], ["BodyA", "BodyB"]], "Typed after header row toggle");

    await clickButton(page, "Undo");
    await waitForTableMatrix(page, [["HeaderA", "HeaderB"], ["BodyA", "BodyB"]], "Undo typed text after header row toggle");
    await waitForFirstTableRowTag(page, "th", "Undo typed text kept header row");

    await clickButton(page, "Redo");
    await waitForTableMatrix(page, [["HeaderA tail", "HeaderB"], ["BodyA", "BodyB"]], "Redo typed text after header row toggle");
    await waitForFirstTableRowTag(page, "th", "Redo typed text kept header row");
  });

  await runStep(results, "table delete button keyboard undo redo", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>DeleteWholeTable</td><td>SecondCell</td></tr></tbody></table><p>After table anchor</p>");
    await reloadAfterSetup(page, ["DeleteWholeTable", "After table anchor"], "Delete table button keyboard setup");
    await placeCursorAfterEditorText(page, "DeleteWholeTable");
    await clickButton(page, "Delete table");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Deleted table before button keyboard undo");

    await page.keyboard.press("Control+Z");
    await waitForTableMatrix(page, [["DeleteWholeTable", "SecondCell"]], "Table delete button keyboard undo");
    await waitForEditorHtml(page, /After table anchor/, true, "Table delete button keyboard undo kept anchor");

    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Table delete button keyboard redo");
    await waitForEditorHtml(page, /After table anchor/, true, "Table delete button keyboard redo kept anchor");
  });

  await runStep(results, "table delete keeps follow-up typing history separate", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>DeleteTableCell</td><td>KeepCell</td></tr></tbody></table><p>After table anchor</p>");
    await reloadAfterSetup(page, ["DeleteTableCell", "After table anchor"], "Delete table typing setup");
    await placeCursorAfterEditorText(page, "DeleteTableCell");
    await clickButton(page, "Delete table");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Deleted table before typing");

    await placeCursorAfterEditorText(page, "After table anchor");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, /After table anchor tail/, true, "Typed after deleted table");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /After table anchor tail/, false, "Undo typed text after deleted table");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Undo typed text kept table deleted");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /After table anchor tail/, true, "Redo typed text after deleted table");
    await waitForEditorHtml(page, /<table[\s>]/, false, "Redo typed text kept table deleted");
  });

  await runStep(results, "table cell rich toolbar edits survive reload", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<table><tbody><tr><td>Cell Alpha</td><td>Cell Beta</td></tr></tbody></table><p>After table body</p>");

    await selectEditorText(page, "Cell Alpha");
    await clickButton(page, "Bold");
    await clickButton(page, "Italic");
    await page.getByLabel("Text color").fill("#225588");
    await page.getByLabel("Highlight color").fill("#ffeeaa");
    await applyToolbarLink(page, "https://example.com/cell");

    let tableMarkup = await firstTableHtml(page);
    assertIncludes(tableMarkup, /<(strong|b)[\s\S]*Cell Alpha[\s\S]*<\/(strong|b)>/, "Table cell bold");
    assertIncludes(tableMarkup, /<(em|i)[\s\S]*Cell Alpha[\s\S]*<\/(em|i)>/, "Table cell italic");
    assertIncludes(tableMarkup, /href="https:\/\/example\.com\/cell"/, "Table cell link");
    assertIncludes(tableMarkup, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))/, "Table cell text color");
    assertIncludes(tableMarkup, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))/, "Table cell highlight");

    await clickButton(page, "Undo");
    tableMarkup = await firstTableHtml(page);
    assertIncludes(tableMarkup, /<(strong|b)[\s\S]*Cell Alpha[\s\S]*<\/(strong|b)>/, "Table cell link undo kept bold");
    assertIncludes(tableMarkup, /<(em|i)[\s\S]*Cell Alpha[\s\S]*<\/(em|i)>/, "Table cell link undo kept italic");
    assertIncludes(tableMarkup, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))/, "Table cell link undo kept text color");
    assertIncludes(tableMarkup, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))/, "Table cell link undo kept highlight");
    if (/href="https:\/\/example\.com\/cell"/.test(tableMarkup)) {
      throw new Error(`Table cell link undo left link markup. DOM: ${tableMarkup}`);
    }

    await clickButton(page, "Redo");
    tableMarkup = await firstTableHtml(page);
    assertIncludes(tableMarkup, /href="https:\/\/example\.com\/cell"/, "Table cell link redo");
    assertIncludes(tableMarkup, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))/, "Table cell link redo kept text color");
    assertIncludes(tableMarkup, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))/, "Table cell link redo kept highlight");

    await placeCursorAfterEditorText(page, "Cell Beta");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").fill("Table cell footnote body");
    await clickButton(page, "Done");
    await waitForStoredProjectToInclude(page, ["Table cell footnote body", "https://example.com/cell"], "Table cell rich toolbar save");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    tableMarkup = await firstTableHtml(page);
    assertIncludes(tableMarkup, /<table[\s\S]*Cell Alpha[\s\S]*Cell Beta[\s\S]*<\/table>/, "Reloaded rich table cell structure");
    assertIncludes(tableMarkup, /<(strong|b)[\s\S]*Cell Alpha[\s\S]*<\/(strong|b)>/, "Reloaded table cell bold");
    assertIncludes(tableMarkup, /<(em|i)[\s\S]*Cell Alpha[\s\S]*<\/(em|i)>/, "Reloaded table cell italic");
    assertIncludes(tableMarkup, /href="https:\/\/example\.com\/cell"/, "Reloaded table cell link");
    assertIncludes(tableMarkup, /color:\s*(#225588|rgb\(34,\s*85,\s*136\))/, "Reloaded table cell text color");
    assertIncludes(tableMarkup, /background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))/, "Reloaded table cell highlight");
    assertIncludes(tableMarkup, /footnote-reference-node|data-type="footnote-ref"/, "Reloaded table cell footnote marker");
    await page.getByLabel("Chapter editor").locator("table").getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });
    const reloadedNoteText = await page.getByLabel("Footnote text").inputValue();
    if (reloadedNoteText !== "Table cell footnote body") {
      throw new Error(`Reloaded table cell footnote text was wrong: ${reloadedNoteText}`);
    }
    await clickButton(page, "Done");
  });

  await runStep(results, "clear formatting button", async (page) => {
    await resetEditor(page);
    await waitForToolbarButtonDisabled(page, "Clear formatting", true, "Clear formatting disabled on plain text");
    await clickButton(page, "Bold");
    await waitForToolbarButtonDisabled(page, "Clear formatting", false, "Clear formatting enabled for bold text");
    await clickButton(page, "Clear formatting");
    const afterClear = await html(page);
    if (/<(strong|b)[\s>]/.test(afterClear)) {
      throw new Error(`Clear formatting left bold markup. DOM: ${afterClear}`);
    }
    await waitForToolbarButtonDisabled(page, "Clear formatting", true, "Clear formatting disabled after clearing bold");

    await clickButton(page, "Undo");
    const afterClearUndo = await html(page);
    assertIncludes(afterClearUndo, "Alpha beta gamma", "Clear formatting undo preserved text");
    assertIncludes(afterClearUndo, /<(strong|b)[\s\S]*Alpha beta gamma[\s\S]*<\/(strong|b)>/, "Clear formatting undo restored bold");

    await clickButton(page, "Redo");
    const afterClearRedo = await html(page);
    assertIncludes(afterClearRedo, "Alpha beta gamma", "Clear formatting redo preserved text");
    if (/<(strong|b)[\s>]/.test(afterClearRedo)) {
      throw new Error(`Clear formatting redo restored bold markup. DOM: ${afterClearRedo}`);
    }

    await resetEditor(page, "Heading to clear");
    await page.getByLabel("Paragraph style").selectOption("h2");
    await waitForToolbarButtonDisabled(page, "Clear formatting", false, "Clear formatting enabled for heading text");
    await clickButton(page, "Clear formatting");
    await waitForEditorHtml(page, /<h2[\s>]/, false, "Heading cleared by clear formatting");
    await waitForToolbarButtonDisabled(page, "Clear formatting", true, "Clear formatting disabled after clearing heading");

    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<h2><strong><span style="font-size: 30pt; color: #c1121f">Styled heading</span></strong></h2><p style="text-align: right; line-height: 1.75; text-indent: 2em"><em><span style="background-color: #fff2a8">Indented paragraph</span></em></p>'
    );
    await selectEditorTextRange(page, "Styled", "paragraph");
    await waitForToolbarButtonDisabled(page, "Clear formatting", false, "Clear formatting enabled for multi-block selection");
    await clickButton(page, "Clear formatting");
    const multiBlockClear = await html(page);
    assertIncludes(multiBlockClear, "Styled heading", "Clear formatting multi-block heading text");
    assertIncludes(multiBlockClear, "Indented paragraph", "Clear formatting multi-block paragraph text");
    if (/<h2[\s>]|<(strong|b|em|i)[\s>]|font-size\s*:|color\s*:|background-color\s*:|text-align\s*:|line-height\s*:|text-indent\s*:/i.test(multiBlockClear)) {
      throw new Error(`Clear formatting left multi-block formatting. DOM: ${multiBlockClear}`);
    }
    await clickButton(page, "Undo");
    const undoMultiBlockClear = await html(page);
    assertIncludes(undoMultiBlockClear, /<h2[\s\S]*Styled heading[\s\S]*<\/h2>/, "Undo restored clear-formatting heading");
    assertIncludes(undoMultiBlockClear, /<(strong|b)[\s\S]*Styled heading[\s\S]*<\/(strong|b)>/, "Undo restored clear-formatting bold");
    assertIncludes(undoMultiBlockClear, /<(em|i)[\s\S]*Indented paragraph[\s\S]*<\/(em|i)>/, "Undo restored clear-formatting italic");
    assertIncludes(undoMultiBlockClear, /font-size\s*:\s*30pt/, "Undo restored clear-formatting font size");
    assertIncludes(undoMultiBlockClear, /color\s*:\s*(#c1121f|rgb\(193,\s*18,\s*31\))/, "Undo restored clear-formatting text color");
    assertIncludes(undoMultiBlockClear, /background-color\s*:\s*(#fff2a8|rgb\(255,\s*242,\s*168\))/, "Undo restored clear-formatting highlight");
    assertIncludes(undoMultiBlockClear, /text-align\s*:\s*right/, "Undo restored clear-formatting alignment");
    assertIncludes(undoMultiBlockClear, /line-height\s*:\s*1.75/, "Undo restored clear-formatting line height");
    assertIncludes(undoMultiBlockClear, /text-indent\s*:\s*2em/, "Undo restored clear-formatting indent");

    await clickButton(page, "Redo");
    const redoMultiBlockClear = await html(page);
    assertIncludes(redoMultiBlockClear, "Styled heading", "Redo clear formatting heading text");
    assertIncludes(redoMultiBlockClear, "Indented paragraph", "Redo clear formatting paragraph text");
    if (/<h2[\s>]|<(strong|b|em|i)[\s>]|font-size\s*:|color\s*:|background-color\s*:|text-align\s*:|line-height\s*:|text-indent\s*:/i.test(redoMultiBlockClear)) {
      throw new Error(`Redo clear formatting left multi-block formatting. DOM: ${redoMultiBlockClear}`);
    }
  });

  await runStep(results, "clear formatting button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Clear focus plain");
    await selectEditorText(page, "Clear focus");
    await clickButton(page, "Bold");
    await page.getByLabel("Font size").selectOption("30pt");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Clear focus[\s\S]*<\/(strong|b)>/, true, "Clear formatting focus setup bold");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Clear formatting focus setup font size");

    const clearButton = page.getByRole("button", { name: "Clear formatting", exact: true });
    await clearButton.focus();
    const clearButtonHasFocus = await clearButton.evaluate((button) => document.activeElement === button);
    if (!clearButtonHasFocus) {
      throw new Error("Clear formatting button did not receive focus for keyboard history coverage");
    }
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /font-size:\s*30pt/, false, "Clear formatting focus keyboard undo removed font size");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Clear focus[\s\S]*<\/(strong|b)>/, true, "Clear formatting focus keyboard undo kept bold");

    await clearButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Clear formatting focus keyboard redo restored font size");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Clear focus[\s\S]*<\/(strong|b)>/, true, "Clear formatting focus keyboard redo kept bold");
  });

  await runStep(results, "clear formatting controls new cursor input", async (page) => {
    await resetEditor(page, "Styled Plain");
    await selectEditorText(page, "Styled");
    await clickButton(page, "Bold");
    await page.getByLabel("Font size").selectOption("30pt");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Styled[\s\S]*<\/(strong|b)>/, true, "Clear cursor input setup bold");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Clear cursor input setup font size");

    await page.keyboard.press("ArrowRight");
    await waitForToolbarButtonDisabled(page, "Clear formatting", false, "Clear formatting enabled at styled cursor");
    await clickButton(page, "Clear formatting");
    await page.keyboard.insertText(" new");
    const afterClearInput = await html(page);
    const text = await page.getByLabel("Chapter editor").evaluate((node) => node.textContent ?? "");
    if (!text.includes("Styled new Plain")) {
      throw new Error(`Clear formatting cursor input text was wrong: ${text}`);
    }
    if (/<(strong|b)[\s>]|font-size\s*:/.test(afterClearInput)) {
      throw new Error(`Clear formatting left the adjacent run or new cursor input styled. DOM: ${afterClearInput}`);
    }
  });

  await runStep(results, "clear formatting keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Styled Plain");
    await selectEditorText(page, "Styled");
    await clickButton(page, "Bold");
    await page.getByLabel("Font size").selectOption("30pt");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Styled[\s\S]*<\/(strong|b)>/, true, "Clear formatting follow-up setup bold");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Clear formatting follow-up setup font size");

    await selectEditorText(page, "Styled");
    await clickButton(page, "Clear formatting");
    const afterClear = await html(page);
    if (/<(strong|b)[\s\S]*Styled[\s\S]*<\/(strong|b)>|font-size:\s*30pt/.test(afterClear)) {
      throw new Error(`Clear formatting follow-up setup still had styles. DOM: ${afterClear}`);
    }

    await placeCursorAfterEditorText(page, "Styled");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Styled tail Plain", true, "Typed after clear formatting");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    if (/<(strong|b)[\s\S]*Styled[\s\S]*<\/(strong|b)>|font-size:\s*30pt/.test(afterUndo)) {
      throw new Error(`Clear formatting follow-up typing undo restored cleared styles. DOM: ${afterUndo}`);
    }
    if (/tail/.test(afterUndo)) {
      throw new Error(`Clear formatting follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    if (/<(strong|b)[\s\S]*Styled[\s\S]*<\/(strong|b)>|font-size:\s*30pt/.test(afterRedo)) {
      throw new Error(`Clear formatting follow-up typing redo restored cleared styles. DOM: ${afterRedo}`);
    }
    assertIncludes(afterRedo, "Styled tail Plain", "Clear formatting follow-up typing redo restored text");
  });

  await runStep(results, "clear formatting preserves list quote and table containers", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      [
        '<ul><li><strong><span style="font-size: 22pt; color: #336699">Styled list clear</span></strong></li></ul>',
        '<blockquote><p><em><span style="background-color: #fff2a8">Styled quote clear</span></em></p></blockquote>',
        '<table><tbody><tr><td><strong><span style="font-family: Georgia; color: #993333">Styled cell clear</span></strong></td></tr></tbody></table>'
      ].join("")
    );

    for (const text of ["Styled list clear", "Styled quote clear", "Styled cell clear"]) {
      await selectEditorText(page, text);
      await waitForToolbarButtonDisabled(page, "Clear formatting", false, `${text} clear formatting enabled`);
      await clickButton(page, "Clear formatting");
    }

    const afterClear = await html(page);
    assertIncludes(afterClear, /<ul[\s\S]*Styled list clear[\s\S]*<\/ul>/, "Clear formatting preserved list container");
    assertIncludes(afterClear, /<blockquote[\s\S]*Styled quote clear[\s\S]*<\/blockquote>/, "Clear formatting preserved quote container");
    assertIncludes(afterClear, /<table[\s\S]*Styled cell clear[\s\S]*<\/table>/, "Clear formatting preserved table container");
    if (/<(strong|b|em|i)[\s>]|font-size\s*:|color\s*:|background-color\s*:|font-family\s*:/i.test(afterClear)) {
      throw new Error(`Clear formatting left inline styles inside containers. DOM: ${afterClear}`);
    }
  });

  await runStep(results, "clear formatting preserves containers across mixed selection", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      [
        '<p><strong><span style="font-size: 24pt; color: #224466">Plain mixed clear</span></strong></p>',
        '<ul><li><em><span style="background-color: #ffeeaa">List mixed clear</span></em></li></ul>',
        '<blockquote><p><strong><span style="color: #993333">Quote mixed clear</span></strong></p></blockquote>',
        '<table><tbody><tr><td><em><span style="font-family: Georgia">Cell mixed clear</span></em></td></tr></tbody></table>'
      ].join("")
    );

    await selectEditorTextRange(page, "Plain mixed", "Cell mixed clear");
    await waitForToolbarButtonDisabled(page, "Clear formatting", false, "Mixed structure clear formatting enabled");
    await clickButton(page, "Clear formatting");

    const afterClear = await html(page);
    assertIncludes(afterClear, /<p[^>]*>Plain mixed clear<\/p>/, "Mixed clear kept plain paragraph");
    assertIncludes(afterClear, /<ul[\s\S]*List mixed clear[\s\S]*<\/ul>/, "Mixed clear preserved list container");
    assertIncludes(afterClear, /<blockquote[\s\S]*Quote mixed clear[\s\S]*<\/blockquote>/, "Mixed clear preserved quote container");
    assertIncludes(afterClear, /<table[\s\S]*Cell mixed clear[\s\S]*<\/table>/, "Mixed clear preserved table container");
    if (/<(strong|b|em|i)[\s>]|font-size\s*:|color\s*:|background-color\s*:|font-family\s*:/i.test(afterClear)) {
      throw new Error(`Mixed clear left inline styles. DOM: ${afterClear}`);
    }
  });

  await runStep(results, "insert link button", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://example.com");
    const afterLink = await html(page);
    assertIncludes(afterLink, /<a[^>]+href="https:\/\/example\.com"[^>]*>beta<\/a>/, "Insert link");
    if (/https:\/\/example\.com/.test((await page.getByLabel("Chapter editor").textContent()) ?? "")) {
      throw new Error(`Insert link inserted the URL as body text. DOM: ${afterLink}`);
    }

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    if (/<a[\s>]/.test(afterUndo)) {
      throw new Error(`Insert link undo left anchor markup. DOM: ${afterUndo}`);
    }
    assertIncludes(afterUndo, "Alpha beta gamma", "Insert link undo text");

    await clickButton(page, "Redo");
    assertIncludes(await html(page), /<a[^>]+href="https:\/\/example\.com"[^>]*>beta<\/a>/, "Insert link redo");
  });

  await runStep(results, "insert link keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://example.com");
    await placeCursorAfterEditorText(page, "gamma");
    await page.keyboard.insertText(" tail");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    const afterUndoText = await page.getByLabel("Chapter editor").evaluate((node) => node.textContent ?? "");
    assertIncludes(afterUndo, /<a[^>]+href="https:\/\/example\.com"[^>]*>beta<\/a>/, "Link follow-up typing undo kept link");
    assertIncludes(afterUndoText, "Alpha beta gamma", "Link follow-up typing undo removed tail");
    if (/tail/.test(afterUndo)) {
      throw new Error(`Link follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /<a[^>]+href="https:\/\/example\.com"[^>]*>beta<\/a>/, "Link follow-up typing redo kept link");
    assertIncludes(afterRedo, "gamma tail", "Link follow-up typing redo restored tail");
  });

  await runStep(results, "insert link at empty cursor", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await placeCursorAfterEditorText(page, "Alpha ");
    await applyToolbarLink(page, "https://example.com/blank");
    const afterLink = await html(page);
    assertIncludes(
      afterLink,
      /Alpha <a[^>]+href="https:\/\/example\.com\/blank"[^>]*>https:\/\/example\.com\/blank<\/a>beta gamma/,
      "Empty cursor link insertion"
    );
    await clickButton(page, "Undo");
    const afterInsertUndo = await html(page);
    if (/<a[\s>]/.test(afterInsertUndo) || /https:\/\/example\.com\/blank/.test(afterInsertUndo)) {
      throw new Error(`Empty cursor link undo left inserted link. DOM: ${afterInsertUndo}`);
    }
    assertIncludes(afterInsertUndo, "Alpha beta gamma", "Empty cursor link undo preserved original text");

    await clickButton(page, "Redo");
    assertIncludes(
      await html(page),
      /Alpha <a[^>]+href="https:\/\/example\.com\/blank"[^>]*>https:\/\/example\.com\/blank<\/a>beta gamma/,
      "Empty cursor link redo restored insertion"
    );

    await page.keyboard.insertText(" plain");
    const afterPlainInput = await html(page);
    const afterPlainText = await page.getByLabel("Chapter editor").evaluate((node) => node.textContent ?? "");
    assertIncludes(afterPlainText, "https://example.com/blank plainbeta", "Empty cursor link follow-up text");
    assertIncludes(
      afterPlainInput,
      /<a[^>]+href="https:\/\/example\.com\/blank"[^>]*>https:\/\/example\.com\/blank<\/a> plainbeta/,
      "Empty cursor link follow-up markup"
    );
    if (/<a[^>]+href="https:\/\/example\.com\/blank"[^>]*>https:\/\/example\.com\/blank plain<\/a>/.test(afterPlainInput)) {
      throw new Error(`Empty cursor link kept ordinary follow-up text linked. DOM: ${afterPlainInput}`);
    }
  });

  await runStep(results, "insert link at empty cursor keyboard history", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await placeCursorAfterEditorText(page, "Alpha ");
    await applyToolbarLink(page, "https://example.com/key");
    assertIncludes(
      await html(page),
      /Alpha <a[^>]+href="https:\/\/example\.com\/key"[^>]*>https:\/\/example\.com\/key<\/a>beta gamma/,
      "Empty cursor keyboard link insertion"
    );

    await page.keyboard.press("Control+Z");
    const afterKeyboardUndo = await html(page);
    if (/<a[\s>]/.test(afterKeyboardUndo) || /https:\/\/example\.com\/key/.test(afterKeyboardUndo)) {
      throw new Error(`Empty cursor keyboard undo left inserted link. DOM: ${afterKeyboardUndo}`);
    }
    assertIncludes(afterKeyboardUndo, "Alpha beta gamma", "Empty cursor keyboard undo preserved original text");

    await page.keyboard.press("Control+Y");
    assertIncludes(
      await html(page),
      /Alpha <a[^>]+href="https:\/\/example\.com\/key"[^>]*>https:\/\/example\.com\/key<\/a>beta gamma/,
      "Empty cursor keyboard redo restored insertion"
    );

    await page.keyboard.insertText(" plain");
    const afterPlainInput = await html(page);
    assertIncludes(
      afterPlainInput,
      /<a[^>]+href="https:\/\/example\.com\/key"[^>]*>https:\/\/example\.com\/key<\/a> plainbeta/,
      "Empty cursor keyboard redo follow-up markup"
    );
    if (/<a[^>]+href="https:\/\/example\.com\/key"[^>]*>https:\/\/example\.com\/key plain<\/a>/.test(afterPlainInput)) {
      throw new Error(`Empty cursor keyboard redo kept ordinary follow-up text linked. DOM: ${afterPlainInput}`);
    }
  });

  await runStep(results, "insert link button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await placeCursorAfterEditorText(page, "Alpha ");
    await applyToolbarLink(page, "https://example.com/focus");
    assertIncludes(
      await html(page),
      /Alpha <a[^>]+href="https:\/\/example\.com\/focus"[^>]*>https:\/\/example\.com\/focus<\/a>beta gamma/,
      "Insert link focus keyboard setup"
    );

    const insertLinkButton = page.getByRole("button", { name: "Insert link", exact: true });
    await insertLinkButton.focus();
    await page.keyboard.press("Control+Z");
    const afterKeyboardUndo = await html(page);
    if (/<a[\s>]/.test(afterKeyboardUndo) || /https:\/\/example\.com\/focus/.test(afterKeyboardUndo)) {
      throw new Error(`Insert link button focus keyboard undo left inserted link. DOM: ${afterKeyboardUndo}`);
    }
    assertIncludes(afterKeyboardUndo, "Alpha beta gamma", "Insert link button focus keyboard undo preserved text");

    await insertLinkButton.focus();
    await page.keyboard.press("Control+Y");
    assertIncludes(
      await html(page),
      /Alpha <a[^>]+href="https:\/\/example\.com\/focus"[^>]*>https:\/\/example\.com\/focus<\/a>beta gamma/,
      "Insert link button focus keyboard redo restored link"
    );
  });

  await runStep(results, "insert link at empty cursor enter boundary", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await placeCursorAfterEditorText(page, "Alpha ");
    await applyToolbarLink(page, "https://example.com/enter");
    assertIncludes(
      await html(page),
      /Alpha <a[^>]+href="https:\/\/example\.com\/enter"[^>]*>https:\/\/example\.com\/enter<\/a>beta gamma/,
      "Empty cursor enter boundary link insertion"
    );

    await page.keyboard.press("Enter");
    await page.keyboard.insertText("New paragraph");
    const afterEnterInput = await html(page);
    assertIncludes(afterEnterInput, "New paragraph", "Empty cursor enter boundary typed text");
    if (/<a[^>]+href="https:\/\/example\.com\/enter"[^>]*>[\s\S]*New paragraph[\s\S]*<\/a>/.test(afterEnterInput)) {
      throw new Error(`Empty cursor link extended across Enter. DOM: ${afterEnterInput}`);
    }
  });

  await runStep(results, "link editor closes when body selection changes", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });

    await selectEditorText(page, "gamma");
    await page.getByLabel("Link URL").waitFor({ state: "hidden", timeout: 5000 });
    const afterSelectionChange = await html(page);
    if (/<a[\s>]/.test(afterSelectionChange)) {
      throw new Error(`Changing selection while link editor was open created a link. DOM: ${afterSelectionChange}`);
    }
  });

  await runStep(results, "link input keyboard undo stays in input", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await placeCursorAfterEditorText(page, "gamma");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Alpha beta gamma tail", true, "Link input keyboard undo editor history setup");

    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    const input = page.getByLabel("Link URL");
    await input.waitFor({ state: "visible", timeout: 5000 });
    await input.click();
    await page.keyboard.insertText("https://input.example");
    await waitForToolbarInputValue(page, "Link URL", "https://input.example", "Link input before keyboard undo");

    await page.keyboard.press("Control+Z");
    await waitForToolbarInputValue(page, "Link URL", "", "Link input keyboard undo cleared input");
    await waitForEditorHtml(page, "Alpha beta gamma tail", true, "Link input keyboard undo preserved editor text");

    await page.keyboard.press("Control+Y");
    await waitForToolbarInputValue(page, "Link URL", "https://input.example", "Link input keyboard redo restored input");
    await waitForEditorHtml(page, "Alpha beta gamma tail", true, "Link input keyboard redo preserved editor text");
  });

  await runStep(results, "apply link button focus keyboard history", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await reloadAfterSetup(page, ["Alpha beta gamma"], "Apply link button focus history setup");
    await placeCursorAfterEditorText(page, "gamma");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Alpha beta gamma tail", true, "Apply link button focus typed text setup");

    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    const input = page.getByLabel("Link URL");
    await input.waitFor({ state: "visible", timeout: 5000 });
    await input.fill("https://apply-focus.example");
    await waitForToolbarInputValue(page, "Link URL", "https://apply-focus.example", "Apply link button focus URL");
    const applyLinkButton = page.getByRole("button", { name: "Apply link", exact: true });
    await applyLinkButton.focus();
    const applyLinkHasFocus = await applyLinkButton.evaluate((button) => document.activeElement === button);
    if (!applyLinkHasFocus) {
      throw new Error("Apply link button did not receive focus for keyboard history coverage");
    }

    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Alpha beta gamma tail", false, "Apply link focus keyboard undo removed typed text");
    await waitForEditorHtml(page, "Alpha beta gamma", true, "Apply link focus keyboard undo restored original text");
    await waitForEditorHtml(page, "https://apply-focus.example", false, "Apply link focus keyboard undo did not apply link");

    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    await input.waitFor({ state: "visible", timeout: 5000 });
    await input.fill("https://apply-focus.example");
    await applyLinkButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, "Alpha beta gamma tail", true, "Apply link focus keyboard redo restored typed text");
    await waitForEditorHtml(page, "https://apply-focus.example", false, "Apply link focus keyboard redo did not apply link");
  });

  await runStep(results, "edit link button", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://old.example");
    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    const input = page.getByLabel("Link URL");
    await input.waitFor({ state: "visible", timeout: 5000 });
    const currentValue = await input.inputValue();
    if (currentValue !== "https://old.example") {
      throw new Error(`Link editor did not preload current href. Value: ${currentValue}`);
    }
    await input.fill("https://new.example");
    await clickButton(page, "Apply link");
    const afterEdit = await html(page);
    assertIncludes(afterEdit, /<a[^>]+href="https:\/\/new\.example"[^>]*>beta<\/a>/, "Edit link");
    if (/old\.example/.test(afterEdit)) {
      throw new Error(`Edit link left the old href. DOM: ${afterEdit}`);
    }

    await clickButton(page, "Undo");
    assertIncludes(await html(page), /<a[^>]+href="https:\/\/old\.example"[^>]*>beta<\/a>/, "Edit link undo");

    await clickButton(page, "Redo");
    assertIncludes(await html(page), /<a[^>]+href="https:\/\/new\.example"[^>]*>beta<\/a>/, "Edit link redo");
  });

  await runStep(results, "edit link apply button focus keyboard history", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://old-focus.example");
    await reloadAfterSetup(page, ["https://old-focus.example", "Alpha beta gamma"], "Edit link apply button focus history setup");
    await placeCursorAfterEditorText(page, "gamma");
    await page.keyboard.insertText(" tail");
    await waitForEditorText(page, "Alpha beta gamma tail", true, "Edit link apply button focus typed text setup");

    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    const input = page.getByLabel("Link URL");
    await input.waitFor({ state: "visible", timeout: 5000 });
    await input.fill("https://new-focus.example");
    await waitForToolbarInputValue(page, "Link URL", "https://new-focus.example", "Edit link apply focus URL");
    const applyLinkButton = page.getByRole("button", { name: "Apply link", exact: true });
    await applyLinkButton.focus();
    const applyLinkHasFocus = await applyLinkButton.evaluate((button) => document.activeElement === button);
    if (!applyLinkHasFocus) {
      throw new Error("Edit link Apply link button did not receive focus for keyboard history coverage");
    }

    await page.keyboard.press("Control+Z");
    await waitForEditorText(page, "Alpha beta gamma tail", false, "Edit link apply focus keyboard undo removed typed text");
    await waitForEditorText(page, "Alpha beta gamma", true, "Edit link apply focus keyboard undo restored original text");
    await waitForEditorHtml(
      page,
      /<a[^>]+href="https:\/\/old-focus\.example"[^>]*>beta<\/a>/,
      true,
      "Edit link apply focus keyboard undo preserved old link"
    );
    await waitForEditorHtml(page, "https://new-focus.example", false, "Edit link apply focus keyboard undo did not apply new href");

    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    await input.waitFor({ state: "visible", timeout: 5000 });
    await input.fill("https://new-focus.example");
    await applyLinkButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorText(page, "Alpha beta gamma tail", true, "Edit link apply focus keyboard redo restored typed text");
    await waitForEditorHtml(
      page,
      /<a[^>]+href="https:\/\/old-focus\.example"[^>]*>beta<\/a>/,
      true,
      "Edit link apply focus keyboard redo preserved old link"
    );
    await waitForEditorHtml(page, "https://new-focus.example", false, "Edit link apply focus keyboard redo did not apply new href");
  });

  await runStep(results, "edit link keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://old.example");
    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").fill("https://new.example");
    await clickButton(page, "Apply link");
    await placeCursorAfterEditorText(page, "gamma");
    await page.keyboard.insertText(" tail");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /<a[^>]+href="https:\/\/new\.example"[^>]*>beta<\/a>/, "Edited link follow-up typing undo kept new href");
    if (/tail/.test(afterUndo)) {
      throw new Error(`Edited link follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /<a[^>]+href="https:\/\/new\.example"[^>]*>beta<\/a>/, "Edited link follow-up typing redo kept new href");
    assertIncludes(afterRedo, "gamma tail", "Edited link follow-up typing redo restored text");
  });

  await runStep(results, "edit link respects expanded user selection", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://old.example");

    await selectEditorTextRange(page, "beta", "gamma");
    await clickButton(page, "Insert link");
    const input = page.getByLabel("Link URL");
    await input.waitFor({ state: "visible", timeout: 5000 });
    await input.fill("https://expanded.example");
    await clickButton(page, "Apply link");

    const afterEdit = await html(page);
    assertIncludes(afterEdit, /<a[^>]+href="https:\/\/expanded\.example"[^>]*>beta gamma<\/a>/, "Expanded link edit follows selection");
    if (/https:\/\/old\.example/.test(afterEdit)) {
      throw new Error(`Expanded link edit left the old href. DOM: ${afterEdit}`);
    }
  });

  await runStep(results, "remove link button", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://example.com");
    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    await clickButton(page, "Remove link");
    const afterRemove = await html(page);
    if (/<a[\s>]/.test(afterRemove)) {
      throw new Error(`Remove link left anchor markup. DOM: ${afterRemove}`);
    }
    assertIncludes(afterRemove, "Alpha beta gamma", "Remove link text");

    await clickButton(page, "Undo");
    assertIncludes(await html(page), /<a[^>]+href="https:\/\/example\.com"[^>]*>beta<\/a>/, "Remove link undo");

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    if (/<a[\s>]/.test(afterRedo)) {
      throw new Error(`Remove link redo left anchor markup. DOM: ${afterRedo}`);
    }
    assertIncludes(afterRedo, "Alpha beta gamma", "Remove link redo text");
  });

  await runStep(results, "remove link button focus keyboard history", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://remove-focus.example");
    await reloadAfterSetup(page, ["https://remove-focus.example", "Alpha beta gamma"], "Remove link button focus history setup");
    await placeCursorAfterEditorText(page, "gamma");
    await page.keyboard.insertText(" tail");
    await waitForEditorText(page, "Alpha beta gamma tail", true, "Remove link button focus typed text setup");

    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
    const removeLinkButton = page.getByRole("button", { name: "Remove link", exact: true });
    await removeLinkButton.focus();
    const removeLinkHasFocus = await removeLinkButton.evaluate((button) => document.activeElement === button);
    if (!removeLinkHasFocus) {
      throw new Error("Remove link button did not receive focus for keyboard history coverage");
    }

    await page.keyboard.press("Control+Z");
    await waitForEditorText(page, "Alpha beta gamma tail", false, "Remove link focus keyboard undo removed typed text");
    await waitForEditorText(page, "Alpha beta gamma", true, "Remove link focus keyboard undo restored original text");
    await waitForEditorHtml(
      page,
      /<a[^>]+href="https:\/\/remove-focus\.example"[^>]*>beta<\/a>/,
      true,
      "Remove link focus keyboard undo did not remove link"
    );

    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
    await removeLinkButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorText(page, "Alpha beta gamma tail", true, "Remove link focus keyboard redo restored typed text");
    await waitForEditorHtml(
      page,
      /<a[^>]+href="https:\/\/remove-focus\.example"[^>]*>beta<\/a>/,
      true,
      "Remove link focus keyboard redo did not remove link"
    );
  });

  await runStep(results, "remove link keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://example.com");
    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    await clickButton(page, "Remove link");
    await placeCursorAfterEditorText(page, "gamma");
    await page.keyboard.insertText(" tail");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    if (/<a[\s>]/.test(afterUndo)) {
      throw new Error(`Remove link follow-up typing undo restored link markup. DOM: ${afterUndo}`);
    }
    if (/tail/.test(afterUndo)) {
      throw new Error(`Remove link follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }
    assertIncludes(await page.getByLabel("Chapter editor").evaluate((node) => node.textContent ?? ""), "Alpha beta gamma", "Remove link follow-up typing undo text");

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    if (/<a[\s>]/.test(afterRedo)) {
      throw new Error(`Remove link follow-up typing redo restored link markup. DOM: ${afterRedo}`);
    }
    assertIncludes(await page.getByLabel("Chapter editor").evaluate((node) => node.textContent ?? ""), "Alpha beta gamma tail", "Remove link follow-up typing redo text");
  });

  await runStep(results, "toolbar link edits survive reload", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await applyToolbarLink(page, "https://example.com");
    assertIncludes(await html(page), /<a[^>]+href="https:\/\/example\.com"[^>]*>beta<\/a>/, "Link before reload");

    await reloadAfterSetup(page, ["https://example.com", "Alpha beta gamma"], "Toolbar link reload setup");
    assertIncludes(await html(page), /<a[^>]+href="https:\/\/example\.com"[^>]*>beta<\/a>/, "Reloaded toolbar link");

    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    const input = page.getByLabel("Link URL");
    await input.waitFor({ state: "visible", timeout: 5000 });
    await input.fill("https://edited.example");
    await clickButton(page, "Apply link");
    assertIncludes(await html(page), /<a[^>]+href="https:\/\/edited\.example"[^>]*>beta<\/a>/, "Edited reloaded toolbar link");

    await reloadAfterSetup(page, ["https://edited.example", "Alpha beta gamma"], "Edited toolbar link reload setup");
    const afterEditReload = await html(page);
    assertIncludes(afterEditReload, /<a[^>]+href="https:\/\/edited\.example"[^>]*>beta<\/a>/, "Edited toolbar link reload");
    if (/https:\/\/example\.com/.test(afterEditReload)) {
      throw new Error(`Old toolbar link href survived edit reload. DOM: ${afterEditReload}`);
    }

    await placeCursorInFirstEditorLink(page);
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
    await clickButton(page, "Remove link");
    const afterRemove = await html(page);
    if (/<a[\s>]/.test(afterRemove)) {
      throw new Error(`Reloaded toolbar link removal left anchor markup. DOM: ${afterRemove}`);
    }
    assertIncludes(afterRemove, "Alpha beta gamma", "Reloaded toolbar link removal text");

    await reloadAfterSetup(page, ["Alpha beta gamma"], "Removed toolbar link reload setup");
    const afterSecondReload = await html(page);
    if (/<a[\s>]|https:\/\/edited\.example|https:\/\/example\.com/.test(afterSecondReload)) {
      throw new Error(`Removed toolbar link returned after reload. DOM: ${afterSecondReload}`);
    }
    assertIncludes(afterSecondReload, "Alpha beta gamma", "Removed toolbar link reload text");
  });

  await runStep(results, "link validation popover", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    const input = page.getByLabel("Link URL");
    await input.waitFor({ state: "visible", timeout: 5000 });

    await waitForToolbarButtonDisabled(page, "Apply link", true, "Apply link starts disabled");

    for (const unsafeHref of ["   ", "java\nscript:alert(1)", "data:text/html,hi", "vbscript:msgbox(1)", "file:///secret.txt"]) {
      await input.fill(unsafeHref);
      await waitForToolbarButtonDisabled(page, "Apply link", true, `Apply link rejects ${unsafeHref.trim() || "blank href"}`);
    }

    await input.fill("https://safe.example");
    await waitForToolbarButtonDisabled(page, "Apply link", false, "Apply link accepts safe href");
    await clickButton(page, "Apply link");
    assertIncludes(await html(page), /<a[^>]+href="https:\/\/safe\.example"[^>]*>beta<\/a>/, "Safe link validation apply");
  });

  await runStep(results, "search and link close buttons", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("beta");
    await clickButton(page, "Close search");
    await page.waitForFunction(() => !document.querySelector(".find-replace-popover.visible"));
    await placeCursorAfterEditorText(page, "gamma");
    await page.keyboard.insertText(" delta");
    await waitForEditorHtml(page, "Alpha beta gamma delta", true, "Editor input after closing search");

    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
    await clickButton(page, "Close link editor");
    await page.getByLabel("Link URL").waitFor({ state: "hidden", timeout: 5000 });
    await placeCursorAfterEditorText(page, "delta");
    await page.keyboard.insertText(" end");
    await waitForEditorHtml(page, "Alpha beta gamma delta end", true, "Editor input after closing link editor");
  });

  await runStep(results, "popover close button focus keyboard history", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await reloadAfterSetup(page, ["Alpha beta gamma"], "Popover close button focus history setup");
    await placeCursorAfterEditorText(page, "gamma");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Alpha beta gamma tail", true, "Popover close button focus typed text setup");

    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Close search focus query");
    const closeSearchButton = page.getByRole("button", { name: "Close search", exact: true });
    await closeSearchButton.focus();
    const closeSearchHasFocus = await closeSearchButton.evaluate((button) => document.activeElement === button);
    if (!closeSearchHasFocus) {
      throw new Error("Close search button did not receive focus for keyboard history coverage");
    }
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Alpha beta gamma tail", false, "Close search focus keyboard undo removed typed text");
    await waitForEditorHtml(page, "Alpha beta gamma", true, "Close search focus keyboard undo restored original text");

    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
    const closeLinkButton = page.getByRole("button", { name: "Close link editor", exact: true });
    await closeLinkButton.focus();
    const closeLinkHasFocus = await closeLinkButton.evaluate((button) => document.activeElement === button);
    if (!closeLinkHasFocus) {
      throw new Error("Close link editor button did not receive focus for keyboard history coverage");
    }
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, "Alpha beta gamma tail", true, "Close link focus keyboard redo restored typed text");
  });

  await runStep(results, "close search dirty inputs focus keyboard history", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await reloadAfterSetup(page, ["Alpha beta Alpha"], "Close search dirty inputs focus history setup");
    await placeCursorAfterEditorText(page, "beta");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Alpha beta tail Alpha", true, "Close search dirty inputs typed text setup");

    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await page.getByLabel("Replace text").fill("Omega");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Close search dirty inputs find value");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Close search dirty inputs replace value");

    const closeSearchButton = page.getByRole("button", { name: "Close search", exact: true });
    await closeSearchButton.focus();
    const closeSearchHasFocus = await closeSearchButton.evaluate((button) => document.activeElement === button);
    if (!closeSearchHasFocus) {
      throw new Error("Close search button did not receive focus with pending find and replace input values");
    }

    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Alpha beta tail Alpha", false, "Close search dirty inputs keyboard undo removed typed text");
    await waitForEditorHtml(page, "Alpha beta Alpha", true, "Close search dirty inputs keyboard undo restored original text");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Close search dirty inputs keyboard undo kept find value");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Close search dirty inputs keyboard undo kept replace value");

    await closeSearchButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, "Alpha beta tail Alpha", true, "Close search dirty inputs keyboard redo restored typed text");
    await waitForEditorHtml(page, "Omega", false, "Close search dirty inputs keyboard redo did not apply replacement");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Close search dirty inputs keyboard redo kept find value");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Close search dirty inputs keyboard redo kept replace value");
  });

  await runStep(results, "search closes link editor", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
    await clickButton(page, "Find and replace");
    await page.getByLabel("Link URL").waitFor({ state: "hidden", timeout: 5000 });
    await page.getByLabel("Find text").waitFor({ state: "visible", timeout: 5000 });
  });

  await runStep(results, "body context changes close link editor", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
    await clickButton(page, "Read");
    await page.getByLabel("Link URL").waitFor({ state: "hidden", timeout: 5000 });

    await clickButton(page, "Chapter");
    await page.getByLabel("Chapter editor").click();
    await selectEditorText(page, "beta");
    await clickButton(page, "Insert link");
    await page.getByLabel("Link URL").waitFor({ state: "visible", timeout: 5000 });
    await page.getByLabel("Chapter title").click();
    await page.getByLabel("Link URL").waitFor({ state: "hidden", timeout: 5000 });
  });

  await runStep(results, "body context changes close find replace", async (page) => {
    await resetEditor(page, "Alpha beta gamma");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("beta");
    await clickButton(page, "Read");
    await page.getByLabel("Find text").waitFor({ state: "hidden", timeout: 5000 });

    await page.keyboard.press(`${modKey}+F`);
    await page.getByLabel("Find text").waitFor({ state: "hidden", timeout: 5000 });

    await clickButton(page, "Chapter");
    await page.getByLabel("Chapter editor").click();
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").waitFor({ state: "visible", timeout: 5000 });
    await page.getByLabel("Chapter title").click();
    await page.getByLabel("Find text").waitFor({ state: "hidden", timeout: 5000 });
  });

  await runStep(results, "paste cleanup unsafe html", async (page) => {
    await resetEditor(page, "Before paste");
    await pasteHtmlIntoEditor(
      page,
      '<p onclick="steal()">Pasted <script>alert(1)</script><a href="java\nscript:alert(1)">bad</a><a href="https://example.com" data-block-id="foreign">good</a><span style="font-size: 18pt; position: fixed; color: #123456">style</span></p>'
    );
    const afterPaste = await html(page);
    assertIncludes(afterPaste, "Pasted", "Paste text");
    assertIncludes(afterPaste, 'href="https://example.com"', "Safe pasted link");
    assertIncludes(afterPaste, /font-size:\s*18pt/, "Safe pasted font size");
    if (/<script|onclick|java\nscript|alert\(1\)|position:\s*fixed|data-block-id="foreign"/i.test(afterPaste)) {
      throw new Error(`Paste cleanup left unsafe HTML. DOM: ${afterPaste}`);
    }
    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    if (/Pasted|example\.com|font-size:\s*18pt/i.test(afterUndo)) {
      throw new Error(`Paste cleanup was not undone in one step. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, "Pasted", "Paste cleanup redo text");
    assertIncludes(afterRedo, 'href="https://example.com"', "Paste cleanup redo safe link");
    assertIncludes(afterRedo, /font-size:\s*18pt/, "Paste cleanup redo font size");
    if (/<script|onclick|java\nscript|alert\(1\)|position:\s*fixed|data-block-id="foreign"/i.test(afterRedo)) {
      throw new Error(`Paste cleanup redo restored unsafe HTML. DOM: ${afterRedo}`);
    }
  });

  await runStep(results, "paste cleanup structural html survives undo redo reload", async (page) => {
    await resetEditor(page, "Before paste");
    await pasteHtmlIntoEditor(
      page,
      `
        <p onclick="steal()" style="font-size: 18pt; color: #123456; line-height: 1.75; position: fixed">
          Structural paragraph <script>alert(1)</script>
        </p>
        <ul onclick="steal-list()">
          <li data-block-id="foreign-list" style="background-color: #22cc88; font-size: 16pt">Structural list</li>
        </ul>
        <table onclick="steal-table()">
          <tbody>
            <tr>
              <td data-block-id="foreign-cell" style="font-size: 14pt; color: #c1121f; position: fixed">
                Structural cell <a href="java\nscript:alert(1)">bad</a>
              </td>
            </tr>
          </tbody>
        </table>
      `
    );

    const assertCleanStructuralPaste = (source, label) => {
      assertIncludes(source, /<p[\s\S]*Structural paragraph[\s\S]*<\/p>/, `${label} paragraph`);
      assertIncludes(source, /<ul[\s\S]*Structural list[\s\S]*<\/ul>/, `${label} list`);
      assertIncludes(source, /<table[\s\S]*Structural cell[\s\S]*<\/table>/, `${label} table`);
      assertIncludes(source, /font-size:\s*18pt/, `${label} paragraph font size`);
      assertIncludes(source, /line-height:\s*1.75/, `${label} paragraph line height`);
      assertIncludes(source, /background-color:\s*(#22cc88|rgb\(34,\s*204,\s*136\))/, `${label} list highlight`);
      assertIncludes(source, /font-size:\s*16pt/, `${label} list font size`);
      assertIncludes(source, /font-size:\s*14pt/, `${label} table font size`);
      assertIncludes(source, /color:\s*(#c1121f|rgb\(193,\s*18,\s*31\))/, `${label} table text color`);
      if (/<script|onclick|java\nscript|alert\(1\)|position:\s*fixed|data-block-id="foreign/i.test(source)) {
        throw new Error(`${label} left unsafe structural paste content. DOM: ${source}`);
      }
    };

    assertCleanStructuralPaste(await html(page), "Structural paste");

    await clickToolbarButton(page, "Undo");
    const afterUndo = await html(page);
    if (/Structural paragraph|Structural list|Structural cell|<ul[\s>]|<table[\s>]/.test(afterUndo)) {
      throw new Error(`Structural paste was not undone in one step. DOM: ${afterUndo}`);
    }

    await clickToolbarButton(page, "Redo");
    assertCleanStructuralPaste(await html(page), "Structural paste redo");

    await reloadAfterSetup(page, ["Structural paragraph", "Structural list", "Structural cell"], "Structural paste reload setup");
    assertCleanStructuralPaste(await html(page), "Structural paste reload");
  });

  await runStep(results, "plain text paste creates paragraphs and lists", async (page) => {
    await resetEditor(page, "Before paste");
    await selectEditorText(page, "Before paste");
    await pastePlainTextIntoEditor(page, "Intro line\n\n- Alpha\n- Beta\n\n1. First\n2. Second\n\nTail line");
    const afterPaste = await html(page);
    assertIncludes(afterPaste, /<p[^>]*>Intro line<\/p>/, "Plain paste paragraph");
    assertIncludes(afterPaste, /<ul[\s\S]*Alpha[\s\S]*Beta[\s\S]*<\/ul>/, "Plain paste unordered list");
    assertIncludes(afterPaste, /<ol[\s\S]*First[\s\S]*Second[\s\S]*<\/ol>/, "Plain paste ordered list");
    assertIncludes(afterPaste, /<p[^>]*>Tail line<\/p>/, "Plain paste trailing paragraph");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    if (/Intro line|<ul[\s>]|<ol[\s>]|Tail line/.test(afterUndo)) {
      throw new Error(`Plain text paste was not undone in one step. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /<p[^>]*>Intro line<\/p>/, "Plain paste redo paragraph");
    assertIncludes(afterRedo, /<ul[\s\S]*Alpha[\s\S]*Beta[\s\S]*<\/ul>/, "Plain paste redo unordered list");
    assertIncludes(afterRedo, /<ol[\s\S]*First[\s\S]*Second[\s\S]*<\/ol>/, "Plain paste redo ordered list");
    assertIncludes(afterRedo, /<p[^>]*>Tail line<\/p>/, "Plain paste redo trailing paragraph");

    await reloadAfterSetup(page, ["Intro line", "Alpha", "Beta", "First", "Second", "Tail line"], "Plain paste reload setup");
    const afterReload = await html(page);
    assertIncludes(afterReload, /<p[^>]*>Intro line<\/p>/, "Plain paste reload paragraph");
    assertIncludes(afterReload, /<ul[\s\S]*<li[^>]*>[\s\S]*Alpha[\s\S]*<\/li>[\s\S]*<li[^>]*>[\s\S]*Beta[\s\S]*<\/li>[\s\S]*<\/ul>/, "Plain paste reload unordered list items");
    assertIncludes(afterReload, /<ol[\s\S]*<li[^>]*>[\s\S]*First[\s\S]*<\/li>[\s\S]*<li[^>]*>[\s\S]*Second[\s\S]*<\/li>[\s\S]*<\/ol>/, "Plain paste reload ordered list items");
    assertIncludes(afterReload, /<p[^>]*>Tail line<\/p>/, "Plain paste reload trailing paragraph");
  });

  await runStep(results, "format painter button", async (page) => {
    await resetEditor(page, "Source");
    await clickButton(page, "Bold");
    await clickButton(page, "Italic");
    await page.getByLabel("Font family").selectOption("Georgia");
    await page.getByLabel("Font size").selectOption("24pt");
    await page.getByLabel("Text color").fill("#c1121f");
    await page.getByLabel("Highlight color").fill("#22cc88");
    await clickButton(page, "Align center");
    await page.getByLabel("Line spacing").selectOption("1.75");
    await clickButton(page, "Indent");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", true, "Format painter active after copying");
    await page.getByRole("status").filter({ hasText: "Format copied." }).waitFor({ state: "visible", timeout: 5000 });
    await resetEditor(page, "Target");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", false, "Format painter inactive after applying");
    await page.getByRole("status").filter({ hasText: "Format applied." }).waitFor({ state: "visible", timeout: 5000 });
    const afterPaint = await html(page);
    assertIncludes(afterPaint, /<(strong|b)[\s>]/, "Format painter bold");
    assertIncludes(afterPaint, /<(em|i)[\s>]/, "Format painter italic");
    assertIncludes(afterPaint, /font-family:\s*(&quot;|")?Georgia(&quot;|")?/, "Format painter font family");
    assertIncludes(afterPaint, /font-size:\s*24pt/, "Format painter font size");
    assertIncludes(afterPaint, /color:\s*(#c1121f|rgb\(193,\s*18,\s*31\))/, "Format painter text color");
    assertIncludes(afterPaint, /background-color:\s*(#22cc88|rgb\(34,\s*204,\s*136\))/, "Format painter highlight color");
    assertIncludes(afterPaint, /text-align:\s*center/, "Format painter text align");
    assertIncludes(afterPaint, /line-height:\s*1.75/, "Format painter line spacing");
    assertIncludes(afterPaint, /text-indent:\s*2em/, "Format painter first-line indent");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    if (/<(strong|b|em|i)[\s>]|font-family\s*:|font-size\s*:|color\s*:|background-color\s*:|text-align\s*:|line-height\s*:|text-indent\s*:/.test(afterUndo)) {
      throw new Error(`Format painter undo left copied formatting. DOM: ${afterUndo}`);
    }
    assertIncludes(afterUndo, "Target", "Format painter undo preserved target text");
    if ((await page.getByRole("status").filter({ hasText: "Format applied." }).count()) !== 0) {
      throw new Error("Format painter undo left a stale applied status");
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /<(strong|b)[\s>]/, "Format painter redo bold");
    assertIncludes(afterRedo, /<(em|i)[\s>]/, "Format painter redo italic");
    assertIncludes(afterRedo, /font-family:\s*(&quot;|")?Georgia(&quot;|")?/, "Format painter redo font family");
    assertIncludes(afterRedo, /font-size:\s*24pt/, "Format painter redo font size");
    assertIncludes(afterRedo, /color:\s*(#c1121f|rgb\(193,\s*18,\s*31\))/, "Format painter redo text color");
    assertIncludes(afterRedo, /background-color:\s*(#22cc88|rgb\(34,\s*204,\s*136\))/, "Format painter redo highlight color");
    assertIncludes(afterRedo, /text-align:\s*center/, "Format painter redo text align");
    assertIncludes(afterRedo, /line-height:\s*1.75/, "Format painter redo line spacing");
    assertIncludes(afterRedo, /text-indent:\s*2em/, "Format painter redo first-line indent");
    await waitForStoredProjectToInclude(page, ["Target", "Georgia", "24pt"], "Format painter persisted styles");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const reloaded = await html(page);
    assertIncludes(reloaded, /<(strong|b)[\s>]/, "Reloaded format painter bold");
    assertIncludes(reloaded, /<(em|i)[\s>]/, "Reloaded format painter italic");
    assertIncludes(reloaded, /font-family:\s*(&quot;|")?Georgia(&quot;|")?/, "Reloaded format painter font family");
    assertIncludes(reloaded, /font-size:\s*24pt/, "Reloaded format painter font size");
    assertIncludes(reloaded, /color:\s*(#c1121f|rgb\(193,\s*18,\s*31\))/, "Reloaded format painter text color");
    assertIncludes(reloaded, /background-color:\s*(#22cc88|rgb\(34,\s*204,\s*136\))/, "Reloaded format painter highlight color");
    assertIncludes(reloaded, /text-align:\s*center/, "Reloaded format painter text align");
    assertIncludes(reloaded, /line-height:\s*1.75/, "Reloaded format painter line spacing");
    assertIncludes(reloaded, /text-indent:\s*2em/, "Reloaded format painter first-line indent");
  });

  await runStep(results, "format painter keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Source");
    await clickButton(page, "Bold");
    await page.getByLabel("Font size").selectOption("24pt");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", true, "Format painter active before follow-up typing setup");

    await resetEditor(page, "Target");
    await clickButton(page, "Format painter");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Target[\s\S]*<\/(strong|b)>/, true, "Format painter follow-up setup bold");
    await waitForEditorHtml(page, /font-size:\s*24pt/, true, "Format painter follow-up setup font size");

    await placeCursorAfterEditorText(page, "Target");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Target tail", true, "Typed after format painter");

    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /<(strong|b)[\s\S]*Target[\s\S]*<\/(strong|b)>/, "Format painter follow-up typing undo kept bold");
    assertIncludes(afterUndo, /font-size:\s*24pt/, "Format painter follow-up typing undo kept font size");
    if (/tail/.test(afterUndo)) {
      throw new Error(`Format painter follow-up typing undo kept typed text. DOM: ${afterUndo}`);
    }

    await clickButton(page, "Redo");
    const afterRedo = await html(page);
    assertIncludes(afterRedo, /<(strong|b)[\s\S]*Target[\s\S]*<\/(strong|b)>/, "Format painter follow-up typing redo kept bold");
    assertIncludes(afterRedo, /font-size:\s*24pt/, "Format painter follow-up typing redo kept font size");
    assertIncludes(afterRedo, "Target tail", "Format painter follow-up typing redo restored text");
  });

  await runStep(results, "format painter button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Source");
    await clickButton(page, "Bold");
    await page.getByLabel("Font size").selectOption("24pt");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", true, "Format painter keyboard active after copying");

    await resetEditor(page, "Target");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", false, "Format painter keyboard inactive after applying");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Target[\s\S]*<\/(strong|b)>/, true, "Format painter keyboard setup bold");
    await waitForEditorHtml(page, /font-size:\s*24pt/, true, "Format painter keyboard setup font size");

    const formatPainterButton = page.getByRole("button", { name: "Format painter", exact: true });
    await formatPainterButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Target[\s\S]*<\/(strong|b)>/, false, "Format painter button keyboard undo removed bold");
    await waitForEditorHtml(page, /font-size:\s*24pt/, false, "Format painter button keyboard undo removed font size");
    await waitForEditorHtml(page, "Target", true, "Format painter button keyboard undo preserved text");

    await formatPainterButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Target[\s\S]*<\/(strong|b)>/, true, "Format painter button keyboard redo restored bold");
    await waitForEditorHtml(page, /font-size:\s*24pt/, true, "Format painter button keyboard redo restored font size");
    await waitForEditorHtml(page, "Target", true, "Format painter button keyboard redo preserved text");
  });

  await runStep(results, "format painter heading block attributes", async (page) => {
    await resetEditor(page, "Heading Source");
    await page.getByLabel("Paragraph style").selectOption("h2");
    await clickButton(page, "Align right");
    await page.getByLabel("Line spacing").selectOption("2");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", true, "Format painter active after heading copy");

    await resetEditor(page, "Heading Target");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", false, "Format painter inactive after heading apply");
    const afterPaint = await html(page);
    assertIncludes(afterPaint, /<h2[^>]*style="[^"]*text-align:\s*right[^"]*line-height:\s*2[^"]*"[^>]*>Heading Target<\/h2>/, "Format painter heading block attributes");
  });

  await runStep(results, "format painter clears bold and font size", async (page) => {
    await resetEditor(page, "Plain Styled");
    await selectEditorText(page, "Styled");
    await clickButton(page, "Bold");
    await page.getByLabel("Font size").selectOption("30pt");
    await waitForEditorHtml(page, /<(strong|b)[\s\S]*Styled[\s\S]*<\/(strong|b)>/, true, "Format painter clear setup bold");
    await waitForEditorHtml(page, /font-size:\s*30pt/, true, "Format painter clear setup font size");

    await selectEditorText(page, "Plain");
    await clickButton(page, "Format painter");
    await selectEditorText(page, "Styled");
    await clickButton(page, "Format painter");
    const afterPaint = await html(page);
    assertIncludes(afterPaint, "Plain Styled", "Format painter clear text");
    if (/<(strong|b)[\s>]/.test(afterPaint) || /font-size\s*:/.test(afterPaint)) {
      throw new Error(`Format painter left bold or font size after applying plain formatting. DOM: ${afterPaint}`);
    }
  });

  await runStep(results, "format painter clears paragraph attributes", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p>Plain Source</p><p>Styled Block</p>");
    await selectEditorText(page, "Styled Block");
    await clickButton(page, "Align center");
    await page.getByLabel("Line spacing").selectOption("1.75");
    await clickButton(page, "Indent");
    await waitForEditorHtml(page, /text-align:\s*center/, true, "Format painter clear block setup align");
    await waitForEditorHtml(page, /line-height:\s*1.75/, true, "Format painter clear block setup line spacing");
    await waitForEditorHtml(page, /text-indent:\s*2em/, true, "Format painter clear block setup first-line indent");

    await selectEditorText(page, "Plain Source");
    await clickButton(page, "Format painter");
    await selectEditorText(page, "Styled Block");
    await clickButton(page, "Format painter");
    const afterPaint = await html(page);
    assertIncludes(afterPaint, "Plain Source", "Format painter clear block source text");
    assertIncludes(afterPaint, "Styled Block", "Format painter clear block target text");
    if (/text-align\s*:|line-height\s*:|text-indent\s*:/.test(afterPaint)) {
      throw new Error(`Format painter left paragraph attributes after applying plain formatting. DOM: ${afterPaint}`);
    }
  });

  await runStep(results, "format painter mixed selection follows selection start", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p><strong>Bold source</strong> plain target</p>");
    await selectEditorTextRange(page, "Bold source", "plain");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", true, "Format painter active after mixed styled-start copy");
    await selectEditorText(page, "target");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Bold", true, "Format painter mixed styled-start bold target");
    await waitForToolbarButtonActive(page, "Format painter", false, "Format painter inactive after mixed styled-start apply");

    await resetEditor(page);
    await waitForToolbarButtonActive(page, "Bold", false, "Format painter mixed plain-start clean setup bold");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Format painter mixed plain-start clean setup font size");
    await pasteHtmlIntoEditor(page, '<p>Plain source <strong>Bold later</strong> <strong><span style="font-size: 30pt">target</span></strong></p>');
    await selectEditorTextRange(page, "Plain source", "Bold");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", true, "Format painter active after mixed plain-start copy");
    await selectEditorText(page, "target");
    await clickButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Bold", false, "Format painter mixed plain-start clears bold target");
    await waitForToolbarSelectValue(page, "Font size", "11pt", "Format painter mixed plain-start clears font size target");
  });

  await runStep(results, "format painter applies copied typography across selected paragraphs", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(page, "<p>Paint source</p><p>Paint first target</p><p>Paint second target</p>");
    await selectEditorText(page, "Paint source");
    await page.getByLabel("Font family").selectOption("Georgia");
    await page.getByLabel("Font size").selectOption("24pt");
    await page.getByLabel("Text color").fill("#225588");
    await page.getByLabel("Highlight color").fill("#ffeeaa");
    await waitForEditorHtml(page, /font-family:\s*(&quot;|")?Georgia(&quot;|")?/, true, "Format painter multi setup font family");
    await waitForEditorHtml(page, /font-size:\s*24pt/, true, "Format painter multi setup font size");

    await selectEditorText(page, "Paint source");
    await clickToolbarButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", true, "Format painter active before multi-paragraph apply");
    await selectEditorTextRange(page, "Paint first target", "Paint second target");
    await clickToolbarButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", false, "Format painter inactive after multi-paragraph apply");

    const textColorPattern = String.raw`color:\s*(#225588|rgb\(34,\s*85,\s*136\))`;
    const highlightColorPattern = String.raw`background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))`;
    const styledTargetPattern = (target) =>
      new RegExp(
        `<p[\\s\\S]*font-family:\\s*(&quot;|")?Georgia(&quot;|")?[\\s\\S]*font-size:\\s*24pt[\\s\\S]*${textColorPattern}[\\s\\S]*${highlightColorPattern}[\\s\\S]*${target}[\\s\\S]*<\\/p>`
      );
    let afterPaint = await html(page);
    assertIncludes(afterPaint, styledTargetPattern("Paint first target"), "Format painter multi first target");
    assertIncludes(afterPaint, styledTargetPattern("Paint second target"), "Format painter multi second target");

    await clickButton(page, "Undo");
    afterPaint = await html(page);
    if (/Paint first target[\s\S]*(font-family|font-size|color|background-color)|Paint second target[\s\S]*(font-family|font-size|color|background-color)/.test(afterPaint)) {
      throw new Error(`Format painter multi undo left copied typography. DOM: ${afterPaint}`);
    }

    await clickButton(page, "Redo");
    afterPaint = await html(page);
    assertIncludes(afterPaint, styledTargetPattern("Paint first target"), "Format painter multi redo first target");
    assertIncludes(afterPaint, styledTargetPattern("Paint second target"), "Format painter multi redo second target");
  });

  await runStep(results, "format painter heading list boundary is direction independent", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      "<h2>Heading source</h2><p>Plain target</p><ol><li>Listed ending</li></ol>"
    );
    await selectEditorText(page, "Heading source");
    await clickToolbarButton(page, "Format painter");
    await waitForToolbarButtonActive(page, "Format painter", true, "Format painter copied heading format");

    await selectEditorTextRange(page, "Plain target", "Listed ending");
    await waitForToolbarButtonDisabled(page, "Format painter", true, "Forward heading format list boundary");

    await selectEditorTextRangeBackward(page, "Plain target", "Listed ending");
    await waitForToolbarButtonDisabled(page, "Format painter", true, "Backward heading format list boundary");
  });

  await runStep(results, "format painter preserves list quote and table containers", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<p><strong><span style="font-size: 24pt">Styled source</span></strong></p><ul><li>List target</li></ul><blockquote><p>Quote target</p></blockquote><table><tbody><tr><td>Cell target</td></tr></tbody></table>'
    );

    for (const target of ["List target", "Quote target", "Cell target"]) {
      await selectEditorText(page, "Styled source");
      await clickToolbarButton(page, "Format painter");
      await waitForToolbarButtonActive(page, "Format painter", true, `Format painter active before ${target}`);
      await selectEditorText(page, target);
      await clickToolbarButton(page, "Format painter");
      await waitForToolbarButtonActive(page, "Format painter", false, `Format painter inactive after ${target}`);
    }

    const afterPaint = await html(page);
    assertIncludes(afterPaint, /<ul[\s\S]*<(strong|b)[\s\S]*font-size:\s*24pt[\s\S]*List target[\s\S]*<\/ul>/, "Format painter preserved styled list");
    assertIncludes(afterPaint, /<blockquote[\s\S]*<(strong|b)[\s\S]*font-size:\s*24pt[\s\S]*Quote target[\s\S]*<\/blockquote>/, "Format painter preserved styled quote");
    assertIncludes(afterPaint, /<table[\s\S]*<(strong|b)[\s\S]*font-size:\s*24pt[\s\S]*Cell target[\s\S]*<\/table>/, "Format painter preserved styled table");
  });

  await runStep(results, "format painter applies heading text styles inside containers", async (page) => {
    await resetEditor(page);
    await pasteHtmlIntoEditor(
      page,
      '<h4><span style="font-size: 30pt; color: #225588; background-color: #ffeeaa">Heading styled source</span></h4><ul><li>List heading target</li></ul><blockquote><p>Quote heading target</p></blockquote><table><tbody><tr><td>Cell heading target</td></tr></tbody></table>'
    );

    for (const target of ["List heading target", "Quote heading target", "Cell heading target"]) {
      await selectEditorText(page, "Heading styled source");
      await clickToolbarButton(page, "Format painter");
      await waitForToolbarButtonActive(page, "Format painter", true, `Format painter active before heading style ${target}`);
      await selectEditorText(page, target);
      await clickToolbarButton(page, "Format painter");
      await waitForToolbarButtonActive(page, "Format painter", false, `Format painter inactive after heading style ${target}`);
    }

    const afterPaint = await html(page);
    const textColorPattern = String.raw`color:\s*(#225588|rgb\(34,\s*85,\s*136\))`;
    const highlightColorPattern = String.raw`background-color:\s*(#ffeeaa|rgb\(255,\s*238,\s*170\))`;
    const styledTargetPattern = (container, target) =>
      new RegExp(
        `<${container}[\\s\\S]*font-size:\\s*30pt[\\s\\S]*${textColorPattern}[\\s\\S]*${highlightColorPattern}[\\s\\S]*${target}[\\s\\S]*<\\/${container}>`
      );

    assertIncludes(afterPaint, /<ul[\s\S]*List heading target[\s\S]*<\/ul>/, "Format painter heading source preserved list container");
    assertIncludes(afterPaint, /<blockquote[\s\S]*Quote heading target[\s\S]*<\/blockquote>/, "Format painter heading source preserved quote container");
    assertIncludes(afterPaint, /<table[\s\S]*Cell heading target[\s\S]*<\/table>/, "Format painter heading source preserved table container");
    assertIncludes(afterPaint, styledTargetPattern("ul", "List heading target"), "Format painter heading source styled list target");
    assertIncludes(afterPaint, styledTargetPattern("blockquote", "Quote heading target"), "Format painter heading source styled quote target");
    assertIncludes(afterPaint, styledTargetPattern("table", "Cell heading target"), "Format painter heading source styled table target");
  });

  await runStep(results, "find and replace popover", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await page.getByLabel("Replace text").fill("Omega");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before replace all");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Replace query before replace all");
    await waitForToolbarButtonDisabled(page, "Replace all", false, "Replace all enabled");
    await clickButton(page, "Replace all");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Replace all");
  });

  await runStep(results, "repeated Ctrl+F keeps find popover open", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await ensureFindReplaceOpen(page);
    const findInput = page.getByLabel("Find text");
    const replaceInput = page.getByLabel("Replace text");
    await findInput.fill("Alpha");
    await replaceInput.fill("Omega");
    await findInput.focus();
    await page.keyboard.press(`${modKey}+F`);
    await findInput.waitFor({ state: "visible", timeout: 5000 });
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find input Ctrl+F preserved query");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Find input Ctrl+F preserved replacement");
    const findInputHasFocus = await findInput.evaluate((input) => document.activeElement === input);
    if (!findInputHasFocus) {
      throw new Error("Find input lost focus after Ctrl+F");
    }

    await replaceInput.focus();
    await page.keyboard.press(`${modKey}+F`);
    await findInput.waitFor({ state: "visible", timeout: 5000 });
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Replace input Ctrl+F preserved query");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Replace input Ctrl+F preserved replacement");
    const replaceShortcutFindInputHasFocus = await findInput.evaluate((input) => document.activeElement === input);
    if (!replaceShortcutFindInputHasFocus) {
      throw new Error("Replace input Ctrl+F did not focus Find text");
    }

    const findNext = page.getByRole("button", { name: "Find next", exact: true });
    await findNext.focus();
    await page.keyboard.press(`${modKey}+F`);
    await findInput.waitFor({ state: "visible", timeout: 5000 });
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find button Ctrl+F preserved query");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Find button Ctrl+F preserved replacement");
    const buttonShortcutFindInputHasFocus = await findInput.evaluate((input) => document.activeElement === input);
    if (!buttonShortcutFindInputHasFocus) {
      throw new Error("Find button Ctrl+F did not focus Find text");
    }
  });

  await runStep(results, "replace all undo redo reload", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await page.getByLabel("Replace text").fill("Omega");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before replace all undo");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Replace query before replace all undo");
    await clickButton(page, "Replace all");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Replace all before undo");
    await waitForEditorHtml(page, "Alpha beta Alpha", false, "Replace all removed original text");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, "Alpha beta Alpha", true, "Replace all undo restored original text");
    await waitForEditorHtml(page, "Omega beta Omega", false, "Replace all undo removed replacement text");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Replace all redo restored replacement text");
    await waitForEditorHtml(page, "Alpha beta Alpha", false, "Replace all redo removed original text");
    await waitForStoredProjectToExclude(page, ["Alpha beta Alpha"], "Replace all redo storage excludes original");
    await reloadAfterSetup(page, ["Omega beta Omega"], "Replace all redo reload setup");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Reloaded replace all redo");
    await waitForEditorHtml(page, "Alpha beta Alpha", false, "Reloaded replace all redo excludes original");
  });

  await runStep(results, "replace all keyboard undo redo", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await page.getByLabel("Replace text").fill("Omega");
    await clickButton(page, "Replace all");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Replace all keyboard before undo");

    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Alpha beta Alpha", true, "Replace all keyboard undo restored original text");
    await waitForEditorHtml(page, "Omega beta Omega", false, "Replace all keyboard undo removed replacement text");
    await waitForStoredProjectToInclude(page, ["Alpha beta Alpha"], "Replace all keyboard undo storage restored original");
    await waitForStoredProjectToExclude(page, ["Omega beta Omega"], "Replace all keyboard undo storage removed replacement");

    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Replace all keyboard redo restored replacement text");
    await waitForEditorHtml(page, "Alpha beta Alpha", false, "Replace all keyboard redo removed original text");
    await waitForStoredProjectToInclude(page, ["Omega beta Omega"], "Replace all keyboard redo storage restored replacement");
    await waitForStoredProjectToExclude(page, ["Alpha beta Alpha"], "Replace all keyboard redo storage removed original");
  });

  await runStep(results, "toolbar button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await page.getByLabel("Replace text").fill("Omega");
    await clickButton(page, "Replace all");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Button-focus keyboard undo setup");

    const replaceAllButton = page.getByRole("button", { name: "Replace all", exact: true });
    await replaceAllButton.focus();
    const buttonHasFocus = await replaceAllButton.evaluate((button) => document.activeElement === button);
    if (!buttonHasFocus) {
      throw new Error("Replace all button did not receive focus for keyboard Undo/Redo coverage");
    }

    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Alpha beta Alpha", true, "Button-focus keyboard undo restored original text");
    await waitForEditorHtml(page, "Omega beta Omega", false, "Button-focus keyboard undo removed replacement text");
    await waitForStoredProjectToInclude(page, ["Alpha beta Alpha"], "Button-focus keyboard undo storage restored original");
    await waitForStoredProjectToExclude(page, ["Omega beta Omega"], "Button-focus keyboard undo storage removed replacement");

    await replaceAllButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Button-focus keyboard redo restored replacement text");
    await waitForEditorHtml(page, "Alpha beta Alpha", false, "Button-focus keyboard redo removed original text");
    await waitForStoredProjectToInclude(page, ["Omega beta Omega"], "Button-focus keyboard redo storage restored replacement");
    await waitForStoredProjectToExclude(page, ["Alpha beta Alpha"], "Button-focus keyboard redo storage removed original");

    await replaceAllButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Alpha beta Alpha", true, "Button-focus Shift redo setup restored original text");
    await waitForEditorHtml(page, "Omega beta Omega", false, "Button-focus Shift redo setup removed replacement text");

    await replaceAllButton.focus();
    await page.keyboard.press("Shift+Control+Z");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Button-focus Shift+Control+Z redo restored replacement text");
    await waitForEditorHtml(page, "Alpha beta Alpha", false, "Button-focus Shift+Control+Z redo removed original text");
    await waitForStoredProjectToInclude(page, ["Omega beta Omega"], "Button-focus Shift+Control+Z redo storage restored replacement");
    await waitForStoredProjectToExclude(page, ["Alpha beta Alpha"], "Button-focus Shift+Control+Z redo storage removed original");
  });

  await runStep(results, "replace all pending button focus keyboard history", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await reloadAfterSetup(page, ["Alpha beta Alpha"], "Replace all pending button focus history setup");
    await placeCursorAfterEditorText(page, "beta");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Alpha beta tail Alpha", true, "Replace all pending button focus typed text setup");

    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await page.getByLabel("Replace text").fill("Omega");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Replace all pending focus query");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Replace all pending focus replacement");
    await waitForToolbarButtonDisabled(page, "Replace all", false, "Replace all pending focus enabled");

    const replaceAllButton = page.getByRole("button", { name: "Replace all", exact: true });
    await replaceAllButton.focus();
    const replaceAllHasFocus = await replaceAllButton.evaluate((button) => document.activeElement === button);
    if (!replaceAllHasFocus) {
      throw new Error("Pending Replace all button did not receive focus for keyboard history coverage");
    }
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Alpha beta tail Alpha", false, "Replace all pending focus keyboard undo removed typed text");
    await waitForEditorHtml(page, "Alpha beta Alpha", true, "Replace all pending focus keyboard undo restored original text");
    await waitForEditorHtml(page, "Omega", false, "Replace all pending focus keyboard undo did not replace text");

    await replaceAllButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, "Alpha beta tail Alpha", true, "Replace all pending focus keyboard redo restored typed text");
    await waitForEditorHtml(page, "Omega", false, "Replace all pending focus keyboard redo did not replace text");
  });

  await runStep(results, "find navigation button focus keyboard history", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await reloadAfterSetup(page, ["Alpha beta Alpha"], "Find navigation button focus history setup");
    await placeCursorAfterEditorText(page, "beta");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Alpha beta tail Alpha", true, "Find navigation button focus typed text setup");

    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find navigation button focus query");

    const findNextButton = page.getByRole("button", { name: "Find next", exact: true });
    await findNextButton.focus();
    const findNextHasFocus = await findNextButton.evaluate((button) => document.activeElement === button);
    if (!findNextHasFocus) {
      throw new Error("Find next button did not receive focus for keyboard history coverage");
    }
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, "Alpha beta tail Alpha", false, "Find next focus keyboard undo removed typed text");
    await waitForEditorHtml(page, "Alpha beta Alpha", true, "Find next focus keyboard undo restored original text");

    const findPreviousButton = page.getByRole("button", { name: "Find previous", exact: true });
    await findPreviousButton.focus();
    const findPreviousHasFocus = await findPreviousButton.evaluate((button) => document.activeElement === button);
    if (!findPreviousHasFocus) {
      throw new Error("Find previous button did not receive focus for keyboard history coverage");
    }
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, "Alpha beta tail Alpha", true, "Find previous focus keyboard redo restored typed text");
  });

  await runStep(results, "find input keyboard undo stays in input", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await placeCursorAfterEditorText(page, "Alpha beta Alpha");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Alpha beta Alpha tail", true, "Find input keyboard undo editor history setup");

    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").click();
    await page.keyboard.insertText("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find input before native keyboard undo");

    await page.keyboard.press("Control+Z");
    await waitForToolbarInputValue(page, "Find text", "", "Find input native keyboard undo cleared input");
    await waitForEditorHtml(page, "Alpha beta Alpha tail", true, "Find input keyboard undo preserved editor text");

    await page.keyboard.press("Control+Y");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find input native keyboard redo restored input");
    await waitForEditorHtml(page, "Alpha beta Alpha tail", true, "Find input keyboard redo preserved editor text");
  });

  await runStep(results, "replace input keyboard undo stays in input", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await placeCursorAfterEditorText(page, "Alpha beta Alpha");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Alpha beta Alpha tail", true, "Replace input keyboard undo editor history setup");

    await ensureFindReplaceOpen(page);
    await page.getByLabel("Replace text").click();
    await page.keyboard.insertText("Omega");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Replace input before native keyboard undo");

    await page.keyboard.press("Control+Z");
    await waitForToolbarInputValue(page, "Replace text", "", "Replace input native keyboard undo cleared input");
    await waitForEditorHtml(page, "Alpha beta Alpha tail", true, "Replace input keyboard undo preserved editor text");

    await page.keyboard.press("Control+Y");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Replace input native keyboard redo restored input");
    await waitForEditorHtml(page, "Alpha beta Alpha tail", true, "Replace input keyboard redo preserved editor text");
  });

  await runStep(results, "replace all keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await page.getByLabel("Replace text").fill("Omega");
    await clickButton(page, "Replace all");
    await waitForEditorHtml(page, "Omega beta Omega", true, "Replace all before follow-up typing");

    await placeCursorAfterEditorText(page, "Omega beta Omega");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, "Omega beta Omega tail", true, "Typed after replace all");

    await clickButton(page, "Undo");
    const afterUndoText = await page.getByLabel("Chapter editor").evaluate((node) => node.textContent ?? "");
    if (/tail/.test(afterUndoText)) {
      throw new Error(`Replace all follow-up typing undo kept typed text. Text: ${afterUndoText}; DOM: ${await html(page)}`);
    }
    assertIncludes(afterUndoText, "Omega beta Omega", "Replace all follow-up typing undo kept replacements");

    await clickButton(page, "Redo");
    assertIncludes(await page.getByLabel("Chapter editor").evaluate((node) => node.textContent ?? ""), "Omega beta Omega tail", "Replace all follow-up typing redo text");
  });

  await runStep(results, "find and replace status feedback", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Missing");
    await waitForToolbarInputValue(page, "Find text", "Missing", "Find query before no-match status");
    await clickButton(page, "Find next");
    await page.getByRole("status").filter({ hasText: "No matches found." }).waitFor({ state: "visible", timeout: 5000 });

    await page.getByLabel("Find text").fill("Alpha");
    await page.getByLabel("Replace text").fill("Omega");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before replace status");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Replace query before replace status");
    await clickButton(page, "Replace all");
    await page.getByRole("status").filter({ hasText: "Replaced 2 matches." }).waitFor({ state: "visible", timeout: 5000 });
  });

  await runStep(results, "replace all across inline formatting", async (page) => {
    await resetEditor(page, "Alpha beta");
    await selectEditorText(page, "pha");
    await clickButton(page, "Bold");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await page.getByLabel("Replace text").fill("Omega");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before styled replace all");
    await waitForToolbarInputValue(page, "Replace text", "Omega", "Replace query before styled replace all");
    await clickButton(page, "Replace all");
    await waitForEditorHtml(page, "Omega beta", true, "Replace across inline formatting");
    const afterReplace = await html(page);
    if (/<(strong|b)[\s>]/.test(afterReplace) || /Alpha/.test(afterReplace)) {
      throw new Error(`Replace all did not fully replace styled match. DOM: ${afterReplace}`);
    }
  });

  await runStep(results, "replace all whitespace query", async (page) => {
    await resetEditor(page, "Alpha  beta   gamma");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("  ");
    await page.getByLabel("Replace text").fill(" ");
    await waitForToolbarInputValue(page, "Find text", "  ", "Whitespace find query before replace all");
    await waitForToolbarInputValue(page, "Replace text", " ", "Whitespace replace query before replace all");
    await clickButton(page, "Replace all");
    await waitForEditorHtml(page, "Alpha beta  gamma", true, "Replace whitespace query");
  });

  await runStep(results, "find previous button", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before previous");
    await clickButton(page, "Find previous");
    const selectedText = await page.evaluate(() => String(window.getSelection()?.toString() ?? ""));
    if (selectedText !== "Alpha") {
      throw new Error(`Find previous did not select expected text. Selection: ${selectedText}`);
    }
  });

  await runStep(results, "find next and previous wrap boundaries", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await placeCursorAtEditorEnd(page);
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before next wrap");
    await clickButton(page, "Find next");
    await waitForSelectedTextOccurrence(page, "Alpha", 0, "Find next wrapped to first match from document end");

    await placeCursorBeforeEditorText(page, "Alpha");
    await clickButton(page, "Find previous");
    await waitForSelectedTextOccurrence(page, "Alpha", 1, "Find previous wrapped to last match from document start");
  });

  await runStep(results, "find next and previous wrap from selected match boundaries", async (page) => {
    await resetEditor(page, "Alpha beta Alpha gamma Alpha");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before selected wrap");

    await clickButton(page, "Find next");
    await waitForSelectedTextOccurrence(page, "Alpha", 0, "Find next selected first match");

    await clickButton(page, "Find previous");
    await waitForSelectedTextOccurrence(page, "Alpha", 2, "Find previous wrapped from selected first match");

    await clickButton(page, "Find next");
    await waitForSelectedTextOccurrence(page, "Alpha", 0, "Find next wrapped from selected last match");
  });

  await runStep(results, "find next and previous from nonmatching selection boundaries", async (page) => {
    await resetEditor(page, "Alpha beta Alpha gamma Alpha");
    await selectEditorText(page, "gamma");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before nonmatching selection boundaries");

    await clickButton(page, "Find next");
    await waitForSelectedTextOccurrence(page, "Alpha", 2, "Find next used nonmatching selection end boundary");

    await selectEditorText(page, "gamma");
    await clickButton(page, "Find previous");
    await waitForSelectedTextOccurrence(page, "Alpha", 1, "Find previous used nonmatching selection start boundary");
  });

  await runStep(results, "find previous button walks image metadata before earlier text", async (page) => {
    await resetEditor(page, "Before archive");
    await placeCursorAfterEditorText(page, "Before archive");
    await uploadQaImage(page, "qa-image-find-previous-metadata.png");
    await clickFirstEditorImage(page);
    await page.getByLabel("Image alt text").fill("Archive map");
    await page.getByLabel("Image caption").fill("Archive caption");
    await waitForStoredProjectToInclude(page, ["Archive map", "Archive caption"], "Image metadata previous setup");

    await placeCursorAtEditorEnd(page);
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("archive");
    await waitForToolbarInputValue(page, "Find text", "archive", "Find query before image metadata previous");

    await clickButton(page, "Find previous");
    await waitForSelectedImageNode(page, "First image metadata previous");

    await clickButton(page, "Find previous");
    await waitForSelectedImageNode(page, "Second image metadata previous");

    await clickButton(page, "Find previous");
    await waitForSelectedText(page, "archive", "Body text after image metadata previous");
  });

  await runStep(results, "find next button walks image metadata before later text", async (page) => {
    await resetEditor(page, "Before image After archive");
    await placeCursorAfterEditorText(page, "Before image");
    await uploadQaImage(page, "qa-image-find-next-metadata.png");
    await clickFirstEditorImage(page);
    await page.getByLabel("Image alt text").fill("Archive map");
    await page.getByLabel("Image caption").fill("Archive caption");
    await waitForStoredProjectToInclude(page, ["Archive map", "Archive caption"], "Image metadata next setup");

    await placeCursorAfterEditorText(page, "Before image");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("archive");
    await waitForToolbarInputValue(page, "Find text", "archive", "Find query before image metadata next");

    await clickButton(page, "Find next");
    await waitForSelectedImageNode(page, "First image metadata next");

    await clickButton(page, "Find next");
    await waitForSelectedImageNode(page, "Second image metadata next");

    await clickButton(page, "Find next");
    await waitForSelectedText(page, "archive", "Body text after image metadata next");
  });

  await runStep(results, "find next from inside match", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await page.getByLabel("Chapter editor").evaluate((editor) => {
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      if (!node || !node.textContent) throw new Error("Editor text node not found.");
      const range = document.createRange();
      range.setStart(node, 2);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      editor.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before next from inside");
    await clickButton(page, "Find next");
    const selectedText = await page.evaluate(() => String(window.getSelection()?.toString() ?? ""));
    if (selectedText !== "Alpha") {
      throw new Error(`Find next jumped away from containing match. Selection: ${selectedText}`);
    }
  });

  await runStep(results, "find next from start of match", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await page.getByLabel("Chapter editor").evaluate((editor) => {
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      if (!node || !node.textContent) throw new Error("Editor text node not found.");
      const range = document.createRange();
      range.setStart(node, 0);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      editor.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before next from start");
    await clickButton(page, "Find next");
    await waitForSelectedTextOccurrence(page, "Alpha", 0, "Find next kept containing match from start boundary");
  });

  await runStep(results, "find next from end of match", async (page) => {
    await resetEditor(page, "Alpha beta alpha");
    await selectEditorText(page, "Alpha");
    await page.getByLabel("Chapter editor").evaluate(() => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) throw new Error("No active selection found.");
      const range = selection.getRangeAt(0);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("alpha");
    await waitForToolbarInputValue(page, "Find text", "alpha", "Find query before next from end");
    await clickButton(page, "Find next");
    const selectedText = await page.evaluate(() => String(window.getSelection()?.toString() ?? ""));
    if (selectedText !== "alpha") {
      throw new Error(`Find next did not advance from match end. Selection: ${selectedText}`);
    }
  });

  await runStep(results, "find previous from inside match", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await page.getByLabel("Chapter editor").evaluate((editor) => {
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      if (!node || !node.textContent) throw new Error("Editor text node not found.");
      const secondMatch = node.textContent.lastIndexOf("Alpha");
      if (secondMatch < 0) throw new Error("Second Alpha match not found.");
      const range = document.createRange();
      range.setStart(node, secondMatch + 2);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      editor.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before previous from inside");
    await clickButton(page, "Find previous");
    await waitForSelectedTextOccurrence(page, "Alpha", 1, "Find previous kept containing match from inside");
  });

  await runStep(results, "find previous from end of match", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await page.getByLabel("Chapter editor").evaluate((editor) => {
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      if (!node || !node.textContent) throw new Error("Editor text node not found.");
      const secondMatch = node.textContent.lastIndexOf("Alpha");
      if (secondMatch < 0) throw new Error("Second Alpha match not found.");
      const range = document.createRange();
      range.setStart(node, secondMatch + "Alpha".length);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      editor.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before previous from end");
    await clickButton(page, "Find previous");
    await waitForSelectedTextOccurrence(page, "Alpha", 1, "Find previous kept containing match from end boundary");
  });

  await runStep(results, "find previous from start of match", async (page) => {
    await resetEditor(page, "Alpha beta Alpha");
    await page.getByLabel("Chapter editor").evaluate((editor) => {
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      if (!node || !node.textContent) throw new Error("Editor text node not found.");
      const secondMatch = node.textContent.lastIndexOf("Alpha");
      if (secondMatch < 0) throw new Error("Second Alpha match not found.");
      const range = document.createRange();
      range.setStart(node, secondMatch);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      editor.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before previous from start");
    await clickButton(page, "Find previous");
    await waitForSelectedTextOccurrence(page, "Alpha", 0, "Find previous moved to earlier match from start boundary");
  });

  await runStep(results, "find across inline formatting", async (page) => {
    await resetEditor(page, "Alpha beta");
    await selectEditorText(page, "pha");
    await clickButton(page, "Bold");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Alpha");
    await waitForToolbarInputValue(page, "Find text", "Alpha", "Find query before inline find");
    await clickButton(page, "Find next");
    const selectedText = await page.evaluate(() => String(window.getSelection()?.toString() ?? ""));
    if (selectedText !== "Alpha") {
      throw new Error(`Find did not cross inline formatting. Selection: ${selectedText}; DOM: ${await html(page)}`);
    }
  });

  await runStep(results, "find next button walks text message fields before later text", async (page) => {
    await resetEditor(page, "Before message After archive");
    await placeCursorAfterEditorText(page, "Before message");
    await clickButton(page, "Insert text message block");
    await page.getByLabel("Message 1 sender").fill("Archive sender");
    await page.getByLabel("Message 1 text").fill("The Archive clue is here.");
    await page.getByLabel("Chapter editor").focus();
    await waitForToolbarButtonDisabled(page, "Find and replace", false, "Find enabled after leaving text message fields");
    await waitForStoredProjectToInclude(page, ["Archive sender", "The Archive clue is here."], "Text message metadata next setup");

    await placeCursorAfterEditorText(page, "Before message");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("archive");
    await waitForToolbarInputValue(page, "Find text", "archive", "Find query before text message metadata next");

    await clickButton(page, "Find next");
    await page.locator(".text-message-node.is-selected, .text-message-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });

    await clickButton(page, "Find next");
    await page.locator(".text-message-node.is-selected, .text-message-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });

    await clickButton(page, "Find next");
    await waitForSelectedText(page, "archive", "Body text after text message metadata next");
  });

  await runStep(results, "find previous button walks text message fields before earlier text", async (page) => {
    await resetEditor(page, "Before archive After message");
    await placeCursorAfterEditorText(page, "Before archive");
    await clickButton(page, "Insert text message block");
    await page.getByLabel("Message 1 sender").fill("Archive sender");
    await page.getByLabel("Message 1 text").fill("The Archive clue is here.");
    await page.getByLabel("Chapter editor").focus();
    await waitForToolbarButtonDisabled(page, "Find and replace", false, "Find enabled after leaving text message fields");
    await waitForStoredProjectToInclude(page, ["Archive sender", "The Archive clue is here."], "Text message metadata previous setup");

    await placeCursorAtEditorEnd(page);
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("archive");
    await waitForToolbarInputValue(page, "Find text", "archive", "Find query before text message metadata previous");

    await clickButton(page, "Find previous");
    await page.locator(".text-message-node.is-selected, .text-message-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });

    await clickButton(page, "Find previous");
    await page.locator(".text-message-node.is-selected, .text-message-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });

    await clickButton(page, "Find previous");
    await waitForSelectedText(page, "archive", "Body text before text message metadata previous");
  });

  await runStep(results, "find next button walks footnote note before later text", async (page) => {
    await resetEditor(page, "Before footnote After margin");
    await placeCursorAfterEditorText(page, "footnote");
    await clickButton(page, "Insert footnote");
    await clickButton(page, "Edit footnote");
    await page.getByLabel("Footnote text").fill("The margin clue is here.");
    await page.getByLabel("Chapter editor").focus();
    await waitForToolbarButtonDisabled(page, "Find and replace", false, "Find enabled after leaving footnote field");
    await waitForStoredProjectToInclude(page, ["The margin clue is here."], "Footnote metadata next setup");

    await placeCursorAfterEditorText(page, "Before");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("margin");
    await waitForToolbarInputValue(page, "Find text", "margin", "Find query before footnote metadata next");

    await clickButton(page, "Find next");
    await page.locator(".footnote-reference-node.is-selected, .footnote-reference-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });

    await clickButton(page, "Find next");
    await waitForSelectedText(page, "margin", "Body text after footnote metadata next");
  });

  await runStep(results, "find previous button walks footnote note before earlier text", async (page) => {
    await resetEditor(page, "Before margin After footnote");
    await placeCursorAfterEditorText(page, "footnote");
    await clickButton(page, "Insert footnote");
    await clickButton(page, "Edit footnote");
    await page.getByLabel("Footnote text").fill("The margin clue is here.");
    await page.getByLabel("Chapter editor").focus();
    await waitForToolbarButtonDisabled(page, "Find and replace", false, "Find enabled after leaving footnote field");
    await waitForStoredProjectToInclude(page, ["The margin clue is here."], "Footnote metadata previous setup");

    await placeCursorAtEditorEnd(page);
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("margin");
    await waitForToolbarInputValue(page, "Find text", "margin", "Find query before footnote metadata previous");

    await clickButton(page, "Find previous");
    await page.locator(".footnote-reference-node.is-selected, .footnote-reference-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });

    await clickButton(page, "Find previous");
    await waitForSelectedText(page, "margin", "Body text before footnote metadata previous");
  });

  await runStep(results, "find and replace text message content", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await page.getByLabel("Message 1 sender").fill("Archive sender");
    await page.getByLabel("Message 1 text").fill("The Archive clue is here.");
    await page.getByLabel("Chapter editor").focus();
    await waitForToolbarButtonDisabled(page, "Find and replace", false, "Find enabled after leaving text message field");

    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Archive");
    await waitForToolbarInputValue(page, "Find text", "Archive", "Find query before text message find");
    await clickButton(page, "Find next");
    await page.locator(".text-message-node.is-selected, .text-message-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });

    await page.getByLabel("Replace text").fill("Station");
    await waitForToolbarInputValue(page, "Replace text", "Station", "Replace query before text message replace");
    await clickButton(page, "Replace all");
    await waitForStoredProjectToInclude(page, ["Station sender", "The Station clue is here."], "Text message replace all");
    await waitForStoredProjectToExclude(page, ["Archive sender", "The Archive clue is here."], "Text message replace all");

    await clickButton(page, "Find and replace");
    await waitForToolbarInputValue(page, "Message 1 sender", "Station sender", "Text message replace sender field");
    await waitForToolbarInputValue(page, "Message 1 text", "The Station clue is here.", "Text message replace text field");

    await clickButton(page, "Undo");
    await waitForToolbarInputValue(page, "Message 1 sender", "Archive sender", "Text message undo sender field");
    await waitForToolbarInputValue(page, "Message 1 text", "The Archive clue is here.", "Text message undo text field");
    await waitForStoredProjectToInclude(page, ["Archive sender", "The Archive clue is here."], "Text message undo storage");
    await waitForStoredProjectToExclude(page, ["Station sender", "The Station clue is here."], "Text message undo storage");

    await clickButton(page, "Redo");
    await waitForToolbarInputValue(page, "Message 1 sender", "Station sender", "Text message redo sender field");
    await waitForToolbarInputValue(page, "Message 1 text", "The Station clue is here.", "Text message redo text field");
    await waitForStoredProjectToInclude(page, ["Station sender", "The Station clue is here."], "Text message redo storage");
    await waitForStoredProjectToExclude(page, ["Archive sender", "The Archive clue is here."], "Text message redo storage");

    await reloadAfterSetup(page, ["The Station clue is here."], "Text message replace reload setup");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("Station");
    await clickButton(page, "Find next");
    await page.locator(".text-message-node.is-selected, .text-message-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });
    const senderOne = await page.getByLabel("Message 1 sender").inputValue();
    const textOne = await page.getByLabel("Message 1 text").inputValue();
    const entries = await storedTextMessageEntries(page);
    if (senderOne !== "Station sender" || textOne !== "The Station clue is here." || entries[0]?.sender !== "Station sender" || entries[0]?.text !== "The Station clue is here.") {
      throw new Error(`Reloaded replaced text message was wrong: ${JSON.stringify({ senderOne, textOne, entries })}`);
    }
  });

  await runStep(results, "find and replace footnote content", async (page) => {
    await resetEditor(page, "Sentence with note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await clickButton(page, "Edit footnote");
    await page.getByLabel("Footnote text").fill("The footnote clue is here.");
    await page.getByLabel("Chapter editor").focus();
    await waitForToolbarButtonDisabled(page, "Find and replace", false, "Find enabled after leaving footnote field");

    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("footnote clue");
    await waitForToolbarInputValue(page, "Find text", "footnote clue", "Find query before footnote find");
    await clickButton(page, "Find next");
    await page.locator(".footnote-reference-node.is-selected, .footnote-reference-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });

    await page.getByLabel("Replace text").fill("margin note");
    await waitForToolbarInputValue(page, "Replace text", "margin note", "Replace query before footnote replace");
    await clickButton(page, "Replace all");
    await waitForStoredProjectToInclude(page, ["The margin note is here."], "Footnote replace all");
    await waitForStoredProjectToExclude(page, ["footnote clue"], "Footnote replace all");

    await clickButton(page, "Find and replace");
    await clickButton(page, "Edit footnote");
    await waitForToolbarInputValue(page, "Footnote text", "The margin note is here.", "Footnote replace popover field");

    await clickButton(page, "Undo");
    await clickButton(page, "Edit footnote");
    await waitForToolbarInputValue(page, "Footnote text", "The footnote clue is here.", "Footnote undo popover field");
    await waitForStoredProjectToInclude(page, ["The footnote clue is here."], "Footnote undo storage");
    await waitForStoredProjectToExclude(page, ["The margin note is here."], "Footnote undo storage");

    await clickButton(page, "Redo");
    await clickButton(page, "Edit footnote");
    await waitForToolbarInputValue(page, "Footnote text", "The margin note is here.", "Footnote redo popover field");
    await waitForStoredProjectToInclude(page, ["The margin note is here."], "Footnote redo storage");
    await waitForStoredProjectToExclude(page, ["The footnote clue is here."], "Footnote redo storage");

    await reloadAfterSetup(page, ["The margin note is here."], "Footnote replace reload setup");
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill("margin note");
    await clickButton(page, "Find next");
    await page.locator(".footnote-reference-node.is-selected, .footnote-reference-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });
    await clickButton(page, "Edit footnote");
    const reloadedNote = await page.getByLabel("Footnote text").inputValue();
    if (reloadedNote !== "The margin note is here.") {
      throw new Error(`Reloaded replaced footnote was wrong: ${reloadedNote}`);
    }
  });

  async function assertAdjacentCursorDeletesObject(page, options) {
    await resetEditor(page, "Before After");
    await placeCursorAfterEditorText(page, "Before");
    await clickButton(page, options.button);
    await waitForEditorHtml(page, options.pattern, true, `${options.label} adjacent delete setup`);
    await placeCursorAfterEditorText(page, "Before");
    await page.keyboard.press("Delete");
    let afterDelete = await html(page);
    if (options.pattern.test(afterDelete) || !afterDelete.includes("Before") || !afterDelete.includes("After")) {
      throw new Error(`${options.label} adjacent Delete failed. DOM: ${afterDelete}`);
    }
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, options.pattern, true, `${options.label} adjacent Delete undo restored object`);
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, options.pattern, false, `${options.label} adjacent Delete redo removed object`);

    await resetEditor(page, "Before After");
    await placeCursorAfterEditorText(page, "Before");
    await clickButton(page, options.button);
    await waitForEditorHtml(page, options.pattern, true, `${options.label} adjacent backspace setup`);
    await clickEditorText(page, "After");
    await page.keyboard.press("Home");
    await page.keyboard.press("Backspace");
    afterDelete = await html(page);
    if (options.pattern.test(afterDelete) || !afterDelete.includes("Before") || !afterDelete.includes("After")) {
      throw new Error(`${options.label} adjacent Backspace failed. DOM: ${afterDelete}`);
    }
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, options.pattern, true, `${options.label} adjacent Backspace undo restored object`);
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, options.pattern, false, `${options.label} adjacent Backspace redo removed object`);
  }

  async function assertInsertedObjectKeepsFollowUpTypingHistory(page, options) {
    await resetEditor(page, "Before After");
    await placeCursorAfterEditorText(page, "Before");
    await clickButton(page, options.button);
    await waitForEditorHtml(page, options.pattern, true, `${options.label} before follow-up typing`);

    await placeCursorAfterEditorText(page, "After");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, /After tail/, true, `Typed after ${options.label}`);

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /After tail/, false, `Undo typed text after ${options.label}`);
    await waitForEditorHtml(page, options.pattern, true, `Undo typed text kept ${options.label}`);

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /After tail/, true, `Redo typed text after ${options.label}`);
    await waitForEditorHtml(page, options.pattern, true, `Redo typed text kept ${options.label}`);
  }

  await runStep(results, "scene break button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Insert scene break");
    await waitForEditorHtml(page, /data-type="scene-break"/, true, "Scene break");
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /data-type="scene-break"/, false, "Scene break undo");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /data-type="scene-break"/, true, "Scene break redo");
    await waitForStoredProjectToInclude(page, ['"type":"scene-break"'], "Scene break reload setup");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await waitForEditorHtml(page, /data-type="scene-break"/, true, "Scene break reload");
  });

  await runStep(results, "scene break button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before scene After scene");
    await placeCursorAfterEditorText(page, "Before scene");
    await clickButton(page, "Insert scene break");
    await waitForEditorHtml(page, /data-type="scene-break"/, true, "Scene break keyboard undo setup");

    const sceneBreakButton = page.getByRole("button", { name: "Insert scene break", exact: true });
    await sceneBreakButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /data-type="scene-break"/, false, "Scene break keyboard undo removed block");
    await waitForEditorHtml(page, "Before scene After scene", true, "Scene break keyboard undo preserved text");

    await sceneBreakButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /data-type="scene-break"/, true, "Scene break keyboard redo restored block");
    await waitForEditorHtml(page, "Before scene", true, "Scene break keyboard redo preserved before text");
    await waitForEditorHtml(page, "After scene", true, "Scene break keyboard redo preserved after text");
  });

  await runStep(results, "ornamental break button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Insert ornamental break");
    await waitForEditorHtml(page, /data-type="ornamental-break"/, true, "Ornamental break");
    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /data-type="ornamental-break"/, false, "Ornamental break undo");
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /data-type="ornamental-break"/, true, "Ornamental break redo");
    await waitForStoredProjectToInclude(page, ['"type":"ornamental-break"'], "Ornamental break reload setup");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await waitForEditorHtml(page, /data-type="ornamental-break"/, true, "Ornamental break reload");
  });

  await runStep(results, "ornamental break button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before ornamental After ornamental");
    await placeCursorAfterEditorText(page, "Before ornamental");
    await clickButton(page, "Insert ornamental break");
    await waitForEditorHtml(page, /data-type="ornamental-break"/, true, "Ornamental break keyboard undo setup");

    const ornamentalBreakButton = page.getByRole("button", { name: "Insert ornamental break", exact: true });
    await ornamentalBreakButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /data-type="ornamental-break"/, false, "Ornamental break keyboard undo removed block");
    await waitForEditorHtml(page, "Before ornamental After ornamental", true, "Ornamental break keyboard undo preserved text");

    await ornamentalBreakButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /data-type="ornamental-break"/, true, "Ornamental break keyboard redo restored block");
    await waitForEditorHtml(page, "Before ornamental", true, "Ornamental break keyboard redo preserved before text");
    await waitForEditorHtml(page, "After ornamental", true, "Ornamental break keyboard redo preserved after text");
  });

  await runStep(results, "scene break adjacent cursor deletion", async (page) => {
    await assertAdjacentCursorDeletesObject(page, {
      button: "Insert scene break",
      pattern: /data-type="scene-break"/,
      label: "Scene break"
    });
  });

  await runStep(results, "ornamental break adjacent cursor deletion", async (page) => {
    await assertAdjacentCursorDeletesObject(page, {
      button: "Insert ornamental break",
      pattern: /data-type="ornamental-break"/,
      label: "Ornamental break"
    });
  });

  await runStep(results, "scene break keeps follow-up typing history separate", async (page) => {
    await assertInsertedObjectKeepsFollowUpTypingHistory(page, {
      button: "Insert scene break",
      pattern: /data-type="scene-break"/,
      label: "Scene break"
    });
  });

  await runStep(results, "ornamental break keeps follow-up typing history separate", async (page) => {
    await assertInsertedObjectKeepsFollowUpTypingHistory(page, {
      button: "Insert ornamental break",
      pattern: /data-type="ornamental-break"/,
      label: "Ornamental break"
    });
  });

  await runStep(results, "poem block keeps follow-up typing history separate", async (page) => {
    await assertInsertedObjectKeepsFollowUpTypingHistory(page, {
      button: "Insert poem block",
      pattern: /data-type="verse"/,
      label: "Poem block"
    });
  });

  await runStep(results, "written note keeps follow-up typing history separate", async (page) => {
    await assertInsertedObjectKeepsFollowUpTypingHistory(page, {
      button: "Insert written note",
      pattern: /data-type="written-note"/,
      label: "Written note"
    });
  });

  await runStep(results, "poem block button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Insert poem block");
    assertIncludes(await html(page), /data-type="verse"/, "Poem block");
    const verse = page.locator('[data-type="verse"]');
    await verse.waitFor({ state: "visible", timeout: 5000 });
    await verse.click();
    await page.keyboard.insertText("My poem");
    assertIncludes(await html(page), /My poem/, "Poem block text");
    await clickButton(page, "Undo");
    let afterUndo = await html(page);
    assertIncludes(afterUndo, /data-type="verse"/, "Poem block text undo kept inserted block");
    if (/My poem/.test(afterUndo)) {
      throw new Error(`Poem block text undo left typed text. DOM: ${afterUndo}`);
    }
    await clickButton(page, "Redo");
    assertIncludes(await html(page), /data-type="verse"[\s\S]*My poem/, "Poem block text redo restored text");
  });

  await runStep(results, "poem block button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before poem After poem");
    await placeCursorAfterEditorText(page, "Before poem");
    await clickButton(page, "Insert poem block");
    await waitForEditorHtml(page, /data-type="verse"/, true, "Poem block keyboard undo setup");

    const poemButton = page.getByRole("button", { name: "Insert poem block", exact: true });
    await poemButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /data-type="verse"/, false, "Poem block keyboard undo removed block");
    await waitForEditorHtml(page, "Before poem After poem", true, "Poem block keyboard undo preserved text");

    await poemButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /data-type="verse"/, true, "Poem block keyboard redo restored block");
    await waitForEditorHtml(page, "Before poem", true, "Poem block keyboard redo preserved before text");
    await waitForEditorHtml(page, "After poem", true, "Poem block keyboard redo preserved after text");
  });

  await runStep(results, "written note button", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Insert written note");
    assertIncludes(await html(page), /data-type="written-note"/, "Written note");
    const note = page.locator('[data-type="written-note"]');
    await note.waitFor({ state: "visible", timeout: 5000 });
    await note.click();
    await page.keyboard.insertText("Remember this");
    assertIncludes(await html(page), /Remember this/, "Written note text");
    await clickButton(page, "Undo");
    const afterUndo = await html(page);
    assertIncludes(afterUndo, /data-type="written-note"/, "Written note text undo kept inserted block");
    if (/Remember this/.test(afterUndo)) {
      throw new Error(`Written note text undo left typed text. DOM: ${afterUndo}`);
    }
    await clickButton(page, "Redo");
    assertIncludes(await html(page), /data-type="written-note"[\s\S]*Remember this/, "Written note text redo restored text");
  });

  await runStep(results, "written note button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before note After note");
    await placeCursorAfterEditorText(page, "Before note");
    await clickButton(page, "Insert written note");
    await waitForEditorHtml(page, /data-type="written-note"/, true, "Written note keyboard undo setup");

    const writtenNoteButton = page.getByRole("button", { name: "Insert written note", exact: true });
    await writtenNoteButton.focus();
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /data-type="written-note"/, false, "Written note keyboard undo removed block");
    await waitForEditorHtml(page, "Before note After note", true, "Written note keyboard undo preserved text");

    await writtenNoteButton.focus();
    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /data-type="written-note"/, true, "Written note keyboard redo restored block");
    await waitForEditorHtml(page, "Before note", true, "Written note keyboard redo preserved before text");
    await waitForEditorHtml(page, "After note", true, "Written note keyboard redo preserved after text");
  });

  async function insertEditableSmartBlockAndExit(page, options) {
    await resetEditor(page, "Before smart block");
    await clickButton(page, options.button);
    await waitForEditorHtml(page, options.pattern, true, `${options.label} exit setup`);
    await page.locator(options.selector).click();
    await page.keyboard.insertText(options.insideText);
    await waitForEditorHtml(page, options.insideText, true, `${options.label} exit inside text`);

    await placeCursorAfterEditorText(page, options.insideText);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(options.afterText);

    const afterExit = await editorTextState(page, options.afterText);
    if (afterExit.smartBlockType === options.smartBlockType) {
      throw new Error(`${options.label} did not exit to a normal paragraph. DOM: ${afterExit.html}`);
    }
    assertIncludes(afterExit.html, options.pattern, `${options.label} preserved original block after keyboard exit`);
    await placeCursorAfterEditorText(page, options.afterText);
    await waitForToolbarButtonActive(page, options.button, false, `${options.label} toolbar inactive after keyboard exit`);
    await reloadAfterSetup(page, [options.insideText, options.afterText], `${options.label} keyboard exit reload setup`);

    const afterReload = await editorTextState(page, options.afterText);
    if (afterReload.smartBlockType === options.smartBlockType) {
      throw new Error(`${options.label} reload put after text back inside the smart block. DOM: ${afterReload.html}`);
    }
    assertIncludes(afterReload.html, options.pattern, `${options.label} preserved original block after keyboard exit reload`);

    await placeCursorAfterEditorText(page, options.afterText);
    await page.keyboard.insertText(" continued");
    const afterContinuedInput = await editorTextState(page, `${options.afterText} continued`);
    if (afterContinuedInput.smartBlockType === options.smartBlockType) {
      throw new Error(`${options.label} continued input after reload went back inside the smart block. DOM: ${afterContinuedInput.html}`);
    }
  }

  await runStep(results, "poem block keyboard exit and reload", async (page) => {
    await insertEditableSmartBlockAndExit(page, {
      button: "Insert poem block",
      selector: '[data-type="verse"]',
      pattern: /data-type="verse"/,
      smartBlockType: "verse",
      insideText: "Poem exit line",
      afterText: "After poem",
      label: "Poem block"
    });
  });

  await runStep(results, "written note keyboard exit and reload", async (page) => {
    await insertEditableSmartBlockAndExit(page, {
      button: "Insert written note",
      selector: '[data-type="written-note"]',
      pattern: /data-type="written-note"/,
      smartBlockType: "written-note",
      insideText: "Written note exit line",
      afterText: "After written note",
      label: "Written note"
    });
  });

  async function insertReloadAndDeleteEditableSmartBlock(page, options) {
    await resetEditor(page, "Before smart block");
    await clickButton(page, options.button);
    await waitForEditorHtml(page, options.pattern, true, `${options.label} insert`);
    await page.locator(options.selector).click();
    await page.keyboard.insertText(options.text);
    await waitForEditorHtml(page, options.text, true, `${options.label} text`);
    await reloadAfterSetup(page, [options.storedType, options.text], `${options.label} reload setup`);

    await selectEditorNode(page, options.selector);
    await page.keyboard.press(options.key);

    const afterDelete = await html(page);
    if (options.pattern.test(afterDelete) || afterDelete.includes(options.text)) {
      throw new Error(`${options.label} stayed after reload + ${options.key}. DOM: ${afterDelete}`);
    }
    await waitForStoredProjectToExclude(page, [options.storedType, options.text], `${options.label} ${options.key} delete`);

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, options.pattern, true, `${options.label} ${options.key} undo restored block`);
    await waitForEditorHtml(page, options.text, true, `${options.label} ${options.key} undo restored text`);
    await waitForStoredProjectToInclude(page, [options.storedType, options.text], `${options.label} ${options.key} undo storage`);

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, options.pattern, false, `${options.label} ${options.key} redo removed block`);
    await waitForStoredProjectToExclude(page, [options.storedType, options.text], `${options.label} ${options.key} redo storage`);

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (options.pattern.test(afterReload) || afterReload.includes(options.text)) {
      throw new Error(`${options.label} returned after delete reload. DOM: ${afterReload}`);
    }
  }

  await runStep(results, "poem block reload and backspace delete", async (page) => {
    await insertReloadAndDeleteEditableSmartBlock(page, {
      button: "Insert poem block",
      selector: '[data-type="verse"]',
      pattern: /data-type="verse"/,
      storedType: '"type":"verse"',
      text: "Reload poem delete",
      key: "Backspace",
      label: "Poem block"
    });
  });

  await runStep(results, "poem block reload and delete", async (page) => {
    await insertReloadAndDeleteEditableSmartBlock(page, {
      button: "Insert poem block",
      selector: '[data-type="verse"]',
      pattern: /data-type="verse"/,
      storedType: '"type":"verse"',
      text: "Reload poem delete key",
      key: "Delete",
      label: "Poem block"
    });
  });

  await runStep(results, "written note reload and backspace delete", async (page) => {
    await insertReloadAndDeleteEditableSmartBlock(page, {
      button: "Insert written note",
      selector: '[data-type="written-note"]',
      pattern: /data-type="written-note"/,
      storedType: '"type":"written-note"',
      text: "Reload written note delete",
      key: "Backspace",
      label: "Written note"
    });
  });

  await runStep(results, "written note reload and delete", async (page) => {
    await insertReloadAndDeleteEditableSmartBlock(page, {
      button: "Insert written note",
      selector: '[data-type="written-note"]',
      pattern: /data-type="written-note"/,
      storedType: '"type":"written-note"',
      text: "Reload written note delete key",
      key: "Delete",
      label: "Written note"
    });
  });

  await runStep(results, "text message block insert edit and reload", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted");

    await page.getByLabel("Message 1 sender").fill("Detective");
    await page.getByLabel("Message 1 text").fill("Where are you?");
    await page.getByLabel("Message 2 sender").fill("Witness");
    await page.getByLabel("Message 2 text").fill("Outside.");
    await waitForStoredProjectToInclude(page, ["Detective", "Where are you?", "Witness", "Outside."], "Text message edits");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    assertIncludes(await html(page), /data-type="text-message"/, "Reloaded text message");

    const senderOne = await page.getByLabel("Message 1 sender").inputValue();
    const textOne = await page.getByLabel("Message 1 text").inputValue();
    const senderTwo = await page.getByLabel("Message 2 sender").inputValue();
    const textTwo = await page.getByLabel("Message 2 text").inputValue();
    if (senderOne !== "Detective" || textOne !== "Where are you?" || senderTwo !== "Witness" || textTwo !== "Outside.") {
      throw new Error(`Reloaded text message fields were wrong: ${JSON.stringify({ senderOne, textOne, senderTwo, textTwo })}`);
    }

    await page.locator(".text-message-node-toolbar").first().click();
    await page.locator(".text-message-node.is-selected, .text-message-node.ProseMirror-selectednode").waitFor({ state: "visible", timeout: 5000 });
    await waitForToolbarButtonActive(page, "Insert text message block", true, "Reloaded text message selected state");
    await waitForTextToolbarDisabled(page, true, "Reloaded text message selection");
    await waitForBlockInsertButtonsDisabled(page, true, "Reloaded text message selection");
    await page.getByLabel("Add message").waitFor({ state: "visible", timeout: 5000 });
    await page.getByLabel("Message 1 text").fill("Where are you now?");
    await waitForStoredProjectToInclude(page, ["Where are you now?"], "Reloaded selected text message edit");
  });

  await runStep(results, "text message block keyboard undo redo", async (page) => {
    await resetEditor(page, "Before message After message");
    await placeCursorAfterEditorText(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message keyboard undo setup");

    await placeCursorAfterEditorText(page, "After message");
    await page.keyboard.press("Control+Z");
    await waitForEditorHtml(page, /data-type="text-message"/, false, "Text message keyboard undo removed block");
    await waitForEditorHtml(page, "Before message After message", true, "Text message keyboard undo preserved text");

    await page.keyboard.press("Control+Y");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message keyboard redo restored block");
    await waitForEditorHtml(page, "Before message", true, "Text message keyboard redo preserved before text");
    await waitForEditorHtml(page, "After message", true, "Text message keyboard redo preserved after text");
  });

  await runStep(results, "text message input keyboard undo redo", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted for input keyboard undo");

    await page.getByLabel("Message 1 sender").fill("Detective");
    const messageInput = page.getByLabel("Message 1 text");
    await messageInput.fill("Original clue");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message input keyboard undo setup"
    );

    await reloadAfterSetup(page, ["Detective", "Original clue"], "Text message input native undo history baseline");
    await waitForToolbarButtonDisabled(page, "Undo", true, "Text message input native undo baseline Undo");
    await waitForToolbarButtonDisabled(page, "Redo", true, "Text message input native undo baseline Redo");

    await messageInput.click();
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.insertText("Changed clue");
    await waitForToolbarInputValue(page, "Message 1 text", "Changed clue", "Text message input before keyboard undo");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Changed clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message input before keyboard undo storage"
    );

    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Message 1 text", "Original clue", "Text message input keyboard undo restored original");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message input keyboard undo storage"
    );

    await messageInput.blur();
    await waitForToolbarButtonDisabled(page, "Undo", true, "Text message input native undo exhausted editor Undo");
    await waitForToolbarButtonDisabled(page, "Redo", false, "Text message input native undo preserved editor Redo");
    await clickButton(page, "Redo");
    await waitForToolbarInputValue(page, "Message 1 text", "Changed clue", "Text message input keyboard redo restored change");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Changed clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message input keyboard redo storage"
    );
  });

  await runStep(results, "text message sender input keyboard undo redo", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted for sender input keyboard undo");

    const senderInput = page.getByLabel("Message 1 sender");
    await senderInput.fill("Detective");
    await page.getByLabel("Message 1 text").fill("Original clue");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message sender input keyboard undo setup"
    );

    await reloadAfterSetup(page, ["Detective", "Original clue"], "Text message sender native undo history baseline");
    await waitForToolbarButtonDisabled(page, "Undo", true, "Text message sender native undo baseline Undo");
    await waitForToolbarButtonDisabled(page, "Redo", true, "Text message sender native undo baseline Redo");

    await senderInput.click();
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.insertText("Captain");
    await waitForToolbarInputValue(page, "Message 1 sender", "Captain", "Text message sender input before keyboard undo");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Captain", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message sender input before keyboard undo storage"
    );

    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Message 1 sender", "Detective", "Text message sender input keyboard undo restored original");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message sender input keyboard undo storage"
    );

    await senderInput.blur();
    await waitForToolbarButtonDisabled(page, "Undo", true, "Text message sender native undo exhausted editor Undo");
    await waitForToolbarButtonDisabled(page, "Redo", false, "Text message sender native undo preserved editor Redo");
    await clickButton(page, "Redo");
    await waitForToolbarInputValue(page, "Message 1 sender", "Captain", "Text message sender input keyboard redo restored change");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Captain", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message sender input keyboard redo storage"
    );
  });

  await runStep(results, "untouched node fields undo reconnect toolbar", async (page) => {
    await resetEditor(page, "Before untouched message");
    await clickButton(page, "Insert text message block");
    const textMessageNode = page.locator(".text-message-node");
    const messageField = page.getByLabel("Message 1 text");
    await messageField.focus();
    await page.keyboard.press(`${modKey}+Z`);
    await textMessageNode.waitFor({ state: "detached", timeout: 5000 });
    await waitForEditorToolbarUnavailable(page, false, "Untouched Text Message field Undo toolbar reconnect");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Chapter editor", null, {
      timeout: 5000
    });
    await page.keyboard.press(redoKey);
    await textMessageNode.waitFor({ state: "visible", timeout: 5000 });

    await resetEditor(page, "Sentence with untouched note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    const marker = page.getByRole("button", { name: "Edit footnote", exact: true });
    await marker.click();
    await page.getByLabel("Footnote text").focus();
    await page.keyboard.press(`${modKey}+Z`);
    await marker.waitFor({ state: "detached", timeout: 5000 });
    await waitForEditorToolbarUnavailable(page, false, "Untouched Footnote field Undo toolbar reconnect");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Chapter editor", null, {
      timeout: 5000
    });
    await page.keyboard.press(redoKey);
    await marker.waitFor({ state: "visible", timeout: 5000 });
  });

  await runStep(results, "text message property edits undo redo", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted for toolbar undo");

    const messageText = page.getByLabel("Message 1 text");
    await page.getByLabel("Message 1 sender").fill("Detective");
    await messageText.fill("Original clue");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message toolbar undo setup"
    );

    await messageText.blur();
    await messageText.focus();
    await messageText.fill("Changed clue");
    await waitForToolbarInputValue(page, "Message 1 text", "Changed clue", "Text message field before toolbar undo");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Changed clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message before toolbar undo storage"
    );

    await clickButton(page, "Undo");
    await waitForToolbarInputValue(page, "Message 1 text", "Original clue", "Text message toolbar undo restored field");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message toolbar undo storage"
    );

    await clickButton(page, "Redo");
    await waitForToolbarInputValue(page, "Message 1 text", "Changed clue", "Text message toolbar redo restored field");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Changed clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message toolbar redo storage"
    );
  });

  await runStep(results, "text message sender property edits undo redo", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted for sender toolbar undo");

    await page.getByLabel("Message 1 sender").fill("Detective");
    await page.getByLabel("Message 1 text").fill("Original clue");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message sender toolbar undo setup"
    );

    await page.getByLabel("Message 1 sender").fill("Captain");
    await waitForToolbarInputValue(page, "Message 1 sender", "Captain", "Text message sender field before toolbar undo");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Captain", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message sender before toolbar undo storage"
    );

    await clickButton(page, "Undo");
    await waitForToolbarInputValue(page, "Message 1 sender", "Detective", "Text message sender toolbar undo restored field");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message sender toolbar undo storage"
    );

    await clickButton(page, "Redo");
    await waitForToolbarInputValue(page, "Message 1 sender", "Captain", "Text message sender toolbar redo restored field");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Captain", text: "Original clue", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message sender toolbar redo storage"
    );
  });

  await runStep(results, "text message add row undo redo", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted for add row undo");

    await page.getByLabel("Message 1 sender").fill("Detective");
    await page.getByLabel("Message 1 text").fill("Where are you?");
    await page.getByLabel("Message 2 sender").fill("Witness");
    await page.getByLabel("Message 2 text").fill("Outside.");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" }
      ],
      "Text message add row undo setup"
    );

    await clickButton(page, "Add message");
    await page.getByLabel("Message 3 text").waitFor({ state: "visible", timeout: 5000 });
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" },
        { sender: "A", text: "", direction: "incoming" }
      ],
      "Text message add row before toolbar undo storage"
    );

    await focusChapterEditor(page);
    await clickButton(page, "Undo");
    await page.getByLabel("Message 3 text").waitFor({ state: "detached", timeout: 5000 });
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" }
      ],
      "Text message add row toolbar undo storage"
    );

    await clickButton(page, "Redo");
    await page.getByLabel("Message 3 text").waitFor({ state: "visible", timeout: 5000 });
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" },
        { sender: "A", text: "", direction: "incoming" }
      ],
      "Text message add row toolbar redo storage"
    );
  });

  await runStep(results, "text message add button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted for add button keyboard undo");

    await page.getByLabel("Message 1 sender").fill("Detective");
    await page.getByLabel("Message 1 text").fill("Where are you?");
    await page.getByLabel("Message 2 sender").fill("Witness");
    await page.getByLabel("Message 2 text").fill("Outside.");
    await clickButton(page, "Add message");
    await page.getByLabel("Message 3 text").waitFor({ state: "visible", timeout: 5000 });
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" },
        { sender: "A", text: "", direction: "incoming" }
      ],
      "Text message add button focus keyboard undo setup"
    );

    const addButton = page.getByRole("button", { name: "Add message", exact: true });
    const buttonHasFocus = await addButton.evaluate((button) => document.activeElement === button);
    if (!buttonHasFocus) {
      throw new Error("Text message Add message button did not keep focus for keyboard Undo/Redo coverage");
    }

    await page.keyboard.press("Control+Z");
    await page.getByLabel("Message 3 text").waitFor({ state: "detached", timeout: 5000 });
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" }
      ],
      "Text message add button focus keyboard undo storage"
    );

    await addButton.focus();
    await page.keyboard.press("Control+Y");
    await page.getByLabel("Message 3 text").waitFor({ state: "visible", timeout: 5000 });
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" },
        { sender: "A", text: "", direction: "incoming" }
      ],
      "Text message add button focus keyboard redo storage"
    );
  });

  await runStep(results, "text message remove button keyboard undo redo", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted for remove button keyboard undo");

    await page.getByLabel("Message 1 sender").fill("Detective");
    await page.getByLabel("Message 1 text").fill("Where are you?");
    await page.getByLabel("Message 2 sender").fill("Witness");
    await page.getByLabel("Message 2 text").fill("Outside.");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" }
      ],
      "Text message remove button keyboard undo setup"
    );

    await clickButton(page, "Remove message 2");
    await page.getByLabel("Message 2 text").waitFor({ state: "detached", timeout: 5000 });
    await expectStoredTextMessageEntries(
      page,
      [{ sender: "Detective", text: "Where are you?", direction: "incoming" }],
      "Text message remove button keyboard before undo storage"
    );
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "Add message",
      { timeout: 5000 }
    );

    await page.keyboard.press("Control+Z");
    await page.getByLabel("Message 2 text").waitFor({ state: "visible", timeout: 5000 });
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" }
      ],
      "Text message remove button keyboard undo storage"
    );

    await page.keyboard.press("Control+Y");
    await page.getByLabel("Message 2 text").waitFor({ state: "detached", timeout: 5000 });
    await expectStoredTextMessageEntries(
      page,
      [{ sender: "Detective", text: "Where are you?", direction: "incoming" }],
      "Text message remove button keyboard redo storage"
    );
  });

  await runStep(results, "text message direction button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted for direction button keyboard undo");

    await page.getByLabel("Message 1 sender").fill("Detective");
    await page.getByLabel("Message 1 text").fill("Where are you?");
    await clickButton(page, "Set message 1 outgoing");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "outgoing" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message direction button focus keyboard undo setup"
    );

    const outgoingButton = page.getByRole("button", { name: "Set message 1 outgoing", exact: true });
    const buttonHasFocus = await outgoingButton.evaluate((button) => document.activeElement === button);
    if (!buttonHasFocus) {
      throw new Error("Text message direction button did not keep focus for keyboard Undo/Redo coverage");
    }

    await page.keyboard.press("Control+Z");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message direction button focus keyboard undo storage"
    );

    await outgoingButton.focus();
    await page.keyboard.press("Control+Y");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "outgoing" },
        { sender: "B", text: "", direction: "outgoing" }
      ],
      "Text message direction button focus keyboard redo storage"
    );
  });

  await runStep(results, "text message add direction remove and reload", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message inserted for row controls");

    await page.getByLabel("Message 1 sender").fill("Detective");
    await page.getByLabel("Message 1 text").fill("Where are you?");
    await page.getByLabel("Message 2 sender").fill("Witness");
    await page.getByLabel("Message 2 text").fill("Outside.");
    await clickButton(page, "Add message");
    await page.getByLabel("Message 3 sender").fill("Captain");
    await page.getByLabel("Message 3 text").fill("Meet me there.");
    await clickButton(page, "Set message 3 outgoing");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" },
        { sender: "Captain", text: "Meet me there.", direction: "outgoing" }
      ],
      "Text message outgoing direction"
    );
    await clickButton(page, "Undo");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" },
        { sender: "Captain", text: "Meet me there.", direction: "incoming" }
      ],
      "Undo text message outgoing direction"
    );
    await clickButton(page, "Redo");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" },
        { sender: "Captain", text: "Meet me there.", direction: "outgoing" }
      ],
      "Redo text message outgoing direction"
    );
    await clickButton(page, "Remove message 2");

    await waitForStoredProjectToInclude(page, ["Detective", "Where are you?", "Captain", "Meet me there."], "Text message row controls");
    await page.waitForFunction(
      () => !(localStorage.getItem("kdp-editor.projects") ?? "").includes("Witness") && !(localStorage.getItem("kdp-editor.projects") ?? "").includes("Outside."),
      { timeout: 5000 }
    );
    const savedRowEntries = [
      { sender: "Detective", text: "Where are you?", direction: "incoming" },
      { sender: "Captain", text: "Meet me there.", direction: "outgoing" }
    ];
    await expectStoredTextMessageEntries(page, savedRowEntries, "Saved text message row controls");
    await focusChapterEditor(page);
    await waitForEditorToolbarUnavailable(page, false, "Toolbar restored after text message row removal");
    await clickButton(page, "Undo");
    await expectStoredTextMessageEntries(
      page,
      [
        { sender: "Detective", text: "Where are you?", direction: "incoming" },
        { sender: "Witness", text: "Outside.", direction: "outgoing" },
        { sender: "Captain", text: "Meet me there.", direction: "outgoing" }
      ],
      "Undo text message row removal"
    );
    await clickButton(page, "Redo");
    await expectStoredTextMessageEntries(page, savedRowEntries, "Redo text message row removal");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const storedEntries = await storedTextMessageEntries(page);
    const senderOne = await page.getByLabel("Message 1 sender").inputValue();
    const textOne = await page.getByLabel("Message 1 text").inputValue();
    const senderTwo = await page.getByLabel("Message 2 sender").inputValue();
    const textTwo = await page.getByLabel("Message 2 text").inputValue();
    const outgoingPressed = await page.getByRole("button", { name: "Set message 2 outgoing", exact: true }).getAttribute("aria-pressed");
    const messageThreeCount = await page.getByLabel("Message 3 text").count();

    if (
      senderOne !== "Detective" ||
      textOne !== "Where are you?" ||
      senderTwo !== "Captain" ||
      textTwo !== "Meet me there." ||
      outgoingPressed !== "true" ||
      messageThreeCount !== 0 ||
      storedEntries.length !== 2 ||
      storedEntries[1]?.direction !== "outgoing"
    ) {
      throw new Error(
        `Reloaded text message row controls were wrong: ${JSON.stringify({ senderOne, textOne, senderTwo, textTwo, outgoingPressed, messageThreeCount, storedEntries })}`
      );
    }

    await clickButton(page, "Read");
    const readBlock = page.locator(".text-message-block");
    await readBlock.waitFor({ state: "visible", timeout: 5000 });
    const incomingRow = readBlock.locator(".text-message-row.incoming");
    const outgoingRow = readBlock.locator(".text-message-row.outgoing");
    await incomingRow.waitFor({ state: "visible", timeout: 5000 });
    await outgoingRow.waitFor({ state: "visible", timeout: 5000 });
    const readHtml = await readBlock.evaluate((node) => node.innerHTML);
    if (
      !readHtml.includes("Detective") ||
      !readHtml.includes("Where are you?") ||
      !readHtml.includes("Captain") ||
      !readHtml.includes("Meet me there.") ||
      !/text-message-row outgoing/.test(readHtml)
    ) {
      throw new Error(`Read view did not render text message rows correctly. DOM: ${readHtml}`);
    }
  });

  await runStep(results, "text message block keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Before message After message");
    await placeCursorAfterEditorText(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message before follow-up typing");

    await placeCursorAfterEditorText(page, "After message");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, /After message tail/, true, "Typed after text message block");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /After message tail/, false, "Undo typed text after text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Undo typed text kept text message block");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /After message tail/, true, "Redo typed text after text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Redo typed text kept text message block");
  });

  await runStep(results, "text message reload and backspace delete", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message reload delete setup");
    await page.getByLabel("Message 1 sender").fill("Delete sender");
    await page.getByLabel("Message 1 text").fill("Backspace delete message");
    await reloadAfterSetup(page, ['"type":"text-message"', "Backspace delete message"], "Text message reload delete setup");

    const toolbar = page.locator(".text-message-node-toolbar");
    await toolbar.waitFor({ state: "visible", timeout: 5000 });
    await toolbar.click();
    await page.keyboard.press("Backspace");

    const afterBackspace = await html(page);
    if (/data-type="text-message"/.test(afterBackspace)) {
      throw new Error(`Text message stayed after reload + Backspace. DOM: ${afterBackspace}`);
    }
    await waitForStoredProjectToExclude(page, ['"type":"text-message"', "Backspace delete message"], "Deleted text message");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Undo restored backspace-deleted text message");
    await waitForToolbarInputValue(page, "Message 1 sender", "Delete sender", "Undo restored text message sender");
    await waitForToolbarInputValue(page, "Message 1 text", "Backspace delete message", "Undo restored text message text");
    await waitForStoredProjectToInclude(page, ['"type":"text-message"', "Backspace delete message"], "Undo restored text message storage");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /data-type="text-message"/, false, "Redo backspace-deleted text message");
    await waitForStoredProjectToExclude(page, ['"type":"text-message"', "Backspace delete message"], "Redo deleted text message storage");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (/data-type="text-message"/.test(afterReload)) {
      throw new Error(`Backspace-deleted text message returned after reload. DOM: ${afterReload}`);
    }
  });

  await runStep(results, "text message reload and delete", async (page) => {
    await resetEditor(page, "Before message");
    await clickButton(page, "Insert text message block");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Text message reload delete setup");
    await page.getByLabel("Message 1 sender").fill("Delete key sender");
    await page.getByLabel("Message 1 text").fill("Delete key message");
    await reloadAfterSetup(page, ['"type":"text-message"', "Delete key message"], "Text message reload delete setup");

    const body = page.locator(".text-message-node-body").first();
    await body.waitFor({ state: "visible", timeout: 5000 });
    await body.evaluate((node) => {
      node.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    await page.keyboard.press("Delete");

    const afterDelete = await html(page);
    if (/data-type="text-message"/.test(afterDelete)) {
      throw new Error(`Text message stayed after reload + Delete. DOM: ${afterDelete}`);
    }
    await waitForStoredProjectToExclude(page, ['"type":"text-message"', "Delete key message"], "Deleted text message");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /data-type="text-message"/, true, "Undo restored Delete-removed text message");
    await waitForToolbarInputValue(page, "Message 1 sender", "Delete key sender", "Undo restored Delete text message sender");
    await waitForToolbarInputValue(page, "Message 1 text", "Delete key message", "Undo restored Delete text message text");
    await waitForStoredProjectToInclude(page, ['"type":"text-message"', "Delete key message"], "Undo restored Delete text message storage");

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /data-type="text-message"/, false, "Redo Delete-removed text message");
    await waitForStoredProjectToExclude(page, ['"type":"text-message"', "Delete key message"], "Redo deleted Delete text message storage");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (/data-type="text-message"/.test(afterReload)) {
      throw new Error(`Delete-removed text message returned after reload. DOM: ${afterReload}`);
    }
  });

  await runStep(results, "footnote insert edit reload delete", async (page) => {
    const ensureFootnoteEditorOpen = async () => {
      if ((await page.getByLabel("Footnote text").count()) === 0) {
        await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
      }
      await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });
    };
    await resetEditor(page, "Sentence with note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });

    await ensureFootnoteEditorOpen();
    await page.getByLabel("Footnote text").fill("Browser QA footnote");
    await clickButton(page, "Done");
    await waitForStoredProjectToInclude(page, ["Browser QA footnote"], "Footnote edit");
    await placeCursorAfterEditorText(page, "Sentence");

    await clickButton(page, "Undo");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await waitForStoredProjectToExclude(page, ["Browser QA footnote"], "Footnote edit undo text");
    await ensureFootnoteEditorOpen();
    await waitForToolbarInputValue(page, "Footnote text", "", "Footnote edit undo kept empty inserted note");
    await clickButton(page, "Done");
    await placeCursorAfterEditorText(page, "Sentence");

    await clickButton(page, "Redo");
    await ensureFootnoteEditorOpen();
    await waitForToolbarInputValue(page, "Footnote text", "Browser QA footnote", "Footnote edit redo restored text");
    await clickButton(page, "Done");
    await waitForStoredProjectToInclude(page, ["Browser QA footnote"], "Footnote edit redo storage");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    const reloadedText = await page.getByLabel("Footnote text").inputValue();
    if (reloadedText !== "Browser QA footnote") {
      throw new Error(`Reloaded footnote text was wrong: ${reloadedText}`);
    }

    await clickButton(page, "Remove");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "detached", timeout: 5000 });
    await waitForStoredProjectToInclude(page, ["Sentence with note"], "Footnote remove text");
    await page.waitForFunction(
      () => !(localStorage.getItem("kdp-editor.projects") ?? "").includes("Browser QA footnote"),
      { timeout: 5000 }
    );

    await clickButton(page, "Undo");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await waitForStoredProjectToInclude(page, ["Browser QA footnote", "footnote-ref"], "Undo restored removed footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await waitForToolbarInputValue(page, "Footnote text", "Browser QA footnote", "Undo restored removed footnote field");

    await clickButton(page, "Redo");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "detached", timeout: 5000 });
    await page.waitForFunction(
      () => !(localStorage.getItem("kdp-editor.projects") ?? "").includes("Browser QA footnote"),
      { timeout: 5000 }
    );

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const removedMarkerCount = await page.getByRole("button", { name: "Edit footnote", exact: true }).count();
    if (removedMarkerCount !== 0) {
      throw new Error(`Removed footnote marker was still visible after reload. Count: ${removedMarkerCount}`);
    }
    const stored = await page.evaluate(() => localStorage.getItem("kdp-editor.projects") ?? "");
    if (stored.includes("Browser QA footnote")) {
      throw new Error(`Removed footnote text was still saved: ${stored.slice(0, 500)}`);
    }
  });

  await runStep(results, "footnote insert button focus keyboard undo redo", async (page) => {
    await resetEditor(page, "Before footnote After footnote");
    await placeCursorAfterEditorText(page, "Before footnote");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });

    const insertFootnoteButton = page.getByRole("button", { name: "Insert footnote", exact: true });
    await insertFootnoteButton.focus();
    await page.keyboard.press("Control+Z");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "detached", timeout: 5000 });
    await waitForEditorHtml(page, /footnote-reference-node/, false, "Footnote insert keyboard undo removed marker");
    await waitForEditorHtml(page, "Before footnote After footnote", true, "Footnote insert keyboard undo preserved text");

    await insertFootnoteButton.focus();
    await page.keyboard.press("Control+Y");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await waitForEditorHtml(page, /footnote-reference-node/, true, "Footnote insert keyboard redo restored marker");
    await waitForEditorHtml(page, "Before footnote", true, "Footnote insert keyboard redo preserved before text");
    await waitForEditorHtml(page, "After footnote", true, "Footnote insert keyboard redo preserved after text");
  });

  await runStep(results, "untouched footnote button undo reconnects toolbar", async (page) => {
    await resetEditor(page, "Sentence with untouched note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    const marker = page.getByRole("button", { name: "Edit footnote", exact: true });
    await marker.click();
    const doneButton = page.getByRole("button", { name: "Done", exact: true });
    await doneButton.focus();

    await page.keyboard.press(`${modKey}+Z`);
    await marker.waitFor({ state: "detached", timeout: 5000 });
    await waitForEditorToolbarUnavailable(page, false, "Untouched footnote button Undo toolbar reconnect");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Chapter editor", null, {
      timeout: 5000
    });

    await page.keyboard.press(redoKey);
    await marker.waitFor({ state: "visible", timeout: 5000 });
  });

  await runStep(results, "footnote remove button keyboard undo redo", async (page) => {
    await resetEditor(page, "Sentence with note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").fill("Keyboard remove footnote");
    await clickButton(page, "Done");
    await waitForStoredProjectToInclude(page, ["Keyboard remove footnote"], "Footnote remove button keyboard setup");

    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });
    const removeButton = page.getByRole("button", { name: "Remove", exact: true });
    await removeButton.focus();
    const removeHasFocus = await removeButton.evaluate((button) => document.activeElement === button);
    if (!removeHasFocus) {
      throw new Error("Footnote Remove button did not receive focus for keyboard Undo/Redo coverage");
    }

    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "detached", timeout: 5000 });
    await waitForStoredProjectToExclude(page, ["Keyboard remove footnote"], "Footnote keyboard remove deleted storage");

    await page.keyboard.press("Control+Z");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await waitForStoredProjectToInclude(page, ["Keyboard remove footnote", "footnote-ref"], "Footnote keyboard remove undo storage");

    const restoredMarker = page.getByRole("button", { name: "Edit footnote", exact: true });
    await restoredMarker.focus();
    await page.keyboard.press("Control+Y");
    await restoredMarker.waitFor({ state: "detached", timeout: 5000 });
    await waitForStoredProjectToExclude(page, ["Keyboard remove footnote"], "Footnote keyboard remove redo storage");
  });

  await runStep(results, "footnote done button keyboard undo redo", async (page) => {
    await resetEditor(page, "Sentence with note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").fill("Done keyboard footnote");
    await waitForStoredProjectToInclude(page, ["Done keyboard footnote"], "Footnote done keyboard setup");

    const doneButton = page.getByRole("button", { name: "Done", exact: true });
    await doneButton.focus();
    const doneHasFocus = await doneButton.evaluate((button) => document.activeElement === button);
    if (!doneHasFocus) {
      throw new Error("Footnote Done button did not receive focus for keyboard Undo/Redo coverage");
    }

    await page.keyboard.press("Enter");
    await page.getByLabel("Footnote text").waitFor({ state: "detached", timeout: 5000 });
    await page.keyboard.press("Control+Z");
    await waitForStoredProjectToExclude(page, ["Done keyboard footnote"], "Footnote done keyboard undo storage");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await waitForToolbarInputValue(page, "Footnote text", "", "Footnote done keyboard undo restored empty note");

    await clickButton(page, "Done");
    await page.keyboard.press("Control+Y");
    await waitForStoredProjectToInclude(page, ["Done keyboard footnote"], "Footnote done keyboard redo storage");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await waitForToolbarInputValue(page, "Footnote text", "Done keyboard footnote", "Footnote done keyboard redo restored note");
  });

  await runStep(results, "footnote input keyboard undo redo", async (page) => {
    await resetEditor(page, "Sentence with note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();

    const footnoteInput = page.getByLabel("Footnote text");
    await footnoteInput.fill("Original note");
    await waitForStoredProjectToInclude(page, ["Original note"], "Footnote input keyboard undo setup");

    await clickButton(page, "Done");
    await reloadAfterSetup(page, ["Original note", "footnote-ref"], "Footnote input native undo history baseline");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await waitForToolbarButtonDisabled(page, "Undo", true, "Footnote input native undo baseline Undo");
    await waitForToolbarButtonDisabled(page, "Redo", true, "Footnote input native undo baseline Redo");

    await footnoteInput.click();
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.insertText("Changed note");
    await waitForToolbarInputValue(page, "Footnote text", "Changed note", "Footnote input before keyboard undo");
    await waitForStoredProjectToInclude(page, ["Changed note"], "Footnote input before keyboard undo storage");

    await page.keyboard.press(`${modKey}+Z`);
    await waitForToolbarInputValue(page, "Footnote text", "Original note", "Footnote input keyboard undo restored original");
    await waitForStoredProjectToInclude(page, ["Original note"], "Footnote input keyboard undo storage");
    await waitForStoredProjectToExclude(page, ["Changed note"], "Footnote input keyboard undo removed changed note");

    await footnoteInput.blur();
    await waitForToolbarButtonDisabled(page, "Undo", true, "Footnote input native undo exhausted editor Undo");
    await waitForToolbarButtonDisabled(page, "Redo", false, "Footnote input native undo preserved editor Redo");
    await clickButton(page, "Redo");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await waitForToolbarInputValue(page, "Footnote text", "Changed note", "Footnote input keyboard redo restored change");
    await waitForStoredProjectToInclude(page, ["Changed note"], "Footnote input keyboard redo storage");
    await waitForStoredProjectToExclude(page, ["Original note"], "Footnote input keyboard redo removed original note");
  });

  await runStep(results, "footnote property edits undo redo", async (page) => {
    const ensureFootnoteEditorOpen = async () => {
      if ((await page.getByLabel("Footnote text").count()) === 0) {
        const editButton = page.getByRole("button", { name: "Edit footnote", exact: true });
        await editButton.waitFor({ state: "visible", timeout: 5000 });
        await editButton.click();
      }
      await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });
    };
    const waitForFootnoteTextValue = async (expected, label) => {
      const deadline = Date.now() + 3000;
      let value = "";
      while (Date.now() < deadline) {
        await ensureFootnoteEditorOpen();
        value = await page.getByLabel("Footnote text").inputValue();
        if (value === expected) return;
        await page.waitForTimeout(50);
      }
      throw new Error(`${label} footnote text was ${value}, expected ${expected}`);
    };
    await resetEditor(page, "Sentence with note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();

    const footnoteInput = page.getByLabel("Footnote text");
    await footnoteInput.fill("Original note");
    await waitForStoredProjectToInclude(page, ["Original note"], "Footnote toolbar undo setup");

    await footnoteInput.blur();
    await footnoteInput.focus();
    await footnoteInput.fill("Changed note");
    await waitForFootnoteTextValue("Changed note", "Footnote field before toolbar undo");
    await waitForStoredProjectToInclude(page, ["Changed note"], "Footnote before toolbar undo storage");

    await clickButton(page, "Undo");
    await waitForFootnoteTextValue("Original note", "Footnote toolbar undo restored field");
    await waitForStoredProjectToInclude(page, ["Original note"], "Footnote toolbar undo storage");
    await waitForStoredProjectToExclude(page, ["Changed note"], "Footnote toolbar undo removed changed note");

    await clickButton(page, "Redo");
    await waitForFootnoteTextValue("Changed note", "Footnote toolbar redo restored field");
    await waitForStoredProjectToInclude(page, ["Changed note"], "Footnote toolbar redo storage");
    await waitForStoredProjectToExclude(page, ["Original note"], "Footnote toolbar redo removed original note");
  });

  await runStep(results, "footnote editor closes when selection leaves marker", async (page) => {
    await resetEditor(page, "Sentence with popover note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });

    await placeCursorAfterEditorText(page, "Sentence");
    await page.getByLabel("Footnote text").waitFor({ state: "detached", timeout: 5000 });
  });

  await runStep(results, "footnote editor closes on chapter title focus", async (page) => {
    await resetEditor(page, "Sentence with title-focus note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });

    await page.getByLabel("Chapter title").focus();

    await page.getByLabel("Footnote text").waitFor({ state: "detached", timeout: 5000 });
  });

  await runStep(results, "footnote editor Escape closes and restores marker focus", async (page) => {
    await resetEditor(page, "Sentence with escape note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    const marker = page.getByRole("button", { name: "Edit footnote", exact: true });
    await marker.click();
    const footnoteInput = page.getByLabel("Footnote text");
    await footnoteInput.waitFor({ state: "visible", timeout: 5000 });
    await footnoteInput.focus();

    await page.keyboard.press("Escape");

    await footnoteInput.waitFor({ state: "detached", timeout: 5000 });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Edit footnote", null, {
      timeout: 5000
    });
    if (await page.getByRole("button", { name: "Find and replace", exact: true }).isDisabled()) {
      throw new Error("Footnote Escape left the editor toolbar disconnected");
    }

    await marker.click();
    await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });
    await page.getByLabel("Chapter editor").focus();
    await page.keyboard.press("Escape");
    await page.getByLabel("Footnote text").waitFor({ state: "detached", timeout: 5000 });

    await marker.click();
    await page.getByLabel("Footnote text").waitFor({ state: "visible", timeout: 5000 });
    await marker.focus();
    await page.keyboard.press("Escape");
    await page.getByLabel("Footnote text").waitFor({ state: "detached", timeout: 5000 });
  });

  await runStep(results, "footnote keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Sentence with note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });

    await placeCursorAfterEditorText(page, "note");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, /Sentence with note tail/, true, "Typed after footnote insertion");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /Sentence with note tail/, false, "Undo typed text after footnote insertion");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /Sentence with note tail/, true, "Redo typed text after footnote insertion");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });
  });

  await runStep(results, "footnote remove keeps follow-up typing history separate", async (page) => {
    await resetEditor(page, "Sentence with note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    const marker = page.getByRole("button", { name: "Edit footnote", exact: true });
    await marker.waitFor({ state: "visible", timeout: 5000 });
    await marker.click();
    await page.getByLabel("Footnote text").fill("Removed history note");
    await clickButton(page, "Done");

    await marker.click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await marker.waitFor({ state: "detached", timeout: 5000 });

    await placeCursorAfterEditorText(page, "note");
    await page.keyboard.insertText(" tail");
    await waitForEditorHtml(page, /Sentence with note tail/, true, "Typed after footnote removal");

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, /Sentence with note tail/, false, "Undo typing after footnote removal");
    if ((await marker.count()) !== 0) {
      throw new Error(`Undo typing restored the removed footnote. DOM: ${await html(page)}`);
    }

    await clickButton(page, "Undo");
    await marker.waitFor({ state: "visible", timeout: 5000 });

    await clickButton(page, "Redo");
    await marker.waitFor({ state: "detached", timeout: 5000 });
    await clickButton(page, "Redo");
    await waitForEditorHtml(page, /Sentence with note tail/, true, "Redo typing after footnote removal");
  });

  async function insertReloadAndSelectFootnote(page, noteText) {
    await resetEditor(page, "Sentence with keyboard note");
    await placeCursorAfterEditorText(page, "note");
    await clickButton(page, "Insert footnote");
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "visible", timeout: 5000 });

    await page.getByRole("button", { name: "Edit footnote", exact: true }).click();
    await page.getByLabel("Footnote text").fill(noteText);
    await clickButton(page, "Done");
    await waitForStoredProjectToInclude(page, [noteText], "Footnote keyboard delete setup");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await ensureFindReplaceOpen(page);
    await page.getByLabel("Find text").fill(noteText);
    await clickButton(page, "Find next");
    await page
      .locator(".footnote-reference-node.is-selected, .footnote-reference-node.ProseMirror-selectednode")
      .waitFor({ state: "visible", timeout: 5000 });
    await page.getByLabel("Chapter editor").focus();
  }

  async function assertFootnoteDeletedAndReloaded(page, noteText, label) {
    await page.getByRole("button", { name: "Edit footnote", exact: true }).waitFor({ state: "detached", timeout: 5000 });
    await waitForStoredProjectToExclude(page, [noteText, "footnote-ref"], label);

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const markerCount = await page.getByRole("button", { name: "Edit footnote", exact: true }).count();
    if (markerCount !== 0) {
      throw new Error(`${label} marker returned after reload. Count: ${markerCount}`);
    }
    const stored = await page.evaluate(() => localStorage.getItem("kdp-editor.projects") ?? "");
    if (stored.includes(noteText)) {
      throw new Error(`${label} text was still saved after reload: ${stored.slice(0, 500)}`);
    }
  }

  await runStep(results, "footnote reload and backspace delete", async (page) => {
    const noteText = "Browser QA footnote backspace";
    await insertReloadAndSelectFootnote(page, noteText);
    await page.keyboard.press("Backspace");
    await assertFootnoteDeletedAndReloaded(page, noteText, "Backspace deleted footnote");
  });

  await runStep(results, "footnote reload and delete", async (page) => {
    const noteText = "Browser QA footnote delete";
    await insertReloadAndSelectFootnote(page, noteText);
    await page.keyboard.press("Delete");
    await assertFootnoteDeletedAndReloaded(page, noteText, "Delete removed footnote");
  });

  async function insertReloadSelectAndDeleteSmartBreak(page, options) {
    await resetEditor(page);
    await clickButton(page, options.button);
    const node = page.locator(options.selector);
    await node.waitFor({ state: "visible", timeout: 5000 });
    await reloadAfterSetup(page, [options.storedType], `${options.label} reload setup`);

    const reloadedNode = page.locator(options.selector);
    await reloadedNode.waitFor({ state: "visible", timeout: 5000 });
    await reloadedNode.click();
    await page.keyboard.press(options.key);

    const afterDelete = await html(page);
    if (options.pattern.test(afterDelete)) {
      throw new Error(`${options.label} stayed after reload + ${options.key}. DOM: ${afterDelete}`);
    }
    await waitForStoredProjectToExclude(page, [options.storedType], `${options.label} ${options.key} delete`);

    await clickButton(page, "Undo");
    await waitForEditorHtml(page, options.pattern, true, `${options.label} ${options.key} undo restored`);
    await waitForStoredProjectToInclude(page, [options.storedType], `${options.label} ${options.key} undo storage`);

    await clickButton(page, "Redo");
    await waitForEditorHtml(page, options.pattern, false, `${options.label} ${options.key} redo removed`);
    await waitForStoredProjectToExclude(page, [options.storedType], `${options.label} ${options.key} redo storage`);

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    const afterReload = await html(page);
    if (options.pattern.test(afterReload)) {
      throw new Error(`${options.label} returned after delete reload. DOM: ${afterReload}`);
    }
  }

  await runStep(results, "scene break selection and delete", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Insert scene break");
    const node = page.locator('[data-type="scene-break"]');
    await node.waitFor({ state: "visible", timeout: 5000 });
    await node.click();
    await page.keyboard.press("Delete");
    const afterDelete = await html(page);
    if (/data-type="scene-break"/.test(afterDelete)) {
      throw new Error(`Scene break stayed after click + Delete. DOM: ${afterDelete}`);
    }
  });

  await runStep(results, "scene break reload and backspace delete", async (page) => {
    await insertReloadSelectAndDeleteSmartBreak(page, {
      button: "Insert scene break",
      selector: '[data-type="scene-break"]',
      pattern: /data-type="scene-break"/,
      storedType: '"type":"scene-break"',
      key: "Backspace",
      label: "Scene break"
    });
  });

  await runStep(results, "scene break reload and delete", async (page) => {
    await insertReloadSelectAndDeleteSmartBreak(page, {
      button: "Insert scene break",
      selector: '[data-type="scene-break"]',
      pattern: /data-type="scene-break"/,
      storedType: '"type":"scene-break"',
      key: "Delete",
      label: "Scene break"
    });
  });

  await runStep(results, "ornamental break selection and delete", async (page) => {
    await resetEditor(page);
    await clickButton(page, "Insert ornamental break");
    const node = page.locator('[data-type="ornamental-break"]');
    await node.waitFor({ state: "visible", timeout: 5000 });
    await node.click();
    await page.keyboard.press("Delete");
    const afterDelete = await html(page);
    if (/data-type="ornamental-break"/.test(afterDelete)) {
      throw new Error(`Ornamental break stayed after click + Delete. DOM: ${afterDelete}`);
    }
  });

  await runStep(results, "ornamental break reload and backspace delete", async (page) => {
    await insertReloadSelectAndDeleteSmartBreak(page, {
      button: "Insert ornamental break",
      selector: '[data-type="ornamental-break"]',
      pattern: /data-type="ornamental-break"/,
      storedType: '"type":"ornamental-break"',
      key: "Backspace",
      label: "Ornamental break"
    });
  });

  await runStep(results, "ornamental break reload and delete", async (page) => {
    await insertReloadSelectAndDeleteSmartBreak(page, {
      button: "Insert ornamental break",
      selector: '[data-type="ornamental-break"]',
      pattern: /data-type="ornamental-break"/,
      storedType: '"type":"ornamental-break"',
      key: "Delete",
      label: "Ornamental break"
    });
  });
} finally {
  await browser.close();
}

const failed = results.filter((item) => item.status === "fail");
console.log(JSON.stringify({ url, results }, null, 2));
if (failed.length > 0) {
  process.exitCode = 1;
}
