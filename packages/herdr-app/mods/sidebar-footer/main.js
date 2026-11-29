// The sidebar's footer with the bottom status bar folded in, so the terminals get its row:
// the machine and agent counts of `workspace-status` beside the Settings, Add machine and
// command palette entries of `workspace-chrome`'s footer.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, spaces, agents, keys, window, layout, updates } from "herdr";

const ICONS = "mods/workspace-chrome";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, as in workspace-chrome.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// The palette key as bound (workspace-status' hint), e.g. "⌘⇧P"; null without a binding.
function paletteKey() {
  const mac = window()?.platform === "macos";
  const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
  const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
  if (!b) return null;
  const parts = b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b.keys.split("-");
  return parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
}

export default class SidebarFooter extends View {
  render() {
    const t = theme();
    const collapsed = narrow();
    const space = spaces().find((s) => s.active);
    const list = agents();
    const needs = list.filter((a) => a.status === "blocked").length;
    const machine = space?.machine ?? "This computer";
    const ready = Boolean(updates().app.ready);

    const icon = (name, size = 14) => svg(`${ICONS}/${name}.svg`).size(size).flex_none();
    const hit = (id, tip, action) => div().id(id).flex_none().h(26).px(6).flex().items_center().gap(6).rounded(6)
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .on_click(action).tooltip(tip);
    const dot = (color) => div().size(6).rounded_full().flex_none().bg(color);
    const agentCount = h_flex().flex_none().gap(6).items_center()
      .child(dot(needs > 0 ? t.blocked : t.dim))
      .child(collapsed ? `${list.length}` : `${list.length} ${list.length === 1 ? "agent" : "agents"}`)
      .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`· ${needs} blocked`)));

    if (collapsed) {
      return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).pt(4).pb(8).items_center().gap(2).text_size(11.5)
        .child(hit("settings", "Settings", () => run("app.settings")).relative().child(icon("settings"))
          .when(ready, (el) => el.child(dot(t.accent).absolute().top(4).right(3))))
        .child(div().id("agents").h(26).flex().items_center().text_color(t.muted).tooltip(`${machine} · ${list.length} agents`).child(agentCount));
    }

    const key = paletteKey();
    return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(4).pb(8).gap(2).text_size(12.5)
      // Where these agents run, and how many need you.
      .child(h_flex().h(26).px(6).gap(8).items_center().text_color(t.muted)
        .child(icon(space?.machine ? "server" : "monitor"))
        .child(div().flex_1().min_w(0).truncate().child(machine))
        .child(agentCount))
      // Settings, Add machine and the command palette.
      .child(h_flex().h(26).gap(2).items_center()
        .child(hit("settings", "Settings", () => run("app.settings")).child(icon("settings")).child("Settings")
          .when(ready, (el) => el.child(dot(t.accent))))
        .child(div().flex_1())
        .child(hit("machine", "Add machine", () => run("mod.open", { name: "machine-add" })).text_color(t.dim).child(icon("plus")))
        .child(hit("palette", "Command palette", () => run("app.palette")).text_color(t.dim).child(key ?? "commands")));
  }
}
