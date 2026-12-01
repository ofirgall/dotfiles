// herdr-automatic-rename for herdr-app: names each tab after its foreground program,
// or the task its agent reports, until someone renames it by hand. An agent's task title
// (its terminal title) still takes over a hand-named tab. `auto-rename.reset`
// (keys.json) hands the focused tab back to automatic naming.
//
// The TUI plugin needed shell preexec/precmd hooks because herdr had no "foreground
// changed" event; herdr-core reports each terminal's foreground process itself, so a
// short reconcile pass replaces both the hooks and the event handlers.
import { View, div } from "gpui-kit";
import { spaces, panes, terminals, machines, focused, run, nextCommand, notify, checking } from "herdr";
import { config, eligible, pickPane, tabName, titleName } from "./naming.js";

const CONFIG = config({});
const KEY = "tabs"; // localStorage: { [tab id]: { enabled, auto } }

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

const machineOf = (id) => (id.includes("/") ? id.slice(0, id.indexOf("/")) : null);

export default class AutoRename extends View {
  init(_props, cx) {
    this.state = load();
    if (checking()) return; // `herdr-app check` loads the mod for real: no renames from there
    this.pass();
    cx.timer.every(1000, () => this.pass());
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        try {
          if (name === "reset") this.reset();
          else console.warn(`auto-rename: unknown command "${name}"`);
        } catch (e) {
          console.warn(`auto-rename ${name}: ${e?.message ?? e}`);
        }
      }
    });
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
    } catch (e) {
      console.warn(`auto-rename: ${e?.message ?? e}`);
    }
  }

  /** One reconcile over every tab; `force` re-adopts that tab id. Returns what happened to it. */
  pass(force = null) {
    if (!CONFIG.NAME_TABS) return {};
    const terms = new Map(terminals().map((t) => [t.address, t]));
    const byTab = new Map();
    for (const p of panes()) {
      if (!byTab.has(p.tab)) byTab.set(p.tab, []);
      byTab.get(p.tab).push(p);
    }
    let dirty = false;
    let forced = {};
    const seen = new Set();
    for (const space of spaces()) {
      for (const tab of space.tabs) {
        seen.add(tab.id);
        const before = this.state[tab.id];
        const isForced = tab.id === force;
        if (isForced) forced.wasOut = before?.enabled === false;
        const { ok, state } = eligible(before, tab, isForced);
        if (state !== before) {
          this.state[tab.id] = state;
          dirty = true;
        }
        const pane = pickPane(byTab.get(tab.id) ?? []);
        if (!pane) continue;
        const rec = terms.get(pane.terminal);
        const facts = {
          agent: pane.program?.agent ? pane.program.key : "",
          title: pane.title,
          terminal: pane.terminal,
          dir: rec?.foreground?.cwd ?? pane.cwd ?? "",
          fg: rec?.foreground ?? null,
        };
        const current = tab.named ? tab.name : "";
        // An agent's task title takes over the tab, even one named by hand; without
        // one, an opted-out tab keeps its name.
        if (!ok) {
          const titled = titleName(facts, CONFIG);
          if (titled && titled !== current) run("tab.rename", { id: tab.id, name: titled });
          continue;
        }
        const name = tabName(facts, CONFIG);
        if (name === null) continue;
        if (name !== current) run("tab.rename", { id: tab.id, name });
        const prev = this.state[tab.id];
        if (prev?.enabled !== true || prev.auto !== name) {
          this.state[tab.id] = { enabled: true, auto: name };
          dirty = true;
        }
        if (isForced) forced.adopted = true;
      }
    }
    // Forget closed tabs, but not ones on a machine whose layout isn't read yet.
    const ready = new Set(machines().filter((m) => m.layout === "ready").map((m) => m.name));
    for (const id of Object.keys(this.state)) {
      if (!seen.has(id) && ready.has(machineOf(id))) {
        delete this.state[id];
        dirty = true;
      }
    }
    if (dirty) this.save();
    return forced;
  }

  reset() {
    const tab = focused()?.tab;
    const r = tab ? this.pass(tab) : {};
    const say = (title, body) => notify({ title, body, level: "info" });
    if (r.wasOut && r.adopted) say("Tab re-adopted", "Automatic naming is on for this tab again.");
    else if (r.wasOut) say("Reset did not take", "That tab had opted out, but no name could be worked out for it yet.");
    else if (!CONFIG.NAME_TABS) say("Nothing to reset", "Tab naming is off (NAME_TABS).");
    else if (r.adopted) say("Nothing to reset", "That tab was already named automatically.");
    else say("Nothing to reset", "No tab to re-adopt.");
  }

  render() {
    return div();
  }
}
