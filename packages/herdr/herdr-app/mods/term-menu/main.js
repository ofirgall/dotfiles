// The terminal right-click menu: a copy of the shipped `menu` mod (layouts/ofir.json sets
// "terminal_menu": "term-menu", and a personal menu replaces the whole one) plus "Copy terminal id".
// tree-sidebar opens it too, on an agent row's or a space's right-click. Keep the rest in step with
// ~/.config/herdr-app/mods/menu/main.js when Herdr updates it.
// Opened as a popup with props { tab: "pane" | "tab" | "space" | "global" | "group" | "group-pick", target }.
// "group" is a sidebar group header's menu (target { id, machine }; id null: Ungrouped); "group-pick" is the
// space menu's "Move to group ›" list (target { id: the space }), which sends tree-sidebar.move-to-group:<space>:<group>.
// "tab-list" (the tab strip's shells pill, target { tabs: [{ id, name }] }) runs tab.select for the one chosen.
// Chats mode (tree-sidebar): "chat" (a chat row's menu, target { id, machine, actions: [{ id, label }] }), "chat-pick" (its
// "Move…": the groups of its machine, target { id, machine }), "chat-group" (a card header's menu, target { id, machine,
// kind, name, minimized }) and "chat-folder" (which repo a new chat starts in, target { machine, folders }). Each item
// runs tree-sidebar.chat-action:<json>.
// A pane whose tab tree-sidebar would move to its worktree's space also gets "Move to <space>".
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog (mods/ez-worktree, ez sessions as worktrees) instead, "copy" puts args.text on the clipboard,
// "group-pick" opens the group list for args.space.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, keys, terminals, spaces, panes, exec, notify, shared } from "herdr";

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

// An item's label; `it[3].tail`, when the label ends with it, drawn in blue (a space or worktree name).
function label(it, t) {
  const tail = it[3]?.tail;
  if (!tail || !it[0].endsWith(tail)) return div().flex_1().min_w(0).truncate().child(it[0]);
  return h_flex().flex_1().min_w(0).overflow_hidden()
    .child(div().flex_none().whitespace_nowrap().child(it[0].slice(0, -tail.length)))
    .child(div().flex_initial().min_w(0).truncate().text_color(t.ansi12 || t.accent).child(tail));
}

