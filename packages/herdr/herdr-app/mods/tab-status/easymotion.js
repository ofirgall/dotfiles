// Easymotion labels. The `easymotion` mod owns the motion; this file only publishes the targets this
// mod shows (`easymotion.targets.<part>`) and draws keycaps from `shared("easymotion")`
// ({ typed, labels: { [targetKey]: label } }, null when idle). Target keys: space:<id>,
// agent:<terminal address>, tab:<id>, pane:<id>. The same copy lives in tree-sidebar and tab-status.

import { div } from "gpui-kit";
import { shared, setShared, run } from "herdr";

export const DIM = 0.38;
const INK = "#1b1238";
const MUTED = "#1b12385c";

/** A small lavender keycap. `label` is shown uppercase; its first `typed.length` letters (when the label
 *  starts with `typed`) are muted. A click runs `onClick` and stays off the row behind it. */
export function keycap(label, typed, onClick, id = "keycap") {
  const lit = typed && label.startsWith(typed) ? typed.length : 0;
  const stop = (_e, cx) => cx.stop_propagation();
  return div().id(id).flex_none().h(18).min_w(18).px(5).flex().items_center().justify_center().rounded(5)
    .bg("#d6c2ff").border_1().border_color("#c6a6ff").shadow_sm().cursor_pointer()
    .font_family("JetBrains Mono").font_bold().text_size(11).text_color(INK)
    .on_mouse_down("left", stop).on_mouse_up("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); })
    .when(lit > 0, (el) => el.child(div().text_color(MUTED).child(label.slice(0, lit).toUpperCase())))
    .child(div().child(label.slice(lit).toUpperCase()));
}

/** Runs the target's own command, then ends the motion. */
export function jump(key) {
  const at = key.indexOf(":"), kind = key.slice(0, at), id = key.slice(at + 1);
  if (kind === "space") run("space.select", { id });
  else if (kind === "tab") run("tab.select", { id });
  else if (kind === "agent") run("agent.focus", { terminal: id });
  else if (kind === "pane") run("pane.focus", { pane: id });
  setShared("easymotion", null);
}

/** The motion as one render sees it: `.active`, `.label(key)`, `.dim(key)`, `.keycap(key, id)`. */
export function motion() {
  const s = shared("easymotion");
  const labels = s && typeof s === "object" ? s.labels ?? {} : null;
  const typed = (s && typeof s.typed === "string" ? s.typed : "").toLowerCase();
  return {
    active: Boolean(labels),
    label: (key) => labels?.[key] ?? null,
    // Labelled rows that the typed keys no longer lead to.
    dim: (key) => Boolean(labels?.[key]) && !labels[key].toLowerCase().startsWith(typed),
    keycap: (key, id) => (labels?.[key] ? keycap(labels[key], typed, () => jump(key), id) : null),
  };
}

const published = new Map();
/** Publishes the ordered target keys this mod shows as `easymotion.targets.<part>`, only when they changed
 *  (setShared re-renders every mod, so an unconditional write from render would loop). */
export function publish(part, keys) {
  const json = JSON.stringify(keys);
  if (published.get(part) === json) return;
  published.set(part, json);
  setShared(`easymotion.targets.${part}`, keys);
}
