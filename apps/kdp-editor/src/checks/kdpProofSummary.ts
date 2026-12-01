import type { KdpCheckGroup, KdpCheckResult } from "./kdpChecks";

export type KdpProofState = "blocked" | "needs-review" | "ready";

export interface KdpProofSummary {
  state: KdpProofState;
  counts: {
    errors: number;
    warnings: number;
    suggestions: number;
  };
  groups: Array<{
    id: KdpCheckGroup;
    label: string;
    results: KdpCheckResult[];
  }>;
}

export const kdpCheckGroupLabels: Record<KdpCheckGroup, string> = {
  "book-basics": "Book basics",
  structure: "Structure",
  "manuscript-formatting": "Manuscript formatting",
  "images-and-tables": "Images and tables",
  "links-and-imports": "Links and imports",
  "print-settings": "Print settings",
  "revision-reminders": "Revision reminders"
};

const groupOrder: KdpCheckGroup[] = [
  "book-basics",
  "structure",
  "manuscript-formatting",
  "images-and-tables",
  "links-and-imports",
  "print-settings",
  "revision-reminders"
];

export function summarizeKdpProof(results: KdpCheckResult[]): KdpProofSummary {
  const counts = {
    errors: results.filter((result) => result.severity === "error").length,
    warnings: results.filter((result) => result.severity === "warning").length,
    suggestions: results.filter((result) => result.severity === "info").length
  };
  const state: KdpProofState = counts.errors > 0 ? "blocked" : counts.warnings > 0 ? "needs-review" : "ready";

  return {
    state,
    counts,
    groups: groupOrder
      .map((id) => ({
        id,
        label: kdpCheckGroupLabels[id],
        results: results.filter((result) => result.group === id)
      }))
      .filter((group) => group.results.length > 0)
  };
}