function items(p, git) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      // A terminal shown outside a tab (a layout terminal block, a window) has
      // no pane to split, zoom or close: its pane is the block's id.
      const inTab = panes().some((pane) => pane.pane === tg.pane);
      // tree-sidebar's worktree detection: the space this tab's agents work in, when it isn't this one.
      const tabId = panes().find((pane) => pane.pane === tg.pane)?.tab ?? panes().find((pane) => pane.terminal === tg.terminal)?.tab;
      const detected = tabId ? shared("tree-sidebar.detected")?.[tabId] : null;
      return [
        ...(inTab
          ? [
              ["Rename", "pane.rename", { pane: tg.pane }],
              ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
              ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
              ["Zoom", "pane.zoom", { pane: tg.pane }],
            ]
          : []),
        ...(term
          ? [
              toProgram
                ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
                : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }],
            ]
          : []),
        // A Claude chat forks (mods/fork): into a new tab of its space, or a split beside it.
        ...((() => { console.log(`fork: term-menu for ${tg.terminal}: ${term ? (term.labels?.["claude.transcript"] ? "a Claude chat, fork items shown" : "no claude.transcript label, no fork items") : "terminal not found"}`); return []; })()),
        ...(term?.labels?.["claude.transcript"] && !term.address.includes("/")
          ? [
              ["Fork chat", `fork.tab:${term.address}`, {}],
              ["Fork chat → split", `fork.split:${term.address}`, {}],
            ]
          : []),
        // The 4th entry colors part of the label: the target's name, in the sidebar's worktree blue.
        ...(detected?.label ? [[`Move to ${detected.label}`, `tree-sidebar.move-detected:${tabId}`, {}, { tail: detected.name ?? null }]] : []),
        ...(term ? [["Copy terminal id", "copy", { text: term.address }]] : []),
        ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
        ...(inTab ? [["Close pane", "pane.close", { pane: tg.pane }]] : []),
      ];
    }
    case "tab":
      return [
        ["Rename", "tab.rename", { id: tg.id }],
        ["New tab", `new-tab.here:${tg.id}`, {}],
        ["Close", "tab.close", { id: tg.id }],
      ];
    case "tab-list":
      // The tab strip's shells pill (tab-status): target { tabs: [{ id, name }] }.
      return (tg.tabs ?? []).map((x) => [x.name || "Terminal", "tab.select", { id: x.id }]);
    case "group": {
      // The group list is tree-sidebar's (setShared); Ungrouped has no group to rename or delete.
      const g = (shared("tree-sidebar.groups") ?? []).find((x) => x.id === tg.id);
      return [
        ["New group", `tree-sidebar.new-group:${tg.machine ?? ""}`, {}],
        ...(g ? [
          ["Rename", `tree-sidebar.rename-group:${g.id}`, {}],
          [g.minimized ? "Restore" : "Minimize", `tree-sidebar.toggle-group-minimize:${g.id}`, {}],
          ["Delete", `tree-sidebar.delete-group:${g.id}`, {}],
        ] : []),
      ];
    }
    case "chat": {
      const at = (a, extra = {}) => `tree-sidebar.chat-action:${JSON.stringify({ a, r: tg.id, ...extra })}`;
      return (tg.actions ?? []).map((a) => [a.id === "move" ? "Move to group ›" : a.label, at(a.id), {}]);
    }
    case "chat-pick": {
      const here = (shared("tree-sidebar.chat-groups") ?? []).filter((g) => g.machine === tg.machine);
      return [
        ...here.map((g) => [g.name, `tree-sidebar.chat-action:${JSON.stringify({ a: "move-to", r: tg.id, c: g.id })}`, {}]),
        ["New group…", `tree-sidebar.chat-action:${JSON.stringify({ a: "new-group-for", r: tg.id })}`, {}],
      ];
    }
    case "chat-group": {
      const at = (a) => `tree-sidebar.chat-action:${JSON.stringify({ a, c: tg.id, m: tg.machine })}`;
      const fixed = tg.kind === "pinned" || tg.kind === "archived";
      return [
        ["New group", at("group-new"), {}],
        ...(fixed ? [] : [
          ["Rename", at("group-rename"), {}],
          [tg.minimized ? "Restore" : "Minimize", at(tg.minimized ? "group-restore" : "group-minimize"), {}],
          ["Move up", at("group-up"), {}],
          ["Move down", at("group-down"), {}],
          ...(tg.kind === "group" ? [["Delete", at("group-delete"), {}]] : []),
        ]),
      ];
    }
    case "chat-folder":
      return (tg.folders ?? []).map((f) => [f.repo.split("/").pop() || f.repo, `tree-sidebar.chat-action:${JSON.stringify({ a: "folder", m: tg.machine, f: f.repo })}`, {}]);
    case "group-pick": {
      // Only the space's own machine's groups: a space never leaves its machine's section.
      const on = spaces().find((s) => s.id === tg.id)?.machine ?? null;
      const here = (shared("tree-sidebar.groups") ?? []).filter((g) => (g.machine ?? null) === on);
      return [
        ...here.map((g) => [g.name, `tree-sidebar.move-to-group:${tg.id}:${g.id}`, {}]),
        ["Ungrouped", `tree-sidebar.move-to-group:${tg.id}:`, {}],
        ["New group…", `tree-sidebar.new-group-for:${tg.id}`, {}],
      ];
    }
    case "space":
      return [
        ["Rename", "space.rename", { id: tg.id }],
        [(shared("tree-sidebar.minimized") ?? []).includes(tg.id) ? "Restore" : "Minimize", `tree-sidebar.toggle-minimize:${tg.id}`, {}],
        ["Move to group ›", "group-pick", { space: tg.id }],
        ...(git ? [["New worktree", "worktree", { space: tg.id, action: "new" }], ["Open worktree", "worktree", { space: tg.id, action: "open" }]] : []),
        ...(git === "linked" ? [["Remove worktree", "worktree", { space: tg.id, action: "remove" }]] : []),
        ["Close", "space.close", { id: tg.id }],
      ];
    default:
      return [
        ["New space", "space.new", {}],
        ["Keybinds", "app.help", {}],
        ["Theme: graphite", "app.theme", { name: "graphite" }],
        ["Theme: ink", "app.theme", { name: "ink" }],
        ["Theme: moss", "app.theme", { name: "moss" }],
        ["Theme: atom one dark", "app.theme", { name: "atom-one-dark" }],
      ];
  }
}

