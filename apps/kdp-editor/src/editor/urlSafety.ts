const CONTROL_OR_WHITESPACE = /[\u0000-\u0020\u007f-\u00a0\u1680\u180e\u2000-\u2029\u205f\u3000]/g;
const UNSAFE_PROTOCOL = /^(?:javascript|data|vbscript|file):/i;
const EXPLICIT_PROTOCOL = /^[a-z][a-z0-9+.-]*:/i;
const SAFE_PROTOCOL = /^(?:https?|mailto|tel):/i;

export function normalizeUrlForSafety(value: string) {
  return value.trim().replace(CONTROL_OR_WHITESPACE, "");
}

export function isSafeEditorUrl(value: string) {
  const normalized = normalizeUrlForSafety(value);
  if (!normalized) return false;
  if (normalized.startsWith("//")) return false;
  if (UNSAFE_PROTOCOL.test(normalized)) return false;
  if (normalized.startsWith("#")) return true;
  if (!EXPLICIT_PROTOCOL.test(normalized)) return true;
  return SAFE_PROTOCOL.test(normalized);
}
