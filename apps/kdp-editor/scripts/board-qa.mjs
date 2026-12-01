import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const url = process.env.KDP_EDITOR_URL ?? "http://127.0.0.1:5173/";
const modKey = process.platform === "darwin" ? "Meta" : "Control";
const outputDir = path.resolve("artifacts");

const browserCandidates = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
];

const expected = {
  synopsis: "Browser QA synopsis",
  status: "revision",
  pov: "Browser POV",
  location: "Browser Location",
  storyDate: "Browser Date",
  notes: "Browser board note"
};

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
  await page.getByLabel("Manuscript outline").waitFor({ state: "visible", timeout: 10000 });
}

async function openBoard(page) {
  await openWritingWorkspace(page);
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await page.getByRole("heading", { name: "Story Board" }).waitFor({ state: "visible", timeout: 5000 });
}

async function waitForStoredProjectToInclude(page, snippets, label) {
  await page
    .waitForFunction(
      (expectedSnippets) => {
        const projects = localStorage.getItem("kdp-editor.projects") ?? "";
        return expectedSnippets.every((snippet) => projects.includes(snippet));
      },
      snippets,
      { timeout: 5000 }
    )
    .catch(async () => {
      const stored = await page.evaluate(() => localStorage.getItem("kdp-editor.projects") ?? "");
      throw new Error(`${label} was not saved before reload. Stored projects: ${stored.slice(0, 500)}`);
    });
}

async function waitForButtonDisabled(page, name, expected, label) {
  const button = page.getByRole("button", { name, exact: true });
  const deadline = Date.now() + 5000;
  while ((await button.isDisabled()) !== expected && Date.now() < deadline) {
    await page.waitForTimeout(50);
  }
  if ((await button.isDisabled()) !== expected) {
    throw new Error(`${label} disabled state did not become ${expected}`);
  }
}

async function fillBoardMetadata(page) {
  await page.getByLabel("Synopsis for Chapter 1").fill(expected.synopsis);
  await page.getByLabel("Status for Chapter 1").selectOption(expected.status);
  await page.getByLabel("POV for Chapter 1").fill(expected.pov);
  await page.getByLabel("Location for Chapter 1").fill(expected.location);
  await page.getByLabel("Story date for Chapter 1").fill(expected.storyDate);
  await page.getByLabel("Notes for Chapter 1").fill(expected.notes);
}

async function readBoardMetadata(page) {
  return {
    synopsis: await page.getByLabel("Synopsis for Chapter 1").inputValue(),
    status: await page.getByLabel("Status for Chapter 1").inputValue(),
    pov: await page.getByLabel("POV for Chapter 1").inputValue(),
    location: await page.getByLabel("Location for Chapter 1").inputValue(),
    storyDate: await page.getByLabel("Story date for Chapter 1").inputValue(),
    notes: await page.getByLabel("Notes for Chapter 1").inputValue()
  };
}

function assertMetadata(actual) {
  for (const [key, value] of Object.entries(expected)) {
    if (actual[key] !== value) {
      throw new Error(`Reloaded board metadata was wrong: ${JSON.stringify(actual)}`);
    }
  }
}

async function assertBoardFilters(page) {
  await page.getByLabel("Search board").fill(expected.pov);
  await page.getByRole("button", { name: "Open Chapter 1" }).waitFor({ state: "visible", timeout: 5000 });

  await page.getByLabel("Status filter").selectOption(expected.status);
  await page.getByRole("button", { name: "Open Chapter 1" }).waitFor({ state: "visible", timeout: 5000 });

  await page.getByRole("button", { name: "Status", exact: true }).click();
  await page.getByRole("region", { name: "Revision chapters" }).waitFor({ state: "visible", timeout: 5000 });
  await page.getByRole("button", { name: "Open Chapter 1" }).waitFor({ state: "visible", timeout: 5000 });

  await page.getByLabel("Search board").fill("not present in this board");
  await page.getByText("No matching chapters.").waitFor({ state: "visible", timeout: 5000 });

  await page.getByLabel("Search board").fill("");
  await page.getByLabel("Status filter").selectOption("all");
  await page.getByRole("button", { name: "Sequence", exact: true }).click();
}

async function run() {
  await fs.mkdir(outputDir, { recursive: true });
  const browser = await launchBrowser();
  const results = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  const page = await context.newPage();

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    await openBoard(page);
    await fillBoardMetadata(page);
    await waitForStoredProjectToInclude(page, Object.values(expected).filter((value) => value !== expected.status), "Board metadata");

    await page.reload({ waitUntil: "domcontentloaded", timeout: 15000 });
    await openBoard(page);
    assertMetadata(await readBoardMetadata(page));

    const synopsis = page.getByLabel("Synopsis for Chapter 1");
    await waitForButtonDisabled(page, "Undo", true, "Board native undo baseline Undo");
    await waitForButtonDisabled(page, "Redo", true, "Board native undo baseline Redo");
    await synopsis.click();
    await page.keyboard.press(`${modKey}+A`);
    await page.keyboard.insertText("Updated board synopsis");
    await page.keyboard.press(`${modKey}+Z`);
    await synopsis.waitFor({ state: "visible", timeout: 5000 });
    if ((await synopsis.inputValue()) !== expected.synopsis) {
      throw new Error(`Board native Undo restored ${await synopsis.inputValue()} instead of ${expected.synopsis}`);
    }
    await synopsis.blur();
    await waitForButtonDisabled(page, "Undo", true, "Board native undo exhausted Book Undo");
    await waitForButtonDisabled(page, "Redo", false, "Board native undo preserved Book Redo");
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    if ((await synopsis.inputValue()) !== "Updated board synopsis") {
      throw new Error(`Board toolbar Redo restored ${await synopsis.inputValue()} instead of Updated board synopsis`);
    }

    const statusFilter = page.getByLabel("Status filter");
    await statusFilter.selectOption(expected.status);
    await statusFilter.focus();
    await page.keyboard.press(`${modKey}+Z`);
    if ((await statusFilter.inputValue()) !== expected.status) {
      throw new Error(`Board Status filter Undo changed the local filter to ${await statusFilter.inputValue()}`);
    }
    if ((await synopsis.inputValue()) !== "Updated board synopsis") {
      throw new Error(`Board Status filter Undo changed planning history to ${await synopsis.inputValue()}`);
    }
    await statusFilter.selectOption("all");

    await assertBoardFilters(page);

    await page.getByRole("button", { name: "Open Chapter 1" }).click();
    await page.getByLabel("Chapter editor").waitFor({ state: "visible", timeout: 5000 });

    results.push({ label: "board edit reload filter and open chapter", status: "pass" });
  } catch (error) {
    const screenshot = path.join(outputDir, "board-qa-failure.png");
    await page.screenshot({ path: screenshot, fullPage: false }).catch(() => {});
    results.push({
      label: "board edit reload filter and open chapter",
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
