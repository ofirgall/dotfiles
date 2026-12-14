// The sidebar's header: workspace-chrome's brand row (logo, new space, search, sidebar toggle) with a
// keybinds button and a button that opens one more Herdr app on the same terminals, between search and the toggle.
import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, window, shared, setShared, layout, exec, appHome, notify } from "herdr";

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

// The sidebar's rail goes by its width, as in workspace-chrome.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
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
  render() {
    const t = theme();
    const collapsed = narrow();
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(10).gap(2).items_center().text_size(12.5)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !window()?.buttons_hidden && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().gap(7).items_center().child(image("frame/welcome/herdr.png").size(16).rounded(4)).child(div().font_semibold().text_color(t.foreground).child("Herdr"))))
      .when(!collapsed, el => el.child(this.button("space-new", "New space", svg(`${ICONS}/plus.svg`).size(12), () => run("space.new"))))
      .when(!collapsed, el => el.child(this.button("search", "Search", svg(`${ICONS}/search.svg`).size(13), () => run("mod.open", { name: "picker" }))))
      .when(!collapsed, el => el.child(this.button("keybinds", "Keybinds (Alt-F1)", svg(`${OWN}/icons/help.svg`).size(13), () => run("mod.open", { name: "keybinds" }))))
      .when(!collapsed, el => el.child(this.button("new-app", "Open another Herdr window on these terminals", svg(`${OWN}/icons/window-plus.svg`).size(13), openAnotherApp)))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", "Toggle sidebar", svg(`${ICONS}/sidebar.svg`).size(13), toggleSidebar)));
  }
}
