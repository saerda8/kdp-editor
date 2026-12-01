import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const url = process.env.KDP_EDITOR_URL ?? "http://127.0.0.1:5173/";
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

async function saveBookSettings(page, title, subtitle, author) {
  const dialog = page.getByRole("dialog", { name: "Book settings" });
  await page.getByLabel("Main title").fill(title);
  await page.getByLabel("Subtitle").fill(subtitle);
  await page.getByLabel("Author").fill(author);
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "hidden", timeout: 5000 });
}

async function visibleBookTitles(page) {
  return page.locator(".book-card h2").allTextContents();
}

function assertEqual(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label} was wrong. Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
  }
}

async function run() {
  await fs.mkdir(outputDir, { recursive: true });
  const browser = await launchBrowser();
  const results = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  await context.addInitScript(() => localStorage.clear());
  const page = await context.newPage();

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.getByRole("heading", { name: "Your books" }).waitFor({ state: "visible", timeout: 5000 });

    await page.getByRole("button", { name: "Manage" }).click();
    await saveBookSettings(page, "Zeta Manual", "KDP basics", "Dana Writer");

    await page.getByRole("button", { name: "New book" }).click();
    await saveBookSettings(page, "Alpha Draft", "Opening volume", "Mara Vale");

    await page.getByRole("button", { name: "New book" }).click();
    await saveBookSettings(page, "Beta Notes", "Revision notebook", "Ilya Stone");

    await page.getByLabel("Search books").fill("mara");
    if ((await page.getByRole("article").count()) !== 1) {
      throw new Error("Search by author did not narrow the bookshelf to one book.");
    }
    assertEqual(await visibleBookTitles(page), ["Alpha Draft"], "Search result");

    await page.getByLabel("Search books").fill("");
    await page.getByLabel("Sort books").selectOption("title-asc");
    assertEqual(await visibleBookTitles(page), ["Alpha Draft", "Beta Notes", "Zeta Manual"], "Title sort");

    await page.getByLabel("Search books").fill("not on this shelf");
    await page.getByText("No matching books.").waitFor({ state: "visible", timeout: 5000 });
    if ((await page.getByRole("article").count()) !== 0) {
      throw new Error("Empty bookshelf search still showed book cards.");
    }

    results.push({ label: "bookshelf search sort and empty state", status: "pass" });
  } catch (error) {
    const screenshot = path.join(outputDir, "bookshelf-qa-failure.png");
    await page.screenshot({ path: screenshot, fullPage: false }).catch(() => {});
    results.push({
      label: "bookshelf search sort and empty state",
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
