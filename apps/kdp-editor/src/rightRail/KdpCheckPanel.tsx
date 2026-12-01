import { useMemo, useState } from "react";
import type { KdpCheckResult, KdpCheckTarget } from "../checks/kdpChecks";
import { runKdpChecks } from "../checks/kdpChecks";
import { summarizeKdpProof } from "../checks/kdpProofSummary";
import { useEditorBridge } from "../editor/EditorBridge";
import { historyShortcutAction } from "../editor/historyShortcuts";
import { useBook } from "../state/BookProvider";

function canNavigate(target: KdpCheckTarget | undefined) {
  return Boolean(target);
}

type KdpIssueFilter = "all" | KdpCheckResult["severity"];

function issueKey(result: KdpCheckResult): string {
  return `${result.id}-${result.locationLabel}`;
}

export function KdpCheckPanel({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const { book, setSelectedChapterId, setSelectedContent } = useBook();
  const { setActiveProofBlockId } = useEditorBridge();
  const [issueFilter, setIssueFilter] = useState<KdpIssueFilter>("all");
  const [activeIssueKey, setActiveIssueKey] = useState<string | null>(null);
  const results = runKdpChecks(book);
  const summary = summarizeKdpProof(results);
  const visibleGroups = useMemo(
    () =>
      summary.groups
        .map((group) => ({
          ...group,
          results: issueFilter === "all" ? group.results : group.results.filter((result) => result.severity === issueFilter)
        }))
        .filter((group) => group.results.length > 0),
    [summary.groups, issueFilter]
  );

  const stateLabel = {
    blocked: "Blocked for export",
    "needs-review": "Needs review before export",
    ready: "Looks ready for export"
  }[summary.state];

  const handleIssueClick = (result: KdpCheckResult) => {
    setActiveIssueKey(issueKey(result));

    if (result.target?.type === "chapter") {
      setSelectedChapterId(result.target.chapterId);
      setActiveProofBlockId(result.target.blockId ?? null);
      return;
    }

    if (result.target?.type === "front-matter") {
      setSelectedContent({ type: "frontMatter", id: result.target.frontMatterId });
      setActiveProofBlockId(result.target.blockId ?? null);
      return;
    }

    if (result.target?.type === "book-settings" || result.target?.type === "export-settings") {
      setActiveProofBlockId(null);
      onOpenSettings?.();
      return;
    }

    setActiveProofBlockId(null);
  };

  const handleFilterChange = (nextFilter: KdpIssueFilter) => {
    setIssueFilter(nextFilter);
    setActiveIssueKey(null);
    setActiveProofBlockId(null);
  };

  return (
    <div className="rail-panel kdp-proof-panel">
      <h2>KDP Proof Cockpit</h2>
      <section className={`kdp-proof-summary ${summary.state}`} aria-label="KDP readiness status">
        <strong>{stateLabel}</strong>
        <div className="kdp-proof-counts" aria-label="KDP issue counts">
          <span>{summary.counts.errors} {summary.counts.errors === 1 ? "error" : "errors"}</span>
          <span>{summary.counts.warnings} {summary.counts.warnings === 1 ? "warning" : "warnings"}</span>
          <span>{summary.counts.suggestions} {summary.counts.suggestions === 1 ? "suggestion" : "suggestions"}</span>
        </div>
      </section>

      {results.length === 0 ? <p className="panel-status success">No local KDP issues found.</p> : null}

      {results.length > 0 ? (
        <label className="kdp-proof-filter">
          <span>Filter KDP issues</span>
          <select
            aria-label="Filter KDP issues"
            value={issueFilter}
            onKeyDown={(event) => {
              if (historyShortcutAction(event)) event.preventDefault();
            }}
            onChange={(event) => handleFilterChange(event.currentTarget.value as KdpIssueFilter)}
          >
            <option value="all">All issues</option>
            <option value="error">Errors only</option>
            <option value="warning">Warnings only</option>
            <option value="info">Suggestions only</option>
          </select>
        </label>
      ) : null}

      {results.length > 0 && visibleGroups.length === 0 ? <p className="panel-status">No issues match this filter.</p> : null}

      {visibleGroups.map((group) => (
        <section className="kdp-check-group" key={group.id} aria-label={group.label}>
          <h3>{group.label}</h3>
          {group.results.map((result) => {
            const isActiveIssue = activeIssueKey === issueKey(result);
            const content = (
              <>
              <strong>{result.title}</strong>
              <span className="check-location">{result.locationLabel}</span>
              <span>{result.message}</span>
              <span className="check-fix">{result.fixHint}</span>
              </>
            );

            return canNavigate(result.target) ? (
              <button
                aria-pressed={isActiveIssue}
                className={`check-result ${result.severity} ${isActiveIssue ? "selected" : ""}`}
                key={issueKey(result)}
                type="button"
                onClick={() => handleIssueClick(result)}
              >
                {content}
              </button>
            ) : (
              <div className={`check-result ${result.severity}`} key={issueKey(result)}>
                {content}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
