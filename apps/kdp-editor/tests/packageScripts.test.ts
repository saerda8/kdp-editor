import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("package scripts", () => {
  it("runs a combined client and API dev server by default", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>;
    };

    expect(pkg.scripts.dev).toBe("node scripts/dev.mjs");
    expect(pkg.scripts["dev:client"]).toContain("vite");
    expect(pkg.scripts.server).toContain("server/index.ts");
  });

  it("exposes KDP proof QA script", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>;
    };

    expect(pkg.scripts["qa:kdp"]).toBe("node scripts/kdp-proof-qa.mjs");
  });
});