function menuIcon(command, args) {
  if (command === "copy") return "mods/term-menu/copy.svg";
  if (command.startsWith("tree-sidebar.chat-action:")) {
    let a = "";
    try { a = JSON.parse(command.slice("tree-sidebar.chat-action:".length)).a; } catch {}
    const name = { pin: "pin", unpin: "pin-off", rename: "square-pen", "group-rename": "square-pen", move: "folder", "move-to": "folder", "new-group-for": "folder-plus", "group-new": "folder-plus", folder: "folder", archive: "archive", unarchive: "plus", "group-delete": "x", "group-minimize": "minus", "group-restore": "plus", "group-up": "folder", "group-down": "chevron-down" }[a] ?? "terminal";
    return `mods/workspace-chrome/${name}.svg`;
  }
  const group = command === "group-pick" || command.startsWith("tree-sidebar.move-to-group") ? "folder" : command.startsWith("tree-sidebar.new-group") ? "folder-plus" : command.startsWith("tree-sidebar.rename-group") ? "square-pen" : command.startsWith("tree-sidebar.delete-group") ? "x" : command.startsWith("tree-sidebar.toggle-group-minimize") ? "minus" : null;
  if (group) return `mods/workspace-chrome/${group}.svg`;
  const name = command.endsWith(".close") ? "x" : command.endsWith(".rename") ? "square-pen" : command.endsWith(".new") || command.startsWith("new-tab.here") ? "plus" : command === "worktree" ? "git-branch" : command === "app.help" ? "terminal" : command === "app.theme" ? "settings" : command === "pane.split" ? (args?.direction === "down" ? "panel-bottom" : "panel-right") : command === "pane.zoom" ? "square" : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return k ? k.keys : "";
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  choose(i, cx) {
    const it = items(props(), this.git)[i];
    if (!it) return;
    closeOverlay(props()?.overlay);
    if (it[1] === "copy") {
      cx.write_to_clipboard(it[2].text);
      notify({ title: `Copied ${it[2].text}`, level: "success", timeout: 1500 });
    } else if (it[1] === "group-pick") openOverlay({ mod: "term-menu", kind: "popup", width: 220, height: 300, props: { tab: "group-pick", target: { id: it[2].space } } });
    else if (it[1] === "worktree") openOverlay({ mod: "ez-worktree", kind: "dialog", ...(it[2].action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: it[2] });
    else {
      if (String(it[1]).startsWith("fork.")) console.log(`fork: term-menu runs ${it[1]}`);
      run(it[1], it[2]);
    }
  }

  render(cx) {
    const t = theme();
    const list = items(props(), this.git);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(this.at, cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(
        list.map((it, i) =>
          v_flex()
            .when(i > 0 && (it[1].endsWith(".close") || it[1].startsWith("tree-sidebar.delete-group") || it[1].includes('"a":"group-delete"') || it[1].includes('"a":"archive"') || it[1] === "app.help" || (it[1] === "app.theme" && list[i - 1][1] !== "app.theme")), el => el.child(div().mx(7).my(4).h(1).bg(t.border)))
            .child(h_flex()
            .id(`mi-${i}`)
            .h(31)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .justify_between()
            .text_color(t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(i, cx))
            .child(svg(menuIcon(it[1], it[2])).size(14).flex_none().text_color(t.muted))
            .child(label(it, t))
            .child(div().text_size(11).text_color(t.dim).child(shortcut(it[1], it[2])))),
        ),
      );
  }
}
