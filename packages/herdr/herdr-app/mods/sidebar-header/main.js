// The sidebar's header: workspace-chrome's brand row (logo, new space, search, sidebar toggle) with a
// keybinds button and a button that opens one more Herdr app on the same terminals, between search and the toggle.
import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, window, shared, setShared, layout, exec, appHome, home, notify, setWindowTitle, openOverlay, readTextFile } from "herdr";

const ICONS = "mods/workspace-chrome";
const OWN = "mods/sidebar-header";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Any home but the main one names its window, so Raycast's window switcher, Mission Control and the
// header tell the apps apart: ~/.config/herdr-app-2 is "Herdr 2", a sandbox's /var/tmp/herdr-app-em/home
// is "Herdr em" (a folder named home goes by its parent's name). The main home stays "Herdr".
const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "");
const homeDir = norm(appHome());
const parts = homeDir.split("/");
const folder = parts.at(-1) === "home" ? parts.at(-2) : parts.at(-1);
const suffix = homeDir === `${norm(home())}/.config/herdr-app` ? null : folder.replace(/^herdr-app-?/, "") || folder;
const NAME = suffix ? `Herdr ${suffix}` : "Herdr";
let titled = false;

// The sidebar's rail goes by its width, as in workspace-chrome.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// Spaces / Chats (tree-sidebar reads and keeps it: shared "tree-sidebar.mode"). In Chats mode the + starts a chat in
// the focused chat's folder in the New chat dialog (tree-sidebar.new-chat) and the search opens the chat search (fr across machines, mods/resume).
const chatsMode = () => shared("tree-sidebar.mode") === "chats";
const setMode = (mode) => setShared("tree-sidebar.mode", mode);

// The New space dialog (mods/new-space) on the shown space's machine; a plain space.new where that
// mod isn't installed, so the + keeps working before it is deployed.
function newSpace() {
  const plain = () => run("space.new");
  readTextFile(`${appHome()}/mods/new-space/mod.json`).then(
    (f) => (f ? openOverlay({ mod: "new-space", kind: "dialog", width: 760, height: 600 }) : plain()),
    plain,
  );
}

function openAnotherApp() {
  exec("sh", [`${appHome()}/${OWN}/new-app.sh`]).then(
    (r) => r?.code && notify({ title: "Couldn't open another Herdr", body: (r.stderr || r.stdout || "").trim() || `exit ${r.code}`, level: "error" }),
    (e) => notify({ title: "Couldn't open another Herdr", body: String(e), level: "error" }),
  );
}

export default class SidebarHeader extends View {
  button(id, tip, label, action) {
    const t = theme();
    return div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(5).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  // The two-way switch: Spaces | Chats (icons, so the row fits a default-width sidebar next to the traffic lights).
  modeSwitch(t) {
    const chats = chatsMode();
    const seg = (id, tip, icon, on, mode) => div().id(id).size(22).flex().items_center().justify_center().rounded(4).cursor_pointer().tooltip(tip)
      .when(on, el => el.bg(t.selected ?? t.hover).text_color(t.foreground)).when(!on, el => el.text_color(t.muted).hover(s => s.text_color(t.foreground)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => setMode(mode)).child(icon);
    return h_flex().id("mode-switch").flex_none().p(1).gap(1).rounded(6).border_1().border_color(t.border)
      .child(seg("mode-spaces", "Spaces", svg(`${ICONS}/layers.svg`).size(12), !chats, "spaces"))
      .child(seg("mode-chats", "Chats", svg(`${OWN}/icons/message.svg`).size(12), chats, "chats"));
  }
  render() {
    if (!titled && suffix) { setWindowTitle(NAME); titled = true; }
    const t = theme();
    const collapsed = narrow();
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(10).gap(2).items_center().text_size(12.5)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !window()?.buttons_hidden && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().min_w(0).gap(7).items_center().child(image("frame/welcome/herdr.png").size(16).rounded(4).flex_none()).child(div().min_w(0).truncate().font_semibold().text_color(t.foreground).child(NAME))))
      .when(!collapsed, el => el.child(this.modeSwitch(t)))
      .when(!collapsed, el => el.child(this.button("space-new", chatsMode() ? "New chat (starts in the focused chat's folder)" : "New space… (⌘N makes one at once)", svg(`${ICONS}/plus.svg`).size(12), () => (chatsMode() ? run("tree-sidebar.new-chat") : newSpace()))))
      .when(!collapsed, el => el.child(this.button("search", chatsMode() ? "Search chats" : "Search", svg(`${ICONS}/search.svg`).size(13), () => run("mod.open", { name: chatsMode() ? "resume" : "picker" }))))
      .when(!collapsed, el => el.child(this.button("keybinds", "Keybinds (Alt-F1)", svg(`${OWN}/icons/help.svg`).size(13), () => run("mod.open", { name: "keybinds" }))))
      .when(!collapsed, el => el.child(this.button("new-app", "Open another Herdr window on these terminals", svg(`${OWN}/icons/window-plus.svg`).size(13), openAnotherApp)))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", "Toggle sidebar", svg(`${ICONS}/sidebar.svg`).size(13), toggleSidebar)));
  }
}
