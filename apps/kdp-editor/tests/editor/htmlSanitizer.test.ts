import { describe, expect, it } from "vitest";
import { isSafeImageSrc, sanitizeEditorHtml } from "../../src/editor/htmlSanitizer";

describe("htmlSanitizer image sources", () => {
  it("rejects link-only URL forms as image sources", () => {
    expect(isSafeImageSrc("mailto:cover@example.com")).toBe(false);
    expect(isSafeImageSrc("tel:+15551234567")).toBe(false);
    expect(isSafeImageSrc("#cover")).toBe(false);

    expect(sanitizeEditorHtml('<p><img src="mailto:cover@example.com" alt="Mail">Text</p>')).toBe("<p>Text</p>");
    expect(sanitizeEditorHtml('<p><img src="#cover" alt="Fragment">Text</p>')).toBe("<p>Text</p>");
  });

  it("keeps supported image data, web, and project-relative sources", () => {
    expect(isSafeImageSrc("data:image/png;base64,abc")).toBe(true);
    expect(isSafeImageSrc("data:image/jpeg;base64,abc")).toBe(true);
    expect(isSafeImageSrc("data:image/gif;base64,abc")).toBe(true);
    expect(isSafeImageSrc("data:image/webp;base64,abc")).toBe(true);
    expect(isSafeImageSrc("https://example.com/cover.png")).toBe(true);
    expect(isSafeImageSrc("http://example.com/cover.jpg")).toBe(true);
    expect(isSafeImageSrc("asset-cover")).toBe(true);
    expect(isSafeImageSrc("images/cover.webp")).toBe(true);
  });
});
