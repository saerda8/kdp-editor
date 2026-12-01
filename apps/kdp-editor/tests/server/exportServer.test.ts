// @vitest-environment node
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const launchMock = vi.fn();
let activeTestBrowserConnected = false;

vi.mock("playwright", () => ({
  chromium: {
    launch: (...args: unknown[]) => launchMock(...args)
  }
}));

import { exportPdfFromHtml, stripScriptTags } from "../../server/exportPdf";
import { rejectCrossSiteApiRequests, registerExportRoutes } from "../../server/exportRoutes";

interface RouteDecision {
  url: string;
  action: "continue" | "abort";
}

function createFakeBrowser(options?: {
  connected?: () => boolean;
  onPageStart?: () => Promise<void> | void;
  routeDecisions?: RouteDecision[];
  capturedHtml?: string[];
  addedScripts?: number[];
}) {
  const listeners = new Map<string, Array<() => void>>();
  return {
    isConnected: options?.connected ?? (() => activeTestBrowserConnected),
    on: (event: string, listener: () => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    newPage: vi.fn(async () => {
      let routeHandler: ((route: { request: () => { url: () => string }; continue: () => Promise<void>; abort: () => Promise<void> }) => Promise<void>) | null =
        null;
      await options?.onPageStart?.();

      return {
        route: vi.fn(async (_pattern: string, handler: typeof routeHandler) => {
          routeHandler = handler;
        }),
        setContent: vi.fn(async (html: string) => {
          options?.capturedHtml?.push(html);
          if (routeHandler && options?.routeDecisions) {
            for (const url of [
              "about:blank",
              "data:image/png;base64,AAAA",
              "blob:http://127.0.0.1/abc",
              "http://127.0.0.1:4317/secret",
              "https://example.com/external.js",
              "file:///C:/Windows/win.ini"
            ]) {
              await routeHandler({
                request: () => ({ url: () => url }),
                continue: async () => {
                  options.routeDecisions?.push({ url, action: "continue" });
                },
                abort: async () => {
                  options.routeDecisions?.push({ url, action: "abort" });
                }
              });
            }
          }
        }),
        evaluate: vi.fn(async () => undefined),
        addScriptTag: vi.fn(async () => {
          options?.addedScripts?.push(1);
        }),
        emulateMedia: vi.fn(async () => undefined),
        pdf: vi.fn(async () => Buffer.from("%PDF-1.4 mock")),
        close: vi.fn(async () => undefined)
      };
    })
  };
}

describe("exportPdfFromHtml", () => {
  beforeEach(() => {
    activeTestBrowserConnected = false;
    launchMock.mockReset();
  });

  afterEach(() => {
    activeTestBrowserConnected = false;
  });

  it("strips script tags, blocks non-local schemes via page.route, and keeps Paged.js injection working", async () => {
    activeTestBrowserConnected = true;
    const routeDecisions: RouteDecision[] = [];
    const capturedHtml: string[] = [];
    const addedScripts: number[] = [];
    const fakeBrowser = createFakeBrowser({ routeDecisions, capturedHtml, addedScripts });
    launchMock.mockResolvedValue(fakeBrowser);

    expect(stripScriptTags('<p>Safe</p><SCRIPT src="http://evil/x.js"></SCRIPT><script>fetch("http://127.0.0.1")</script>')).toBe(
      "<p>Safe</p>"
    );

    const pdf = await exportPdfFromHtml("<html><body><script>alert(1)</script><p>Hello</p></body></html>", { paginate: true });
    expect(pdf.toString()).toContain("%PDF-1.4");
    expect(capturedHtml[0]).toBe("<html><body><p>Hello</p></body></html>");
    expect(addedScripts).toHaveLength(1);

    expect(routeDecisions).toEqual([
      { url: "about:blank", action: "continue" },
      { url: "data:image/png;base64,AAAA", action: "continue" },
      { url: "blob:http://127.0.0.1/abc", action: "continue" },
      { url: "http://127.0.0.1:4317/secret", action: "abort" },
      { url: "https://example.com/external.js", action: "abort" },
      { url: "file:///C:/Windows/win.ini", action: "abort" }
    ]);
  });

  it("recreates the shared browser when disconnected and limits concurrent pages to 2", async () => {
    let firstConnected = true;
    let secondConnected = true;
    let currentOpen = 0;
    let maxOpen = 0;
    const gates: Array<() => void> = [];

    const firstBrowser = createFakeBrowser({ connected: () => firstConnected });
    const secondBrowser = createFakeBrowser({
      connected: () => secondConnected,
      onPageStart: async () => {
        currentOpen += 1;
        maxOpen = Math.max(maxOpen, currentOpen);
        await new Promise<void>((resolve) => {
          gates.push(() => {
            currentOpen -= 1;
            resolve();
          });
        });
      }
    });

    launchMock.mockResolvedValueOnce(firstBrowser).mockResolvedValueOnce(secondBrowser);

    await exportPdfFromHtml("<p>First</p>");
    expect(launchMock).toHaveBeenCalledTimes(1);

    firstConnected = false;
    const tasks = [1, 2, 3, 4].map((index) => exportPdfFromHtml(`<p>Job ${index}</p>`));

    await vi.waitFor(() => {
      expect(gates).toHaveLength(2);
    });
    expect(maxOpen).toBe(2);
    expect(launchMock).toHaveBeenCalledTimes(2);

    gates.shift()?.();
    gates.shift()?.();
    await vi.waitFor(() => {
      expect(gates).toHaveLength(2);
    });
    expect(maxOpen).toBe(2);

    gates.shift()?.();
    gates.shift()?.();
    await Promise.all(tasks);
    secondConnected = false;
  });
});

describe("exportRoutes security and validation", () => {
  let server: Server | null = null;
  let baseUrl = "";

  beforeEach(async () => {
    activeTestBrowserConnected = true;
    const fakeBrowser = createFakeBrowser({ connected: () => activeTestBrowserConnected });
    launchMock.mockResolvedValue(fakeBrowser);

    const app = express();
    app.use("/api", rejectCrossSiteApiRequests);
    app.use(express.json({ limit: "25mb" }));
    registerExportRoutes(app);

    server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    activeTestBrowserConnected = false;
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server?.close((err) => (err ? reject(err) : resolve()));
      });
      server = null;
    }
  });

  it("guards missing or empty req.body on /api/export/pdf with 400 JSON", async () => {
    const noBodyRes = await fetch(`${baseUrl}/api/export/pdf`, { method: "POST" });
    expect(noBodyRes.status).toBe(400);
    await expect(noBodyRes.json()).resolves.toEqual({ error: "Missing html" });

    const emptyHtmlRes = await fetch(`${baseUrl}/api/export/pdf`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ html: "" })
    });
    expect(emptyHtmlRes.status).toBe(400);
    await expect(emptyHtmlRes.json()).resolves.toEqual({ error: "Missing html" });
  });

  it("rejects cross-site Origin headers on /api/* with 403 JSON while allowing localhost and 127.0.0.1", async () => {
    const blockedRes = await fetch(`${baseUrl}/api/export/pdf`, {
      method: "POST",
      headers: {
        Origin: "https://attacker.example",
        "content-type": "application/json"
      },
      body: JSON.stringify({ html: "<p>Hi</p>" })
    });
    expect(blockedRes.status).toBe(403);
    await expect(blockedRes.json()).resolves.toEqual({ error: "Cross-site requests are not allowed" });

    const spoofedRes = await fetch(`${baseUrl}/api/export/pdf`, {
      method: "POST",
      headers: {
        Origin: "http://localhost.attacker.example:5173",
        "content-type": "application/json"
      },
      body: JSON.stringify({ html: "<p>Hi</p>" })
    });
    expect(spoofedRes.status).toBe(403);

    const allowedLocalhost = await fetch(`${baseUrl}/api/export/pdf`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        "content-type": "application/json"
      },
      body: JSON.stringify({ html: "<p>Hi</p>" })
    });
    expect(allowedLocalhost.status).toBe(200);

    const allowedLoopback = await fetch(`${baseUrl}/api/export/pdf`, {
      method: "POST",
      headers: {
        Origin: "http://127.0.0.1:5173",
        "content-type": "application/json"
      },
      body: JSON.stringify({ html: "<p>Hi</p>" })
    });
    expect(allowedLoopback.status).toBe(200);
  });

  it("returns 413 JSON when an uploaded file exceeds 40 MB", async () => {
    const oversized = new Blob([new Uint8Array(40 * 1024 * 1024 + 1024)], { type: "application/pdf" });
    const form = new FormData();
    form.append("file", oversized, "huge.pdf");

    const response = await fetch(`${baseUrl}/api/import/pdf`, {
      method: "POST",
      body: form
    });
    expect(response.status).toBe(413);
    const payload = (await response.json()) as { error?: string };
    expect(payload.error).toMatch(/40\s*MB/i);
  });
});