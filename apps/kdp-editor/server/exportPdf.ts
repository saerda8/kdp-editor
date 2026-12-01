import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium, type Browser } from "playwright";

const require = createRequire(import.meta.url);
const MAX_CONCURRENT_PAGES = 2;

let pagedPolyfill: string | null = null;
let sharedBrowser: Promise<Browser> | null = null;
let activePages = 0;
const pageWaitQueue: Array<() => void> = [];

function pagedPolyfillSource(): string {
  if (!pagedPolyfill) {
    // The package "exports" map hides dist/, so resolve the package entry and step up to its root.
    const packageDir = join(dirname(require.resolve("pagedjs")), "..");
    pagedPolyfill = readFileSync(join(packageDir, "dist", "paged.polyfill.min.js"), "utf8");
  }
  return pagedPolyfill;
}

async function getBrowser(): Promise<Browser> {
  const current = sharedBrowser;
  if (current) {
    const existing = await current.catch(() => null);
    if (existing?.isConnected()) {
      return existing;
    }
    if (sharedBrowser === current) {
      sharedBrowser = null;
    }
  }

  if (!sharedBrowser) {
    const launching = chromium
      .launch()
      .then((instance) => {
        instance.on("disconnected", () => {
          if (sharedBrowser === launching) {
            sharedBrowser = null;
          }
        });
        return instance;
      })
      .catch((error) => {
        if (sharedBrowser === launching) {
          sharedBrowser = null;
        }
        throw error;
      });
    sharedBrowser = launching;
  }

  return sharedBrowser;
}

async function withPageLimit<T>(task: () => Promise<T>): Promise<T> {
  if (activePages >= MAX_CONCURRENT_PAGES) {
    await new Promise<void>((resolve) => {
      pageWaitQueue.push(resolve);
    });
  } else {
    activePages += 1;
  }

  try {
    return await task();
  } finally {
    const next = pageWaitQueue.shift();
    if (next) {
      next();
    } else {
      activePages -= 1;
    }
  }
}

export function stripScriptTags(html: string): string {
  let cleaned = html;
  const pairedScript = /<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/gi;
  while (pairedScript.test(cleaned)) {
    cleaned = cleaned.replace(pairedScript, "");
    pairedScript.lastIndex = 0;
  }
  return cleaned.replace(/<\/?script\b[^>]*>/gi, "");
}

function isAllowedPageRequestUrl(url: string): boolean {
  return /^(?:data|blob|about):/i.test(url);
}

export interface PdfExportOptions {
  /** Run Paged.js so @page margin boxes, running heads, folios and TOC page numbers are laid out. */
  paginate?: boolean;
}

export async function exportPdfFromHtml(html: string, options: PdfExportOptions = {}): Promise<Buffer> {
  const safeHtml = stripScriptTags(html);

  return withPageLimit(async () => {
    const page = await (await getBrowser()).newPage();
    try {
      await page.route("**/*", (route) => {
        if (isAllowedPageRequestUrl(route.request().url())) {
          return route.continue();
        }
        return route.abort();
      });

      await page.setContent(safeHtml, { waitUntil: "load" });
      if (options.paginate) {
        await page.evaluate(() => {
          (window as unknown as { PagedConfig: unknown }).PagedConfig = { auto: false };
        });
        await page.addScriptTag({ content: pagedPolyfillSource() });
        await page.evaluate(async () => {
          await (window as unknown as { PagedPolyfill: { preview: () => Promise<unknown> } }).PagedPolyfill.preview();
        });
      } else {
        await page.emulateMedia({ media: "print" });
      }
      return await page.pdf({ printBackground: true, preferCSSPageSize: true });
    } finally {
      await page.close();
    }
  });
}