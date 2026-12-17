// The Chats view's dialog (tree-sidebar): a question with a button, or a choice among options.
// Opened as a dialog with props { title, detail, ok?, command, choices? }.
//  - no `choices`: Enter or the button (label `ok`, default "Confirm") runs tree-sidebar.chat-action:<command json>;
//    Esc or Cancel does nothing ("Archive and close" for a working chat).
//  - `choices` [{ id, label, needsRef? }]: pick one (↑/↓, Enter or click); a choice with `needsRef` asks for a
//    ref (a branch, tag or commit) first. The command gets { a: "worktree", choice, ref } added to `command`
//    (the "Recreate the worktree" dialog of a resumed chat whose folder is gone).
// Cancelling creates and starts nothing.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme } from "herdr";

export default class ChatDialog extends View {
  init(_props, cx) {
    this.at = 0;
    this.ref = "";
    this.asking = null; // a choice waiting for its typed ref
    this.error = "";
    this.input = InputState.new({ value: "", placeholder: "branch, tag or commit" });
    this.input.on("change", (_e, cx) => { this.ref = this.input.value(); this.error = ""; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.submitRef(cx));
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  close() { closeOverlay(props().overlay); }

  send(extra) {
    const p = props() ?? {};
    this.close();
    run(`tree-sidebar.chat-action:${JSON.stringify({ ...(p.command ?? {}), ...extra })}`, {});
  }

  choose(i, cx) {
    const c = (props()?.choices ?? [])[i];
    if (!c) return;
    if (c.needsRef) { this.asking = c; cx.notify(); cx.timer.after(30, () => this.input.focus()); return; }
    this.send({ a: "worktree", choice: c.id });
  }

  submitRef(cx) {
    const ref = this.ref.trim();
    if (!ref) { this.error = "Type a branch, tag or commit."; cx.notify(); return; }
    this.send({ a: "worktree", choice: this.asking.id, ref });
  }

  button(label, id, primary, onClick, t) {
    return div().id(id).h(28).px(12).flex().items_center().rounded(6).cursor_pointer().text_size(12)
      .border(1).border_color(primary ? t.accent : t.input).text_color(primary ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx)).child(label);
  }

  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const choices = p.choices ?? null;
    return v_flex().id("chat-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { if (this.asking) { this.asking = null; cx.notify(); } else this.close(); }
        else if (choices && !this.asking && e.key === "down") { this.at = (this.at + 1) % choices.length; cx.notify(); }
        else if (choices && !this.asking && e.key === "up") { this.at = (this.at + choices.length - 1) % choices.length; cx.notify(); }
        else if (e.key === "enter" && !this.asking) { choices ? this.choose(this.at, cx) : this.send({}); }
        else return;
        cx.stop_propagation();
      })
      .size_full().p(16).gap(10).bg(t.popover).text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child(p.title ?? "Are you sure?"))
      .child(div().text_color(t.muted).child(p.detail ?? ""))
      .when(Boolean(choices) && !this.asking, (el) => el.children(choices.map((c, i) =>
        h_flex().id(`chat-choice-${c.id}`).h(30).px(10).items_center().rounded(7).cursor_pointer().text_color(t.foreground)
          .when(i === this.at, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.choose(i, cx)).child(c.label))))
      .when(Boolean(this.asking), (el) => el
        .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(t.accent).bg(t.background).text_color(t.foreground))
        .when(Boolean(this.error), (e) => e.child(div().text_color(t.blocked).child(this.error))))
      .child(div().flex_1())
      .child(h_flex().justify_end().gap(8)
        .child(this.button("Cancel", "chat-dialog-cancel", false, () => this.close(), t))
        .when(!choices, (el) => el.child(this.button(p.ok ?? "Confirm", "chat-dialog-ok", true, () => this.send({}), t)))
        .when(Boolean(this.asking), (el) => el.child(this.button("Recreate", "chat-dialog-ref", true, (cx) => this.submitRef(cx), t))));
  }
}
