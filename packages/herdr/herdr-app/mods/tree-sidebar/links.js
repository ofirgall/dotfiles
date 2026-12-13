// Link extraction and click-mode matching. Pure.

const LABEL_PREFIX = "ofir.link.";
const MAX_URL = 2048;

/** True only for http: or https: URLs with a host and no whitespace or control characters. */
export function isWebUrl(s) {
  if (typeof s !== "string" || s.length === 0 || s.length > MAX_URL) return false;
  const m = /^https?:\/\/([^\s\x00-\x1f\x7f/?#]+)/i.exec(s);
  if (!m) return false;
  return !/[\s\x00-\x1f\x7f]/.test(s);
}

/** `ofir.link.<token>` labels of a terminal, web URLs only. */
export function agentLinks(labels) {
  const out = {};
  if (!labels || typeof labels !== "object") return out;
  for (const key of Object.keys(labels)) {
    if (!key.startsWith(LABEL_PREFIX)) continue;
    const token = key.slice(LABEL_PREFIX.length);
    if (!token) continue;
    const url = labels[key];
    if (isWebUrl(url)) out[token] = url;
  }
  return out;
}

/** Links of one space from the `ofir.space-meta` doc value. */
export function spaceLinks(meta, spaceId) {
  const out = {};
  const links = meta && meta.spaces && meta.spaces[spaceId] && meta.spaces[spaceId].links;
  if (!links || typeof links !== "object") return out;
  for (const token of Object.keys(links)) {
    if (token && isWebUrl(links[token])) out[token] = links[token];
  }
  return out;
}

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
