import { ManuscriptEditor } from "../editor/ManuscriptEditor";
import { EditorToolbar } from "../editor/EditorToolbar";
import { EditorBridgeProvider } from "../editor/EditorBridge";
import { OutlinePanel } from "../outline/OutlinePanel";
import { RightRail } from "../rightRail/RightRail";
import { StatusBar } from "./StatusBar";
import { useState } from "react";

export function WorkspaceLayout({
  activeProjectId,
  onBackToShelf
}: {
  activeProjectId?: string;
  onBackToShelf?: () => void;
}) {
  const [rightRailExpanded, setRightRailExpanded] = useState(false);

  return (
    <EditorBridgeProvider>
      <div className={`workspace ${rightRailExpanded ? "rail-expanded" : ""}`}>
        <header className="top-toolbar">
          {onBackToShelf ? (
            <button type="button" className="shelf-return-button" onClick={onBackToShelf} aria-label="Bookshelf" title="Back to bookshelf">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M14.5 6 8.5 12l6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Bookshelf</span>
            </button>
          ) : null}
          <div className="app-brand">
            <span className="brand-mark" aria-hidden="true" />
            <div>
              <strong>KDP Editor</strong>
              <span>Draft workspace</span>
            </div>
          </div>
          <EditorToolbar />
        </header>
        <aside className="outline-panel" aria-label="Manuscript outline">
          <OutlinePanel />
        </aside>
        <section className="editor-panel" aria-label="Manuscript editor">
          <ManuscriptEditor />
        </section>
        <aside className="right-rail">
          <RightRail activeProjectId={activeProjectId} onExpandChange={setRightRailExpanded} />
        </aside>
        <footer className="status-bar">
          <StatusBar />
        </footer>
      </div>
    </EditorBridgeProvider>
  );
}
