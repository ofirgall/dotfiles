// Group name dialog (tree-sidebar's New group and Rename): a text field with OK and Cancel. An empty
// name is refused. Opened by tree-sidebar with props { mode: "new" | "rename", id?, machine, space?, name? };
// OK runs tree-sidebar.group-named:<json> with that and { name } (the mod makes or renames the group;
// for "new" with `space` it moves that space's family in). Modelled on ez-worktree's name dialog.
// Chats mode uses it too: mode "rename-chat" | "new-chat-group" | "rename-chat-group" (props id, machine, name,
// title for the heading) answer with tree-sidebar.chat-action:{"a":"named", mode, id, machine, name}.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme } from "herdr";

export default class GroupName extends View {
  init(_props, cx) {
    this.text = props()?.name ?? "";
    this.error = "";
    this.input = InputState.new({ value: this.text, placeholder: "group name" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.error = ""; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.ok(cx));
    this.inputFocused = true;
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(50, () => this.input.focus());
  }

  close() {
    closeOverlay(props().overlay);
  }

  ok(cx) {
    const name = this.text.trim();
    if (!name) { this.error = "Type a name."; cx.notify(); return; }
    const p = props() ?? {};
    const { mode, id, machine, space } = p;
    this.close();
    if (String(mode).includes("chat")) { run(`tree-sidebar.chat-action:${JSON.stringify({ a: "named", mode, ...(id ? { id } : {}), machine: machine ?? null, name })}`, {}); return; }
    run(`tree-sidebar.group-named:${JSON.stringify({ mode, ...(id ? { id } : {}), machine: machine ?? null, ...(space ? { space } : {}), name })}`, {});
  }

  button(label, id, primary, onClick, t) {
    return div().id(id).h(28).px(12).flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .border(1).border_color(primary ? t.accent : t.input)
      .text_color(primary ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => onClick(cx))
      .child(label);
  }

  render(cx) {
    const t = theme();
    const rename = String(props()?.mode).startsWith("rename");
    return v_flex()
      .id("group-name")
      .track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") this.close(); })
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child(props()?.title ?? (rename ? "Rename group" : "New group")))
      .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1)
        .border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(div().flex_1())
      .child(h_flex().justify_end().gap(8)
        .child(this.button("Cancel", "group-name-cancel", false, () => this.close(), t))
        .child(this.button(rename ? "Rename" : "OK", "group-name-ok", true, (cx) => this.ok(cx), t)));
  }
}
