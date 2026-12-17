// Web links on terminals: `herdr.link.<token>` labels (legacy `ofir.link.<token>` also read). Pure.

export const LINK_PREFIX = "herdr.link.";
export const LEGACY_LINK_PREFIX = "ofir.link.";
const MAX_URL = 2048;

/**
 * True only for http: or https: URLs with a host and no whitespace or control characters.
 * @param {unknown} s
 * @returns {boolean}
 */
export function isWebUrl(s) {
  if (typeof s !== "string" || s.length === 0 || s.length > MAX_URL) return false;
  const m = /^https?:\/\/([^\s\x00-\x1f\x7f/?#]+)/i.exec(s);
  if (!m) return false;
  return !/[\s\x00-\x1f\x7f]/.test(s);
}

/**
 * Web links of a terminal from its labels: token -> URL. `herdr.link.<token>` wins over the legacy
 * `ofir.link.<token>` for the same token (even when the winner is empty or unsafe: it removes the
 * link); non-web URLs are dropped.
 * @param {Record<string, string> | null | undefined} labels
 * @returns {Record<string, string>}
 */
export function agentLinks(labels) {
  const out = {};
  if (!labels || typeof labels !== "object") return out;
  const read = (prefix, own) => {
    for (const key of Object.keys(labels)) {
      if (!key.startsWith(prefix)) continue;
      const token = key.slice(prefix.length);
      if (!/^[A-Za-z0-9_-]+$/.test(token) || (!own && Object.hasOwn(labels, LINK_PREFIX + token))) continue;
      const url = labels[key];
      if (isWebUrl(url)) out[token] = url;
    }
  };
  read(LEGACY_LINK_PREFIX, false);
  read(LINK_PREFIX, true);
  return out;
}
