// Click-mode matching for links (link extraction lives in agent-model/links.js and space-meta.js). Pure.

/**
 * "click" | "off" | modifier combination ("ctrl", "alt+cmd", ...). Shift is not
 * allowed. Returns null for an invalid string.
 */
export function parseClickMode(str) {
  if (typeof str !== "string") return null;
  const trimmed = str.trim().toLowerCase();
  if (trimmed === "click") return { mode: "click" };
  if (trimmed === "off") return { mode: "off" };
  const mods = { control: false, alt: false, platform: false };
  for (const part of trimmed.split("+")) {
    const t = part.trim();
    if (t === "ctrl" || t === "control") mods.control = true;
    else if (t === "alt" || t === "option") mods.alt = true;
    else if (t === "cmd" || t === "command" || t === "super") mods.platform = true;
    else return null;
  }
  return { mode: "modifier", mods };
}

/** Whether a click carrying `modifiers` (a ClickEvent's) opens the link. Shift and fn are ignored. */
export function clickOpens(modeSpec, modifiers) {
  const m = modifiers || {};
  if (!modeSpec || modeSpec.mode === "off") return false;
  const held = { control: !!m.control, alt: !!m.alt, platform: !!m.platform };
  if (modeSpec.mode === "click") return !held.control && !held.alt && !held.platform;
  if (modeSpec.mode === "modifier") {
    const r = modeSpec.mods;
    return held.control === r.control && held.alt === r.alt && held.platform === r.platform;
  }
  return false;
}
