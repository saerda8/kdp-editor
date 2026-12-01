// Ornament glyph sets offered by the toolbar ornament picker.
// Each value is plain text so it survives every export format (EPUB, PDF, DOCX, Markdown).
export interface OrnamentPreset {
  label: string;
  ornament: string;
}

export const ornamentPresets: OrnamentPreset[] = [
  { label: "Floral heart", ornament: "❦" },
  { label: "Rotated floral heart", ornament: "❧" },
  { label: "Fleuron trio", ornament: "❦ ❦ ❦" },
  { label: "Asterism", ornament: "⁂" },
  { label: "Star line", ornament: "✦ ✦ ✦" },
  { label: "Diamond", ornament: "◆" },
  { label: "Diamond rule", ornament: "—◇—" },
  { label: "Lozenge trio", ornament: "◇ ◆ ◇" },
  { label: "Florette", ornament: "✿" },
  { label: "Flower bar", ornament: "❀ ✿ ❀" },
  { label: "Section mark", ornament: "§" },
  { label: "Pilcrow", ornament: "¶" },
  { label: "Dagger trio", ornament: "† † †" },
  { label: "Crossed swords", ornament: "⚔" },
  { label: "Moon and stars", ornament: "☾ ✧ ☽" },
  { label: "Sparkle", ornament: "· ✧ ·" }
];

const ornamentGlyphs = new Set(ornamentPresets.map((preset) => preset.ornament));

export function isOrnamentPresetText(text: string): boolean {
  return ornamentGlyphs.has(text.trim());
}
