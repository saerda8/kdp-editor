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

const markdown = [
  "# First",
  "",
  "Hi",
  "",
  "![Map](images/map.png)",
  "",
  "![Plan](images/plan.png)",
  "",
  "Page 12",
  "",
  "Page 13",
  "",
  "Page 14",
  "",
  "Page 15",
  "",
  "Page 16",
  "",
  "| A | B | C | D | E |",
  "| --- | --- | --- | --- | --- |",
  "| 1 | 2 | 3 | 4 | 5 |",
  "",
  "# Second",
  "",
  "Body text"
].join("\n");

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
  await page.getByLabel("Document toolbar").waitFor({ state: "visible", timeout: 10000 });
}

async function openFilesPanel(page) {
  await page.getByTitle("Files").click();
  await page.getByRole("heading", { name: "Import & Export" }).waitFor({ state: "visible", timeout: 5000 });
}

async function assertVisible(page, text) {
  await page.getByText(text, { exact: true }).waitFor({ state: "visible", timeout: 5000 });
}

async function assertImportDiagnosticNavigation(page) {
  await page.getByLabel("Filter import report issues").selectOption("warning");
  await page.getByText("Possible page artifact").first().waitFor({ state: "visible", timeout: 5000 });

  await page.getByLabel("Filter import report issues").selectOption("info");
  await page.getByText("Wide or dense table").waitFor({ state: "visible", timeout: 5000 });
  if ((await page.getByText("Possible page artifact").count()) !== 0) {
    throw new Error("Warning import issue should be hidden by the info filter.");
  }

  await page.getByLabel("Filter import report issues").selectOption("warning");
  const pageArtifactIssue = page.getByRole("button", { name: /Possible page artifact/ }).first();
  await pageArtifactIssue.click();
  if ((await pageArtifactIssue.getAttribute("aria-pressed")) !== "true") {
    throw new Error("Clicked import report issue did not stay selected.");
  }
  await page.locator('[aria-label="Chapter editor"] [data-active-proof="true"]').waitFor({
    state: "visible",
    timeout: 5000
  });
}

async function run() {
  await fs.mkdir(outputDir, { recursive: true });
  const browser = await launchBrowser();
  const results = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  const page = await context.newPage();

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    await openWritingWorkspace(page);
    await openFilesPanel(page);
    await page.getByLabel("Import manuscript").setInputFiles({
      name: "diagnostics.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(markdown, "utf8")
    });

    await assertVisible(page, "Import report");
    await assertVisible(page, "diagnostics.md");
    await assertVisible(page, "2 chapters");
    await assertVisible(page, "2 images");
    await assertVisible(page, "1 table");
    await page.getByText("Image file not embedded", { exact: true }).first().waitFor({ state: "visible", timeout: 5000 });
    await page.getByText("Possible page artifact", { exact: true }).first().waitFor({ state: "visible", timeout: 5000 });
    await page.getByLabel("Filter import report issues").selectOption("warning");
    await page.getByRole("button", { name: /Show all 7 issues for diagnostics.md/ }).click();
    await page.getByText('"Page 16" looks like page furniture imported as manuscript text.').waitFor({
      state: "visible",
      timeout: 5000
    });

    await page.locator('[data-tool="settings"]').click();
    const titleInput = page.getByLabel("Main title");
    const originalTitle = await titleInput.inputValue();
    await titleInput.fill("Import filter history QA");
    await openFilesPanel(page);
    const fileInput = page.getByLabel("Import manuscript");
    await fileInput.focus();
    await page.keyboard.press(`${modKey}+Z`);
    await page.locator('[data-tool="settings"]').click();
    if ((await titleInput.inputValue()) !== "Import filter history QA") {
      throw new Error(`Import file input Undo changed Book title to ${await titleInput.inputValue()}`);
    }
    await openFilesPanel(page);
    const issueFilter = page.getByLabel("Filter import report issues");
    await issueFilter.selectOption("warning");
    await issueFilter.focus();
    await page.keyboard.press(`${modKey}+Z`);
    await page.locator('[data-tool="settings"]').click();
    if ((await titleInput.inputValue()) !== "Import filter history QA") {
      throw new Error(`Import report filter Undo changed Book title to ${await titleInput.inputValue()}`);
    }
    await titleInput.focus();
    await page.keyboard.press(`${modKey}+Z`);
    if ((await titleInput.inputValue()) !== originalTitle) {
      throw new Error(`Settings Undo restored ${await titleInput.inputValue()} instead of ${originalTitle}`);
    }
    await openFilesPanel(page);
    await fileInput.focus();
    await page.keyboard.press(redoKey);
    await page.locator('[data-tool="settings"]').click();
    if ((await titleInput.inputValue()) !== originalTitle) {
      throw new Error(`Import file input Redo changed Book title to ${await titleInput.inputValue()}`);
    }
    await openFilesPanel(page);
    await issueFilter.selectOption("warning");
    await issueFilter.focus();
    await page.keyboard.press(redoKey);
    await page.locator('[data-tool="settings"]').click();
    if ((await titleInput.inputValue()) !== originalTitle) {
      throw new Error(`Import report filter Redo changed Book title to ${await titleInput.inputValue()}`);
    }
    await openFilesPanel(page);
    await assertImportDiagnosticNavigation(page);

    results.push({ label: "markdown import diagnostics report", status: "pass" });
  } catch (error) {
    const screenshot = path.join(outputDir, "import-qa-failure.png");
    await page.screenshot({ path: screenshot, fullPage: false }).catch(() => {});
    results.push({
      label: "markdown import diagnostics report",
      status: "fail",
      message: error instanceof Error ? error.message : String(error),
      screenshot
    });
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(JSON.stringify({ url, results }, null, 2));
  if (results.some((result) => result.status === "fail")) {
    process.exitCode = 1;
  }
}

await run();
