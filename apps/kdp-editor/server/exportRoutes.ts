import type { Express, RequestHandler } from "express";
import multer from "multer";
import { exportPdfFromHtml } from "./exportPdf";
import { importDocxBuffer } from "./importDocx";
import { importDocBuffer } from "./importDoc";
import { importPdfBuffer } from "./importPdf";

const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;

const upload = multer({
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1
  }
});

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export function isAllowedLocalOrigin(origin: string): boolean {
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(origin)) {
    return false;
  }
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  } catch {
    return false;
  }
}

export const rejectCrossSiteApiRequests: RequestHandler = (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === "string" && origin.length > 0 && !isAllowedLocalOrigin(origin)) {
    res.status(403).json({ error: "Cross-site requests are not allowed" });
    return;
  }
  next();
};

const singleFileUpload: RequestHandler = (req, res, next) => {
  upload.single("file")(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    const code = errorCode(error);
    if (code === "LIMIT_FILE_SIZE") {
      res.status(413).json({ error: "File exceeds the 40 MB upload limit" });
      return;
    }
    res.status(400).json({ error: errorMessage(error, "Invalid upload") });
  });
};

export function registerExportRoutes(app: Express) {
  app.use("/api", rejectCrossSiteApiRequests);

  app.post("/api/import/docx", singleFileUpload, async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "Missing file" });
        return;
      }

      const result = await importDocxBuffer(req.file.buffer);
      res.json(result);
    } catch (error) {
      res.status(422).json({ error: errorMessage(error, "Could not import DOCX") });
    }
  });

  app.post("/api/import/pdf", singleFileUpload, async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "Missing file" });
        return;
      }
      res.json(await importPdfBuffer(req.file.buffer));
    } catch (error) {
      res.status(422).json({ error: errorMessage(error, "Could not import PDF") });
    }
  });

  app.post("/api/import/doc", singleFileUpload, async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "Missing file" });
        return;
      }
      res.json(await importDocBuffer(req.file.buffer));
    } catch (error) {
      res.status(422).json({ error: errorMessage(error, "Could not import Word document") });
    }
  });

  app.post("/api/export/pdf", async (req, res) => {
    try {
      const html = String(req.body?.html ?? "");
      if (!html.trim()) {
        res.status(400).json({ error: "Missing html" });
        return;
      }

      const pdf = await exportPdfFromHtml(html, { paginate: req.body?.paginate === true });
      res.setHeader("content-type", "application/pdf");
      res.send(pdf);
    } catch (error) {
      res.status(500).json({ error: errorMessage(error, "Could not export PDF") });
    }
  });
}