import { describe, expect, it } from "vitest";
import type { KdpCheckResult } from "../../src/checks/kdpChecks";
import { summarizeKdpProof } from "../../src/checks/kdpProofSummary";

function issue(overrides: Partial<KdpCheckResult>): KdpCheckResult {
  return {
    id: "issue",
    severity: "info",
    group: "revision-reminders",
    title: "Issue",
    message: "Message",
    fixHint: "Fix it.",
    locationLabel: "Whole book",
    ...overrides
  };
}

describe("summarizeKdpProof", () => {
  it("marks the book blocked when any error exists", () => {
    const summary = summarizeKdpProof([
      issue({ id: "warning", severity: "warning", group: "structure" }),
      issue({ id: "error", severity: "error", group: "book-basics" })
    ]);

    expect(summary.state).toBe("blocked");
    expect(summary.counts).toEqual({ errors: 1, warnings: 1, suggestions: 0 });
  });

  it("marks the book as needs review when warnings exist without errors", () => {
    const summary = summarizeKdpProof([issue({ severity: "warning", group: "manuscript-formatting" })]);

    expect(summary.state).toBe("needs-review");
    expect(summary.counts).toEqual({ errors: 0, warnings: 1, suggestions: 0 });
  });

  it("marks the book ready when only suggestions exist", () => {
    const summary = summarizeKdpProof([issue({ severity: "info", group: "revision-reminders" })]);

    expect(summary.state).toBe("ready");
    expect(summary.counts).toEqual({ errors: 0, warnings: 0, suggestions: 1 });
  });

  it("keeps group ordering stable and hides empty groups", () => {
    const summary = summarizeKdpProof([
      issue({ id: "bookmark", group: "revision-reminders" }),
      issue({ id: "basics", group: "book-basics" }),
      issue({ id: "table", group: "images-and-tables" })
    ]);

    expect(summary.groups.map((group) => group.id)).toEqual(["book-basics", "images-and-tables", "revision-reminders"]);
    expect(summary.groups.map((group) => group.label)).toEqual(["Book basics", "Images and tables", "Revision reminders"]);
  });
});
