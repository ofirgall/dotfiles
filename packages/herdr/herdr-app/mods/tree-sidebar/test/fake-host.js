// A fake of the app's module API ("herdr", "gpui-kit", "gpui-base") so a mod's view can be built and its
// render tree read under bun. Import it FIRST in a test, then `await import("../main.js")`.
// Elements record what they were given: `$id`, `$kids`, `$on` (handlers by name), `$tip`. A chained call
// that the fake doesn't know is a no-op. `host` is the world the herdr functions read; tests set it.
import { mock } from "bun:test";

export const host = {
  props: {}, spaces: [], panes: [], terminals: [], machines: [], focused: null, checking: true,
  runs: [], overlays: [], closed: [], notes: [], shared: {}, layout: null, files: {}, execs: [],
  exec: async () => ({ code: 1, stdout: "", stderr: "" }),
};

export function el(kind) {
  const node = { $kind: kind, $id: null, $kids: [], $on: {}, $tip: null, $text: [] };
  const self = new Proxy(node, {
    get(t, k) {
      if (typeof k === "symbol" || k.startsWith("$")) return t[k];
      return (...a) => {
        if (k === "id") t.$id = a[0];
        else if (k === "child") t.$kids.push(a[0]);
        else if (k === "children") t.$kids.push(...a[0]);
        else if (k === "when") { if (a[0]) a[1](self); }
        else if (k === "tooltip") t.$tip = a[0];
        else if (k.startsWith("on_")) t.$on[k] = a[a.length - 1];
        return self;
      };
    },
  });
  return self;
}
const isEl = (x) => x && typeof x === "object" && x.$kind !== undefined;
/** Every element under `root` (itself included), depth first. */
export function walk(root, out = []) {
  if (isEl(root)) { out.push(root); for (const k of root.$kids) walk(k, out); }
  return out;
}
/** The text of strings under `root`. */
export function texts(root, out = []) {
  if (typeof root === "string" || typeof root === "number") out.push(String(root));
  else if (isEl(root)) for (const k of root.$kids) texts(k, out);
  return out;
}
export const byId = (root, id) => walk(root).find((e) => e.$id === id);
export const idsOf = (root, prefix) => walk(root).map((e) => e.$id).filter((i) => typeof i === "string" && i.startsWith(prefix));

const state = () => ({
  value: "", handlers: {}, focused: 0,
  on(ev, fn) { this.handlers[ev] = fn; return true; }, focus() { this.focused++; }, set_value(v) { this.value_ = v; this.valueText = v; },
  value_() {},
});
const makeState = () => {
  let v = "";
  const s = { handlers: {}, focused: 0, on(ev, fn) { s.handlers[ev] = fn; return true; }, focus() { s.focused++; }, blur() {}, set_value(x) { v = String(x); }, value: () => v };
  return s;
};

const themeProxy = new Proxy({}, { get: (_t, k) => (typeof k === "string" ? "#808080" : undefined) });
const fn = (name) => (...a) => el(name);

mock.module("gpui-kit", () => {
  class View {}
  return { View, div: fn("div"), svg: fn("svg"), image: fn("image"), PathBuilder: class {}, Background: {} };
});
mock.module("gpui-base", () => ({
  v_flex: fn("v_flex"), h_flex: fn("h_flex"), Input: { new: fn("input") }, Textarea: { new: fn("textarea") },
  InputState: { new: makeState }, TextareaState: { new: makeState },
  ScrollHandle: { new: () => ({ scroll_to_item() {} }) }, VirtualListScrollHandle: { new: () => ({ scroll_to_item() {} }) },
  Scrollbar: { vertical: fn("scrollbar") }, v_virtual_list: fn("vlist"), TextView: { markdown: fn("md") },
  Popup: { new: (_k, trigger) => trigger },
}));
mock.module("herdr", () => ({
  run: (name, args) => { host.runs.push([name, args]); return {}; },
  exec: (...a) => { host.execs.push(a); return host.exec(...a); },
  home: () => "/home/u", appHome: () => "/home/u/.config/herdr-app", theme: () => themeProxy,
  props: () => host.props, closeOverlay: (o) => host.closed.push(o), openOverlay: (o) => host.overlays.push(o),
  spaces: () => host.spaces, panes: () => host.panes, terminals: () => host.terminals, machines: () => host.machines,
  focused: () => host.focused, layout: () => host.layout, knownAgents: async () => [], pickFolder: async () => null,
  readTextFile: async (p) => host.files[p] ?? null, notify: (n) => host.notes.push(n),
  shared: (k) => host.shared[k], setShared: (k, v) => { host.shared[k] = v; }, checking: () => host.checking,
  settings: () => ({}), window: () => ({}), watchFolder: () => {}, nextCommand: async () => new Promise(() => {}), setAgentOrder: () => {},
  hc: async () => ({}), tabLayout: () => null, agents: () => host.agents ?? [], localStorage: undefined,
}));

/** A context for a view: spawn runs its function at once, timers are recorded, notify counts. */
export function makeCx() {
  const cx = { notified: 0, timers: [], spawned: [], notify() { cx.notified++; }, focus_handle: () => ({ focus() {} }),
    timer: { after: (ms, f) => cx.timers.push([ms, f]) },
    spawn: (f) => { const p = f(cx); cx.spawned.push(p); return p; }, stop_propagation() {} };
  return cx;
}
