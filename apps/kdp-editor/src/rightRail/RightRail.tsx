import { useEffect, useState } from "react";
import { BookmarksPanel } from "./BookmarksPanel";
import { ImportExportPanel } from "./ImportExportPanel";
import { KdpCheckPanel } from "./KdpCheckPanel";
import { PreviewPanel } from "./PreviewPanel";
import { SettingsPanel } from "./SettingsPanel";
import { StatsPanel } from "./StatsPanel";
import { VersionHistoryPanel } from "./VersionHistoryPanel";

const panels = [
  { id: "bookmarks", title: "Bookmarks", label: "Bookmark", icon: "bookmark" },
  { id: "stats", title: "Stats", label: "Stats", icon: "stats" },
  { id: "versions", title: "Versions", label: "Versions", icon: "versions" },
  { id: "check", title: "KDP", label: "KDP", icon: "check" },
  { id: "preview", title: "Preview", label: "Preview", icon: "preview" },
  { id: "files", title: "Files", label: "Files", icon: "files" },
  { id: "settings", title: "Settings", label: "Settings", icon: "settings" }
] as const;

type RailPanel = (typeof panels)[number]["id"];
type RailIcon = (typeof panels)[number]["icon"];

function RailGlyph({ icon }: { icon: RailIcon }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 2
  };

  switch (icon) {
    case "bookmark":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            {...common}
            d="M7 3.5h10a2 2 0 0 1 2 2v15l-7-4.5L5 20.5V5.5a2 2 0 0 1 2-2Z"
          />
        </svg>
      );
    case "stats":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M4 20h16" />
          <path {...common} d="M7 16v-4" />
          <path {...common} d="M11 16V9" />
          <path {...common} d="M15 16v-7" />
          <path {...common} d="M19 16V6" />
        </svg>
      );
    case "versions":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle {...common} cx="12" cy="12" r="8.5" />
          <path {...common} d="M12 7.5v5l3 2" />
        </svg>
      );
    case "check":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M4.5 12.5 9.5 17.5 19.5 7.5" />
        </svg>
      );
    case "preview":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <ellipse {...common} cx="12" cy="12" rx="8.5" ry="5" />
          <circle {...common} cx="12" cy="12" r="2.2" />
        </svg>
      );
    case "files":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path {...common} d="M4 5h8.5l2 2H20v12a2 2 0 0 1-2 2H4.5A1.5 1.5 0 0 1 4 19V5z" />
          <path {...common} d="M6 7.5h8" />
        </svg>
      );
    case "settings":
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle {...common} cx="12" cy="12" r="3.2" />
          <path {...common} d="M12 4.5V2M12 22v-2.5M4.5 12H2M22 12h-2.5M16.8 7.2 18.5 5.5M5.2 18.8 6.9 17.1M16.8 16.8 18.5 18.5M5.2 5.2 6.9 6.9" />
        </svg>
      );
    default:
      return null;
  }
}

export function RightRail({
  activeProjectId: _activeProjectId,
  onExpandChange
}: {
  activeProjectId?: string;
  onExpandChange?: (expanded: boolean) => void;
}) {
  const [active, setActive] = useState<RailPanel | null>(null);

  useEffect(() => {
    onExpandChange?.(Boolean(active));
  }, [active, onExpandChange]);

  return (
    <div className={`rail ${active ? "expanded" : ""}`}>
      <nav className="rail-icons" aria-label="Product tools">
        <div className="rail-title">Tools</div>
        {panels.map((panel) => (
          <button
            key={panel.id}
            type="button"
            title={panel.title}
            aria-label={panel.title}
            aria-expanded={active === panel.id}
            data-tool={panel.id}
            className={active === panel.id ? "active" : ""}
            aria-pressed={active === panel.id}
            onClick={() => setActive(active === panel.id ? null : panel.id)}
          >
            <span className="rail-button-mark" aria-hidden="true">
              <RailGlyph icon={panel.icon} />
            </span>
            <span className="rail-button-label">{panel.label}</span>
          </button>
        ))}
        {active ? (
          <button
            type="button"
            className="rail-collapse-button"
            title="Collapse panel"
            aria-label="Collapse panel"
            onClick={() => setActive(null)}
          >
            <span className="rail-button-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M9.5 6 15.5 12l-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="rail-button-label">Collapse</span>
          </button>
        ) : null}
      </nav>
      {active ? (
        <section className="rail-content" key={active}>
          {active === "bookmarks" && <BookmarksPanel />}
          {active === "stats" && <StatsPanel />}
          {active === "versions" && <VersionHistoryPanel />}
          {active === "check" && <KdpCheckPanel onOpenSettings={() => setActive("settings")} />}
          {active === "preview" && <PreviewPanel />}
          {active === "files" && <ImportExportPanel />}
          {active === "settings" && <SettingsPanel />}
        </section>
      ) : null}
    </div>
  );
}
