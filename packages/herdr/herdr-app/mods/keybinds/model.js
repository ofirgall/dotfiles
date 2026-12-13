// Sorts keys() into the keybinds dialog's sections and folds digit runs. No imports from the app.

export const SECTIONS = [
  { id: "sidebar", title: "Sidebar Navigation", match: /^(space\.|agent\.|tree-sidebar\.|history\.last-space|layout\.toggle:sidebar)/ },
  { id: "tabs", title: "Tab Navigation", match: /^(tab\.|history\.last-tab|auto-rename\.)/ },
  { id: "panes", title: "Pane Navigation", match: /^(pane\.|nvim-aware\.(left|right|up|down|split_[vh]|close|zoom))/ },
];

// Prefixes a section's title already says. space./agent. stay: the sidebar has both.
const STRIP = /^(tree-sidebar|tab|pane|nvim-aware)\./;

// What the terminal send: bindings type, in words.
const SENT = {
  "\u0017": "Delete word back",
  "\u001bb": "Word left",
  "\u001bf": "Word right",
  "\u0015": "Delete to line start",
  "\u0001": "Line start",
  "\u0005": "Line end",
};

/** The command a binding runs, without its argument: "pane.go:left" → "pane.go". */
const commandOf = (action) => action.match(/^[^\s:{]+/)?.[0] ?? action;

/** A short readable name: "pane.go:left" → "Go left", "tree-sidebar.agent-3" → "Agent 3". */
export function label(action) {
  if (action.startsWith("send:")) return SENT[action.slice(5)] ?? "Type " + JSON.stringify(action.slice(5));
  const [name, ...rest] = action.split(":");
  const arg = rest.join(":");
  const words = name.replace(STRIP, "").replace(/[._-]+/g, " ").trim();
  const text = arg ? `${words} ${arg}` : words;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Which section a binding goes in: a SECTIONS id, or "general". */
export function sectionOf(binding) {
  if (binding.section !== "global") return "general";
  return SECTIONS.find((s) => s.match.test(binding.action))?.id ?? "general";
}

/**
 * Bindings that differ only by one trailing digit in both keys and action
 * (cmd-1 → tab.select:1 … cmd-9 → tab.select:9) become one row:
 * keys "cmd-1…9", action "tab.select:1…9". Runs shorter than 3 stay as they are.
 */
export function fold(bindings) {
  const runs = new Map();
  const out = [];
  for (const b of bindings) {
    const k = b.keys.match(/^(.*\D)(\d)$/);
    const a = b.action.match(/^(.*\D)(\d)$/);
    if (!k || !a || k[2] !== a[2]) { out.push(b); continue; }
    const id = `${b.section}\0${k[1]}\0${a[1]}`;
    let run = runs.get(id);
    if (!run) { run = { section: b.section, keyStem: k[1], actionStem: a[1], digits: [], members: [] }; runs.set(id, run); out.push(run); }
    run.digits.push(k[2]);
    run.members.push(b);
  }
  return out.flatMap((r) => {
    if (!r.digits) return [r];
    if (r.members.length < 3) return r.members;
    const ds = [...r.digits].sort();
    const span = `${ds[0]}…${ds[ds.length - 1]}`;
    return [{ section: r.section, keys: r.keyStem + span, action: r.actionStem + span }];
  });
}

/** An object binding arrives as JSON ({"command":"tab.move","args":{"by":-1}}): give it the
 *  string form, its non-boolean argument values after a colon ("tab.move:-1"). */
export function normalize(b) {
  if (!b.action.startsWith("{")) return b;
  try {
    const { command, args = {} } = JSON.parse(b.action);
    const vals = Object.values(args).filter((v) => typeof v !== "boolean" && typeof v !== "object");
    return { ...b, action: vals.length ? `${command}:${vals.join(" ")}` : command };
  } catch {
    return b;
  }
}

/** Rows running the same action in the same section become one, with every key in `alts`. */
export function merge(bindings) {
  const byAction = new Map();
  const out = [];
  for (const b of bindings) {
    const id = `${b.section}\0${b.action}`;
    const seen = byAction.get(id);
    if (seen) { seen.alts.push(b.keys); continue; }
    const row = { ...b, alts: [b.keys] };
    byAction.set(id, row);
    out.push(row);
  }
  return out;
}

/** Lowercase text a filter matches against. */
export const haystack = (b) => `${b.keys} ${b.action} ${label(b.action)}`.toLowerCase();

/** { sidebar, tabs, panes, general }: each a list of { section, keys, action, alts }, filtered, folded, merged. */
export function group(bindings, filter = "") {
  const f = filter.trim().toLowerCase();
  const kept = bindings.map(normalize).filter((b) => b.action !== "terminal" && (!f || haystack(b).includes(f)));
  const out = { sidebar: [], tabs: [], panes: [], general: [] };
  for (const b of merge(fold(kept))) out[sectionOf(b)].push(b);
  // Same command together, in keys.json order otherwise.
  for (const list of Object.values(out)) {
    const first = new Map();
    list.forEach((b, i) => { const c = commandOf(b.action); if (!first.has(c)) first.set(c, i); });
    list.sort((x, y) => first.get(commandOf(x.action)) - first.get(commandOf(y.action)));
  }
  return out;
}

const GLYPH = { cmd: "⌘", alt: "⌥", ctrl: "⌃", shift: "⇧" };

/** "ctrl-b shift-h" → ["⌃B", "⇧H"]: one string per chord step. */
export function chords(keys) {
  return keys.split(" ").filter(Boolean).map((step) => {
    const parts = step.split("-");
    // "cmd--" splits to ["cmd", "", ""]: the key itself was "-".
    let key = parts.pop();
    if (key === "" && parts[parts.length - 1] === "") { parts.pop(); key = "-"; }
    const mods = parts.map((m) => GLYPH[m] ?? m).join("");
    const name = key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
    return mods + name;
  });
}
