import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const url = process.env.KDP_EDITOR_URL ?? "http://127.0.0.1:5173/";
const modKey = process.platform === "darwin" ? "Meta" : "Control";
const redoKey = process.platform === "darwin" ? "Meta+Shift+Z" : "Control+Y";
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

async function openWritingWorkspace(page) {
  const writing = page.getByRole("button", { name: "Writing", exact: true });
  if (await writing.isVisible({ timeout: 5000 }).catch(() => false)) {
    await writing.click();
  }
  await page.getByLabel("Chapter editor").waitFor({ state: "visible", timeout: 10000 });
}

async function replaceEditorText(page, text) {
  const editor = page.getByLabel("Chapter editor");
  await editor.click();
  await page.keyboard.press(`${modKey}+A`);
  await page.keyboard.press(`${modKey}+A`);
  await page.keyboard.press(`${modKey}+A`);
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText(text);
}

async function assertHidden(locator, label) {
  if ((await locator.count()) !== 0) {
    throw new Error(`${label} should be hidden by the current KDP filter.`);
  }
}

await fs.mkdir(outputDir, { recursive: true });

const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
const page = await context.newPage();

try {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
  await openWritingWorkspace(page);

  await page.locator('[data-tool="settings"]').click();
  const titleInput = page.getByLabel("Main title");
  const originalTitle = await titleInput.inputValue();
  await titleInput.fill("KDP filter history QA");

  await page.getByTitle("KDP").click();
  await page.getByRole("heading", { name: "KDP Proof Cockpit" }).waitFor({ state: "visible", timeout: 5000 });
  await page.getByText(/Blocked for export|Needs review before export|Looks ready for export/).waitFor({
    state: "visible",
    timeout: 5000
  });
  await page.getByLabel("KDP issue counts").waitFor({ state: "visible", timeout: 5000 });

  await page.getByLabel("Filter KDP issues").selectOption("error");
  await page.getByText("Missing author").waitFor({ state: "visible", timeout: 5000 });
  await assertHidden(page.getByText("Missing book description"), "Warning issue");

  await page.getByLabel("Filter KDP issues").selectOption("warning");
  await page.getByText("Missing book description").waitFor({ state: "visible", timeout: 5000 });
  await assertHidden(page.getByText("Missing author"), "Error issue");
  await page.getByLabel("Filter KDP issues").focus();
  await page.keyboard.press(`${modKey}+Z`);
  await page.locator('[data-tool="settings"]').click();
  if ((await titleInput.inputValue()) !== "KDP filter history QA") {
    throw new Error(`KDP filter Undo changed Book title to ${await titleInput.inputValue()}`);
  }
  await titleInput.focus();
  await page.keyboard.press(`${modKey}+Z`);
  if ((await titleInput.inputValue()) !== originalTitle) {
    throw new Error(`Settings Undo restored ${await titleInput.inputValue()} instead of ${originalTitle}`);
  }
  await page.getByTitle("KDP").click();
  await page.getByLabel("Filter KDP issues").selectOption("warning");
  await page.getByLabel("Filter KDP issues").focus();
  await page.keyboard.press(redoKey);
  await page.locator('[data-tool="settings"]').click();
  if ((await titleInput.inputValue()) !== originalTitle) {
    throw new Error(`KDP filter Redo changed Book title to ${await titleInput.inputValue()}`);
  }
  await page.getByTitle("KDP").click();

  await replaceEditorText(page, "Page 1");
  const pageArtifactIssue = page.getByRole("button", { name: /Possible page artifact/i });
  await pageArtifactIssue.click();
  if ((await pageArtifactIssue.getAttribute("aria-pressed")) !== "true") {
    throw new Error("Clicked KDP issue did not stay selected.");
  }
  await page.locator('[data-block-id][data-active-proof="true"]').waitFor({ state: "visible", timeout: 5000 });

  console.log(JSON.stringify({ url, status: "pass" }, null, 2));
} catch (error) {
  const screenshot = path.join(outputDir, "kdp-proof-qa-failure.png");
  await page.screenshot({ path: screenshot, fullPage: false }).catch(() => {});
  console.log(
    JSON.stringify(
      {
        url,
        status: "fail",
        message: error instanceof Error ? error.message : String(error),
        screenshot
      },
      null,
      2
    )
  );
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
