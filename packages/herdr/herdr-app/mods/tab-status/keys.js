// The tab keys (keys.json "tab-status.<name>") turned into app commands. Pure: no imports.

/** "tab-3" -> { type: "tab", n: 3 } (tab-0 is the tenth), "next-tab" -> { type: "next-tab" }, else null. */
export function parseCommand(name) {
  if (typeof name !== "string") return null;
  const m = /^tab-([0-9])$/.exec(name);
  if (m) return { type: "tab", n: Number(m[1]) || 10 };
  return name === "next-tab" || name === "prev-tab" ? { type: name } : null;
}

/** One pill: a chat (its terminal) or a shell tab; nothing for none. */
function pick(entry) {
  if (entry?.chat) return ["agent.focus", { terminal: entry.chat.terminal }];
  return entry?.tab ? ["tab.select", { id: entry.tab.id }] : null;
}

/**
 * keyAction(cmd, pills) -> [name, args?] | null
 * pills: null (the bar shows the space's tabs) or { items: [{ chat: { terminal } } | { tab: { id } }] in the order
 * numbered, selected: index | -1 }.
 */
export function keyAction(cmd, pills) {
  if (!cmd) return null;
  const items = pills?.items.length ? pills.items : null;
  if (cmd.type === "tab") return items ? pick(items[cmd.n - 1]) : ["tab.select", { index: cmd.n }];
  const dir = cmd.type === "next-tab" ? 1 : -1;
  if (!items) return [dir > 0 ? "tab.next" : "tab.prev"];
  // Wrapping; from none selected, the first or the last.
  const n = items.length, at = pills.selected;
  return pick(items[at < 0 ? (dir > 0 ? 0 : n - 1) : (at + dir + n) % n]);
}
