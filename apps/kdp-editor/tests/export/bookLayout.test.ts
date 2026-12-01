import { describe, expect, it } from "vitest";
import { chapterHeading, chapterTitleWithoutNumber, kdpGutterInches, resolveLayout, sceneBreakGlyph } from "../../src/export/bookLayout";

describe("bookLayout", () => {
  it("widens the KDP gutter as the page count grows", () => {
    expect(kdpGutterInches(120)).toBe(0.375);
    expect(kdpGutterInches(320)).toBe(0.625);
    expect(kdpGutterInches(800)).toBe(0.875);
  });

  it("falls back to 6 x 9 and safe defaults for missing or dirty settings", () => {
    const layout = resolveLayout({ trimSize: "nope" as never, fontSizePt: 99 });
    expect(layout.trim.id).toBe("6x9");
    expect(layout.fontSizePt).toBe(14);
    expect(layout.dropCaps).toBe(true);
    expect(layout.gutterIn).toBeGreaterThanOrEqual(layout.outsideMarginIn);
  });

  it("prints the chapter number once even when the title already contains it", () => {
    expect(chapterHeading("Chapter 3: The Gate", 2, "number-and-title")).toEqual({ label: "Chapter Three", title: "The Gate" });
    expect(chapterHeading("Chapter Three", 2, "number-and-title")).toEqual({ label: "Chapter Three", title: "" });
    expect(chapterHeading("Chapter of Secrets", 0, "title-only")).toEqual({ label: "", title: "Chapter of Secrets" });
    expect(chapterHeading("The Gate", 0, "number-only")).toEqual({ label: "Chapter One", title: "" });
  });

  it("strips only valid chapter numbers followed by end-of-string or a separator", () => {
    expect(chapterTitleWithoutNumber("Chapter I Was Born")).toBe("Chapter I Was Born");
    expect(chapterHeading("Chapter I Was Born", 0, "number-and-title")).toEqual({
      label: "Chapter One",
      title: "Chapter I Was Born"
    });
    expect(chapterTitleWithoutNumber("Chapter 3: The Gate")).toBe("The Gate");
    expect(chapterTitleWithoutNumber("Chapter Twenty One: The Return")).toBe("The Return");
    expect(chapterTitleWithoutNumber("Chapter Twenty-One — The Return")).toBe("The Return");
    expect(chapterTitleWithoutNumber("Chapter Ninety-Nine. Finale")).toBe("Finale");
    expect(chapterTitleWithoutNumber("Chapter XIV: The Tower")).toBe("The Tower");
    expect(chapterTitleWithoutNumber("Chapter xiv: Lowercase Roman")).toBe("Chapter xiv: Lowercase Roman");
    expect(chapterTitleWithoutNumber("Chapter Three")).toBe("");
  });

  it("resolves sceneBreakGlyph according to sceneBreakStyle", () => {
    const classicLayout = resolveLayout({ theme: "classic", sceneBreakStyle: "theme" });
    expect(sceneBreakGlyph(classicLayout)).toBe("❦");
    expect(sceneBreakGlyph(classicLayout, "~ ~ ~")).toBe("~ ~ ~");
    expect(sceneBreakGlyph(resolveLayout({ sceneBreakStyle: "asterisks" }), "~ ~ ~")).toBe("* * *");
    expect(sceneBreakGlyph(resolveLayout({ theme: "romance", sceneBreakStyle: "ornament" }), "* * *")).toBe("❧");
    expect(sceneBreakGlyph(resolveLayout({ sceneBreakStyle: "blank" }), "* * *")).toBe("");
  });
});