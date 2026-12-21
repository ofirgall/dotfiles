// Chats mode of the tree sidebar: the methods main.js's TreeSidebar gains (Object.assign onto its
// prototype), so main.js stays the Spaces view. The list is agent-model/conversations.js build();
// the data is chats-data.js; this file draws it (render/chat-card.js), wires drag, menus and actions
// to the `herdr.conversations` document (conversations-doc.js writers), and resumes closed chats.

import { div } from "gpui-kit";
import { spaces, panes, agents, terminals, run, openOverlay, exec, shared, setShared, setAgentOrder, focused, notify, home } from "herdr";
import { build, runningOrder } from "./agent-model/conversations.js";
import * as cdoc from "./agent-model/conversations-doc.js";
import { parseModes } from "./agent-model/resume.js";
import { plan, branchRefsArgs, worktreePlan, worktreeArgs } from "./agent-model/resume.js";
import { goneWorktree } from "./agent-model/worktrees.js";
import { withWorktreeSpace } from "./agent-model/space-meta.js";
import { LOCAL, onOf, stripFor, terminalsOf, agentOrder, hoverFacts, actionsOf, needsConfirm, newChatProps, cardSearchProps } from "./chats-model.js";
import { makeChats } from "./chats-data.js";
import { chatTargets, dropWrite } from "./chats-drag.js";
import { makeDrag } from "./drag.js";
import { chatCard, machineHead } from "./render/chat-card.js";
import { CARD_GAP } from "./render/cards.js";
import { ago, tilde } from "./agent-model/fr.js";
import { modelName } from "./agent-model/peek.js";

const MODE_KEY = "tree-sidebar.mode";
const TICK_MS = 4000;
const REPO_AT_ONCE = 4;
const MODES = 'cat "${XDG_STATE_HOME:-$HOME/.local/state}/herdr-app/claude-sessions.tsv" 2>/dev/null';
const readJson = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key) ?? "null"); return v ?? fallback; } catch { return fallback; } };
const writeJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const send = (a) => run(`tree-sidebar.chat-action:${JSON.stringify(a)}`);

export const chatMethods = {
  // ---- setup, mode

  initChats(cx, checking) {
    this.savedMode = readJson("tree.mode", "spaces");
    // The window's choice survives a restart: the shared value starts from the stored one.
    if (shared(MODE_KEY) == null && this.savedMode === "chats") setShared(MODE_KEY, "chats");
    this.chatWorld = { rows: new Map(), cards: new Map() };
    this.chatDrag = makeDrag({ targets: chatTargets(() => this.chatWorld) });
    this.chatsExpanded = new Set(readJson("chats.expanded", []));
    this.chatsMore = {};
    this.chatsFolded = new Set(readJson("chats.machines.folded", [])); // machines whose cards are folded away (their heading stays)
    this.chatBuilt = null;
    this.repoCache = new Map(); // `${machine}\0${folder}` -> git common dir, or null
    this.repoQueue = [];
    this.repoBusy = 0;
    this.chatFollowing = new Set();
    this.chatTried = new Map(); // machine -> when its pins migration was last tried
    this.chatTerms = {}; // machine -> its last running terminals (an offline machine's cards come from these)
    this.pendingResume = new Map(); // row id -> a resume waiting for the worktree dialog
    this.chatsData = makeChats({
      exec, tools: this.tools, now: Date.now,
      store: { get: (k) => readJson(k, null), set: (k, v) => writeJson(k, v) },
      warn: (m) => this.warn(m),
    });
    if (!checking) cx.timer.every(TICK_MS, (cx) => this.chatsTick(cx));
  },

  // The focused card's chats for the tab strip (tab-status) and the tab keys; null outside Chats mode. Written only when it
  // changes: setShared re-renders every mod.
  publishCardStrip(strip) {
    const key = JSON.stringify(strip ?? null);
    if (key === this.cardStripKey) return;
    this.cardStripKey = key;
    setShared("tree-sidebar.card-strip", strip ?? null);
  },

  chatsMode() { return (shared(MODE_KEY) ?? this.savedMode) === "chats"; },

  // Kept in step each render: the shared mode mirrored to the local store.
  syncMode() {
    const m = shared(MODE_KEY);
    if (m && m !== this.savedMode) { this.savedMode = m; writeJson("tree.mode", m); }
  },

  toggleMode(cx) {
    setShared(MODE_KEY, this.chatsMode() ? "spaces" : "chats");
    cx.notify();
    if (!this.chatsMode()) this.chatsTick(cx);
  },

  // ---- machines and inputs

  chatMachines() {
    const known = this.machines.filter((m) => !m.temporary).map((m) => ({ name: m.name, online: m.state === "connected" }));
    return [{ name: LOCAL, online: true }, ...known];
  },

  // The data loop while Chats is shown: one fetch per machine a minute, the document followed, the pins migrated.
  chatsTick(cx) {
    if (!this.chatsMode()) return;
    const machines = this.chatMachines();
    this.chatsData.forget(machines.map((m) => m.name));
    for (const m of machines) {
      if (!m.online) continue;
      if (this.chatsData.due(m.name)) cx.spawn(async (cx) => { if (await this.chatsData.refresh(m.name)) cx.notify(); await this.migratePins(m.name, cx); });
      if (!this.chatFollowing.has(m.name)) { this.chatFollowing.add(m.name); this.followChats(m.name, cx); }
    }
  },

  followChats(name, cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const started = Date.now();
        await this.chatsData.follow(name);
        if (await this.chatsData.refreshDoc(name)) cx.notify();
        if (Date.now() - started < 2000) await this.sleep(5000, cx);
        const m = this.machines.find((x) => x.name === name);
        if (name !== LOCAL && m && m.state !== "connected") await this.sleep(10000, cx);
      }
    });
  },

  // Pins from the old `herdr.pinned` terminal labels, once per machine (the document says so with migrated.pins).
  async migratePins(name, cx) {
    const { doc, loaded } = this.chatsData.inputs(name);
    if (!loaded || this.chatsData.failed(name) || cdoc.pinsMigratedAt(doc)) return;
    if (Date.now() - (this.chatTried.get(name) ?? 0) < 60000) return;
    this.chatTried.set(name, Date.now());
    const now = Date.now();
    const pins = cdoc.pinsFromTerminals(terminalsOf(terminals(), name), now);
    try {
      await this.chatsData.update(name, cdoc.updater((v) => cdoc.withPinsMigrated(v, pins, now), now));
      cx.notify();
    } catch (e) { this.warn(`pins migration on ${name}: ${e.message ?? e}`); }
  },

  // The git common dir of a folder, learned in the background (the path rule groups it meanwhile).
  repoFor(name, folder) {
    const key = `${name}\0${folder}`;
    if (this.repoCache.has(key)) return this.repoCache.get(key);
    if (!this.repoQueue.includes(key)) { this.repoQueue.push(key); this.pumpRepos(); }
    return undefined;
  },

  pumpRepos() {
    while (this.repoBusy < REPO_AT_ONCE && this.repoQueue.length) {
      const key = this.repoQueue.shift();
      const [name, folder] = key.split("\0");
      this.repoBusy++;
      const done = (v) => { this.repoCache.set(key, v); this.repoBusy--; this.repoNotify?.(); this.pumpRepos(); };
      exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on: onOf(name), timeout: 8000 })
        .then((r) => done(r.code === 0 ? r.stdout.trim() || null : null), () => done(null));
    }
  },

  // What build() takes: every machine's terminals (an offline one's from when it was last seen), fr sessions, lineage, document.
  chatInputs() {
    const all = terminals();
    const ps = panes();
    // agents() carries the seen-aware word (done = finished and not yet looked at); terminals() only the core's raw state.
    const seen = new Map(agents().map((a) => [a.address, a.status]));
    return this.chatMachines().map((m) => {
      let list;
      if (m.online) {
        list = terminalsOf(all, m.name).map((t) => ({
          address: t.address, status: seen.get(t.address) ?? t.status ?? null, title: t.title ?? "", labels: t.labels ?? {}, session: t.session, program: t.program,
          folder: this.fg[t.address] || ps.find((p) => p.terminal === t.address)?.cwd || t.cwd || "",
        }));
        const key = JSON.stringify(list.map((t) => [t.address, t.session?.id ?? null]));
        if (this.chatTerms[m.name]?.key !== key) {
          this.chatTerms[m.name] = { key, list };
          if (m.name !== LOCAL) writeJson(`chats.terms.${m.name}`, list.map((t) => ({ ...t, status: null })));
        }
      } else list = this.chatTerms[m.name]?.list ?? readJson(`chats.terms.${m.name}`, []);
      const d = this.chatsData.inputs(m.name);
      return { name: m.name, online: m.online, terminals: list, sessions: d.sessions, lineage: d.lineage, doc: d.doc, repoOf: (f) => this.repoFor(m.name, f) };
    });
  },

  // ---- drawing

  // The Chats view: [element, rowKey | null] pairs for the list.
  groupedChats(t, cfg, cx) {
    this.repoNotify = () => cx?.notify();
    const inputs = this.chatInputs();
    const result = build({ machines: inputs, now: Date.now(), days: this.chatsData.days, expanded: this.chatsExpanded, more: this.chatsMore });
    this.chatBuilt = result;
    const rows = new Map(), cards = new Map(), flat = [];
    for (const c of result.cards) {
      cards.set(c.id, c);
      for (const r of c.rows) if (r.kind === "chat") { rows.set(r.id, r); flat.push(r.id); }
    }
    this.chatWorld = { rows, cards };
    // The groups a chat can move to, per machine (term-menu's "Move to group").
    const groups = result.cards.filter((c) => c.kind === "repo" || c.kind === "group").map((c) => ({ id: c.id, group: c.group, name: c.title, kind: c.kind, machine: c.machine }));
    const gkey = JSON.stringify(groups);
    if (gkey !== this.chatGroupsKey) { this.chatGroupsKey = gkey; setShared("tree-sidebar.chat-groups", groups); }
    // The focused chat, for the header's + (sidebar-header).
    const focus = focused()?.terminal;
    const here = [...rows.values()].find((r) => r.terminal && r.terminal === focus);
    const fkey = JSON.stringify(here ? [here.machine, here.folder, here.repo?.key] : null);
    if (fkey !== this.chatFocusKey) { this.chatFocusKey = fkey; setShared("tree-sidebar.chat-focus", here ? { machine: here.machine, folder: here.folder, repo: here.repo?.key } : null); }

    this.publishCardStrip(stripFor(result.cards, focus));

    const order = agentOrder(result.index);
    const orderKey = order.join("\n");
    if (orderKey !== this.orderKey) { this.orderKey = orderKey; setAgentOrder(order); }

    const ctx = this.chatCtx(flat, result);
    const multi = inputs.length > 1;
    const out = [];
    for (const m of inputs) {
      const mine = result.cards.filter((c) => c.machine === m.name);
      if (multi) out.push([machineHead(t, cfg, { name: m.name, online: m.online, folded: this.chatsFolded.has(m.name), toggle: (cx) => this.foldChatMachine(m.name, cx) }), null]);
      for (const card of this.chatsFolded.has(m.name) && multi ? [] : mine) {
        out.push([div().id(`chat-wrap-${card.id.replace(/\0/g, "|")}`).pb(CARD_GAP).min_w(0).bg(t.chrome).child(chatCard(t, cfg, card, ctx)), card.rows.filter((r) => r.kind === "chat").map((r) => `chat:${r.id}`)]);
      }
    }
    if (!out.length) out.push([div().px(10).py(8).text_size(12).text_color(t.dim).child(this.chatsData.inputs(LOCAL).loaded ? "No conversations yet." : "Loading…"), null]);
    return out;
  },

  chatCtx(flat, result) {
    const drag = this.chatDrag;
    const copy = (text, cx) => { cx.write_to_clipboard(text); notify({ title: `Copied ${text}`, level: "success", timeout: 1500 }); };
    return {
      now: Date.now(), focusedTerminal: focused()?.terminal ?? null,
      markOf: (row) => {
        const m = drag.mark(row.id);
        if (!m) return null;
        return m === "nest" ? "nest" : flat.indexOf(drag.from) < flat.indexOf(row.id) ? "below" : "above";
      },
      fadedOf: (row) => drag.faded(row.id),
      litHeader: (card) => drag.lit(card.id),
      headerOf: (card) => this.headerOf(card),
      row: (row) => ({
        down: (_e, cx) => { this.closeCards(cx); drag.press(row.id); },
        up: (_e, cx) => this.releaseChat({ kind: "row", id: row.id }, cx),
        move: (e, cx) => { if (drag.hover({ kind: "row", id: row.id, x: e?.local_position?.x, width: e?.bounds?.width })) cx.notify(); },
        menu: (_e, cx) => this.chatMenu(row, cx),
      }),
      more: (row, cx) => this.showMoreChats(row, cx),
      less: (row, cx) => this.showLessChats(row, cx),
      peek: {
        isOpen: (row) => this.hover.shown === `chat:${row.id}`,
        hover: (row, part, hovered, cx) => { if (part === "row" && hovered) this.wantChatPeek(row, cx); this.hover.over(`chat:${row.id}`, part, hovered, cx); },
        info: (row) => this.chatPeekInfo(row, copy),
      },
    };
  },

  // The header handlers of a card: a function of the card (chatCard reads ctx.header, set per call).
  headerOf(card) {
    const drag = this.chatDrag;
    return {
      toggle: (cx) => this.toggleChatCard(card, cx),
      add: card.kind === "pinned" || card.kind === "archived" ? null : (cx) => this.newChatIn(card, cx),
      search: card.scope ? (cx) => this.searchCard(card, cx) : null,
      menu: (cx) => { this.closeCards(cx); openOverlay({ mod: "term-menu", kind: "popup", width: 220, height: 260, props: { tab: "chat-group", target: { id: card.id, machine: card.machine, kind: card.kind, name: card.title, minimized: card.minimized, group: card.group } } }); },
      move: (_e, cx) => { if (drag.hover({ kind: "header", id: card.id })) cx.notify(); },
      leave: (cx) => { if (drag.leave("header", card.id)) cx.notify(); },
      up: (_e, cx) => this.releaseChat({ kind: "header", id: card.id }, cx),
    };
  },

  // ---- folding

  foldChatMachine(name, cx) {
    this.toggleIn(this.chatsFolded, name);
    writeJson("chats.machines.folded", [...this.chatsFolded]);
    cx.notify();
  },

  toggleChatCard(card, cx) {
    if (card.kind === "archived" || card.folded || (card.minimized && this.chatsExpanded.has(card.id))) {
      this.toggleIn(this.chatsExpanded, card.id);
      writeJson("chats.expanded", [...this.chatsExpanded]);
      cx.notify();
    } else this.writeChats(card.machine, (v) => cdoc.withChatGroupMinimized(v, card.group, true, { name: card.title }), `minimize ${card.title}`, cx);
  },

  showMoreChats(row, cx) {
    this.chatsMore = { ...this.chatsMore, [row.cardId]: (this.chatsMore[row.cardId] ?? 0) + 10 };
    // Out of fetched history: go further back.
    if (row.hidden <= 10 && this.chatsData.widen()) {
      cx.spawn(async (cx) => { await Promise.all(this.chatMachines().filter((m) => m.online).map((m) => this.chatsData.refresh(m.name, { force: true }))); cx.notify(); });
    }
    cx.notify();
  },

  // "Show less": back to the running chats (the model's `less` row).
  showLessChats(row, cx) {
    this.chatsMore = { ...this.chatsMore, [row.cardId]: 0 };
    cx.notify();
  },

  // A card's search button: the chat search (mods/resume) limited to the card (repo with worktrees, or a user group's repos).
  searchCard(card, cx) {
    this.closeCards(cx);
    openOverlay({ mod: "resume", kind: "dialog", width: 0.9, height: 0.85, props: cardSearchProps(card) });
  },

  // What the next/previous chat keys step through (commands.js): the running chats of online machines in list order.
  chatStepModel() {
    return { order: runningOrder(this.chatBuilt?.cards ?? []), focused: focused()?.terminal ?? null };
  },

  // ---- drag and drop

  releaseChat(hit, cx) {
    const r = this.chatDrag.release(hit);
    cx.notify();
    if (!r) return;
    if (r.click) { const row = this.chatWorld.rows.get(r.from); if (row) this.openChat(row, cx); return; }
    const w = dropWrite({ ...this.chatWorld, from: r.from, target: r.target });
    if (!w) return;
    const row = this.chatWorld.rows.get(r.from);
    this.writeChats(row.machine, w.write, w.what, cx);
  },

  // ---- writes

  // A change to a machine's conversations document: compare-and-set through its core, redrawn when done.
  writeChats(machine, write, what, cx) {
    const now = Date.now();
    cx.spawn(async (cx) => {
      try { await this.chatsData.update(machine, cdoc.updater(write, now)); }
      catch (e) { this.warn(`${what} failed: ${e.message ?? e}`); notify({ title: "Couldn't save", body: `${what}: ${e.message ?? e}`, level: "error" }); }
      cx.notify();
    });
  },

  // The command of every Chats menu and dialog: tree-sidebar.chat-action:<json>.
  chatAction(a, cx) {
    const row = a.r ? this.chatWorld.rows.get(a.r) : null;
    const card = a.c ? this.chatWorld.cards.get(a.c) : null;
    switch (a.a) {
      case "open": case "resume": if (row) this.openChat(row, cx); break;
      case "pin": if (row) this.pinChat(row, true, cx); break;
      case "unpin": if (row) this.pinChat(row, false, cx); break;
      case "rename": if (row) this.renameChat(row); break;
      case "move": if (row) openOverlay({ mod: "term-menu", kind: "popup", width: 240, height: 300, props: { tab: "chat-pick", target: { id: row.id, machine: row.machine } } }); break;
      case "move-to": if (row && card) this.moveChat(row, card, cx); break;
      case "new-group-for": if (row) this.newChatGroup(row.machine, row.id); break;
      case "archive": if (row) this.archiveChat(row, cx); break;
      case "archive-now": if (row) this.archiveNow(row, cx); break;
      case "unarchive": if (row) this.writeChats(row.machine, (v) => cdoc.withUnarchived(v, row.key), `unarchive ${row.key}`, cx); break;
      case "worktree": if (row) this.worktreeChosen(row, a.choice, a.ref, cx); break;
      case "folder": this.startChatIn(a.m, a.f, cx); break;
      case "group-new": this.newChatGroup(a.m, null); break;
      case "group-rename": if (card) this.renameChatGroup(card); break;
      case "group-minimize": case "group-restore": if (card) this.writeChats(card.machine, (v) => cdoc.withChatGroupMinimized(v, card.group, a.a === "group-minimize", { name: card.title }), `${a.a} ${card.title}`, cx); break;
      case "group-up": case "group-down": if (card) this.moveChatGroup(card, a.a === "group-up" ? -1 : 1, cx); break;
      case "group-delete": if (card) this.writeChats(card.machine, (v) => cdoc.withoutChatGroup(v, card.group), `delete ${card.title}`, cx); break;
      case "named": this.chatNamed(a, cx); break;
      default: this.warn(`unknown chat action ${a.a}`);
    }
  },

  pinChat(row, on, cx) {
    const now = Date.now();
    this.writeChats(row.machine, (v) => (on ? cdoc.withPin(v, row.key, now) : cdoc.withUnpin(v, row.key)), `${on ? "pin" : "unpin"} ${row.key}`, cx);
  },

  renameChat(row) {
    openOverlay({ mod: "group-name", kind: "dialog", width: 360, height: 170, props: { mode: "rename-chat", id: row.id, machine: row.machine, name: row.custom ?? row.title, title: "Rename chat" } });
  },

  newChatGroup(machine, rowId) {
    openOverlay({ mod: "group-name", kind: "dialog", width: 360, height: 170, props: { mode: "new-chat-group", machine, ...(rowId ? { id: rowId } : {}) } });
  },

  renameChatGroup(card) {
    openOverlay({ mod: "group-name", kind: "dialog", width: 360, height: 170, props: { mode: "rename-chat-group", id: card.id, machine: card.machine, name: card.title, title: "Rename group" } });
  },

  // The name dialog's answer (group-name): { mode, id, machine, name }.
  chatNamed(p, cx) {
    const name = String(p.name ?? "").trim();
    if (!name) return;
    if (p.mode === "rename-chat") {
      const row = this.chatWorld.rows.get(p.id);
      if (row) this.writeChats(row.machine, (v) => cdoc.withTitle(v, row.key, name), `rename ${row.key}`, cx);
    } else if (p.mode === "new-chat-group") {
      const id = cdoc.newGroupId(); // made once, so a replay after a conflict makes the same group
      const row = p.id ? this.chatWorld.rows.get(p.id) : null;
      this.writeChats(p.machine, (v) => {
        const made = cdoc.withNewChatGroup(v, { id, name });
        return row ? cdoc.withMoveToGroup(made, row.key, id, { detach: row.depth > 0 }) : made;
      }, `new group ${name}`, cx);
    } else if (p.mode === "rename-chat-group") {
      const card = this.chatWorld.cards.get(p.id);
      if (!card) return;
      if (card.kind === "group") this.writeChats(card.machine, (v) => cdoc.withRenamedChatGroup(v, card.group, name), `rename ${card.title}`, cx);
      else {
        const newId = cdoc.newGroupId();
        const members = card.rows.filter((r) => r.kind === "chat" && r.depth === 0 && r.organisable).map((r) => r.key);
        this.writeChats(card.machine, (v) => cdoc.withRenamedAutoGroup(v, card.group, newId, name, members), `rename ${card.title}`, cx);
      }
    }
  },

  moveChat(row, card, cx) {
    const w = dropWrite({ ...this.chatWorld, from: row.id, target: { kind: "header", id: card.id, group: card.group } });
    if (w && row.machine === card.machine) this.writeChats(row.machine, w.write, w.what, cx);
  },

  // Group order: swap with the neighbour among the machine's groups (as drawn). Only the groups up to the swap are listed: the rest keep their automatic order, so the document does not fill with every repo.
  moveChatGroup(card, by, cx) {
    const mine = this.chatBuilt.cards.filter((c) => c.machine === card.machine && (c.kind === "repo" || c.kind === "group"));
    const at = mine.findIndex((c) => c.id === card.id), to = at + by;
    if (at < 0 || to < 0 || to >= mine.length) return;
    const next = mine.slice();
    [next[at], next[to]] = [next[to], next[at]];
    this.writeChats(card.machine, (v) => cdoc.withChatGroupOrder(v, next.slice(0, Math.max(at, to) + 1).map((c) => (c.kind === "group" ? c.group : { id: c.group, name: c.title }))), `move ${card.title}`, cx);
  },

  // ---- menus

  // A pill's right-click (tab-status) asks for its chat's menu by row id.
  chatMenuById(id, cx) {
    const row = this.chatWorld?.rows?.get(id);
    if (row) this.chatMenu(row, cx);
  },

  chatMenu(row, cx) {
    cx?.stop_propagation();
    this.closeCards(cx);
    const acts = actionsOf(row);
    if (!acts.length) return;
    openOverlay({ mod: "term-menu", kind: "popup", width: 240, height: 260, props: { tab: "chat", target: { id: row.id, machine: row.machine, actions: acts } } });
  },

  // ---- hover card

  wantChatPeek(row, cx) {
    if (row.running && row.terminal && !row.terminal.includes("/")) {
      const a = agents().find((x) => x.address === row.terminal);
      const t = terminals().find((x) => x.address === row.terminal);
      if (a) this.wantPeek({ ...a, labels: { ...(t?.labels ?? {}), ...(a.labels ?? {}) } }, cx);
    }
    // A closed chat's last prompt and reply come from fr's session preview, fetched when its card opens.
    if (!row.running && row.sessionId && !row.offline) this.chatsData.loadPreview(row.machine, row.sessionId).then((added) => { if (added) cx.notify(); });
    const key = JSON.stringify([onOf(row.machine), row.folder]);
    if (row.folder && !(key in this.git) && !row.offline) this.refreshGit(new Set([key]), cx);
  },

  chatPeekInfo(row, copy) {
    const ps = panes(), sp = spaces();
    const pane = row.terminal ? ps.find((p) => p.terminal === row.terminal) : null;
    const space = pane ? sp.find((s) => (s.tabs ?? []).some((tb) => tb.id === pane.tab)) : null;
    const tab = space?.tabs.find((tb) => tb.id === pane?.tab);
    const peek = row.terminal ? this.peeks.get(row.terminal)?.peek : null;
    const term = row.terminal ? terminals().find((x) => x.address === row.terminal) : null;
    const forkParent = row.forkOf ? this.chatWorld.rows.get(`${row.machine}\0${row.forkOf}`)?.title ?? row.forkOf.split(":")[1]?.slice(0, 8) : null;
    const f = hoverFacts(row, {
      terminal: term, places: space ? { spaceName: space.name, tabName: tab?.named ? tab.name : tab?.index != null ? `tab ${tab.index}` : null } : null,
      branch: this.git[JSON.stringify([onOf(row.machine), row.folder])]?.branch ?? null, parent: forkParent,
    });
    const last = f.last ? ago(f.last) : null;
    const closed = !row.running && row.sessionId ? this.chatsData.preview(row.machine, row.sessionId) : null;
    return {
      ...f, armed: this.hover.armed, copy, home: home(), actions: actionsOf(row),
      model: modelName(peek?.model) ?? f.model, ago: row.running ? (row.at ? ago(new Date(row.at).toISOString()) : null) : last,
      lastPrompt: peek?.prompt ?? closed?.prompt ?? null, lastReply: peek?.reply ?? closed?.reply ?? null,
      act: (id, cx) => { this.closeCards(cx); send({ a: id, r: row.id }); },
    };
  },

  // ---- open, resume, archive

  // A running chat: its terminal, its space and tab shown. A closed one: resumed.
  openChat(row, cx) {
    if (row.offline) return;
    this.closeCards(cx);
    if (row.running && row.terminal) { this.focusAgent(row.terminal); return; }
    this.resumeChat(row, cx);
  },

  async resumeChat(row, cx) {
    const s = row.session;
    const on = onOf(row.machine);
    if (!s) { notify({ title: "Resume", body: "fr has no record of this chat to resume", level: "error" }); return; }
    try {
      const [env, tsv, here] = await Promise.all([
        this.tools.machine(on ?? undefined).catch(() => null),
        exec("sh", ["-c", MODES], { on, timeout: 5000 }).catch(() => null),
        s.directory ? exec("test", ["-d", s.directory], { on, timeout: 5000 }).catch(() => ({ code: 1 })) : { code: 1 },
      ]);
      const ps = panes();
      const open = spaces().map((sp) => ({ id: sp.id, machine: sp.machine ?? null, folder: this.folders[sp.id] || ps.find((p) => (sp.tabs ?? []).some((tb) => tb.id === p.tab) && p.cwd)?.cwd || sp.folder }));
      const p = plan(s, { terminals: terminals(), modes: parseModes(tsv?.stdout ?? ""), folderExists: () => here.code === 0, home: env?.home ?? (on ? "" : home()), machine: on, spaces: open });
      if (!p) { notify({ title: "Resume", body: `fr has no resume command for ${s.agent}`, level: "error" }); return; }
      if (p.focus) { this.focusAgent(p.focus); return; }
      if (here.code !== 0 && s.directory) return await this.resumeGone(row, s, p, on, cx);
      this.launchResume(row, p, on, cx);
    } catch (e) { this.warn(`resume ${row.key}: ${e.message ?? e}`); notify({ title: "Resume failed", body: String(e.message ?? e), level: "error" }); }
  },

  // The matching open space gets a new tab, else a new space for the folder.
  launchResume(row, p, on, cx) {
    if (p.space) run("tab.new", { space: p.space, folder: p.folder, argv: p.argv });
    else run("space.new", { folder: p.folder, argv: p.argv, machine: on ?? "" });
    if (row.archived != null) this.writeChats(row.machine, (v) => cdoc.withUnarchived(v, row.key), `unarchive ${row.key}`, cx);
  },

  // The folder is gone: a worktree of a repo is recreated (after asking where its branch points), anything else resumes in home.
  async resumeGone(row, s, p, on, cx) {
    const g = goneWorktree(s.directory);
    if (!g) {
      notify({ title: "Resume", body: `${s.directory} is gone: resuming in your home folder`, level: "warning" });
      this.launchResume(row, p, on, cx);
      return;
    }
    const refs = await exec("git", branchRefsArgs(), { cwd: g.repo, on, timeout: 8000 }).catch(() => null);
    const ez = g.layout === "ez" && (await this.tools.get("ez", on ?? undefined).catch(() => null))?.state === "available";
    const wp = worktreePlan({ folder: s.directory, refs: refs?.code === 0 ? refs.stdout : "", repo: g.repo, ez });
    if (!wp) { this.launchResume(row, p, on, cx); return; }
    this.pendingResume.set(row.id, { p, on, wp });
    openOverlay({ mod: "chat-dialog", kind: "dialog", width: 460, height: 150 + 38 * wp.choices.length,
      props: { title: "Recreate the worktree", detail: `${tilde(wp.root, home())} is gone. Where should ${wp.name} point?`, choices: wp.choices, command: { r: row.id } } });
  },

  async worktreeChosen(row, choice, ref, cx) {
    const pending = this.pendingResume.get(row.id);
    this.pendingResume.delete(row.id);
    if (!pending) return;
    const { p, on, wp } = pending;
    const cmd = worktreeArgs(wp, choice, ref);
    if (cmd.error) { notify({ title: "Recreate worktree", body: cmd.error, level: "error" }); return; }
    try {
      for (const c of [cmd.before, cmd]) {
        if (!c) continue;
        const r = await exec(c.cmd, c.args, { cwd: c.cwd, on, timeout: 120000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || `${c.cmd} exited ${r.code}`).trim().split("\n").pop());
      }
      const before = new Set(spaces().map((x) => x.id));
      const parent = spaces().find((x) => (x.machine ?? null) === on && x.folder === wp.repo)?.id ?? null;
      run("space.new", { folder: wp.root, argv: p.argv, machine: on ?? "", name: wp.name });
      if (await this.until(cx, () => spaces().some((x) => !before.has(x.id)), 5000)) {
        const made = spaces().find((x) => !before.has(x.id));
        if (parent) this.updateMeta((v) => withWorktreeSpace(v, made.id, parent, wp.root)).then((v) => this.setMeta(v)).catch((e) => this.warn(`nest ${made.id}: ${e.message ?? e}`));
      }
      if (row.archived != null) this.writeChats(row.machine, (v) => cdoc.withUnarchived(v, row.key), `unarchive ${row.key}`, cx);
    } catch (e) { notify({ title: "Recreate worktree failed", body: String(e.message ?? e), level: "error" }); }
  },

  // Archive: asks first while the agent works or is blocked, then writes the mark and closes the pane.
  archiveChat(row, cx) {
    if (needsConfirm(row)) {
      openOverlay({ mod: "chat-dialog", kind: "dialog", width: 420, height: 170,
        props: { title: "Archive this chat?", detail: `"${row.title}" is ${row.status}. Archiving closes its terminal.`, ok: "Archive and close", command: { a: "archive-now", r: row.id } } });
      return;
    }
    this.archiveNow(row, cx);
  },

  // The mark is written first; the pane closes only when that worked (a failed close leaves the chat running, which beats archive).
  archiveNow(row, cx) {
    const now = Date.now();
    cx.spawn(async (cx) => {
      try { await this.chatsData.update(row.machine, cdoc.updater((v) => cdoc.withArchived(v, row.key, now), now)); }
      catch (e) { this.warn(`archive ${row.key} failed: ${e.message ?? e}`); notify({ title: "Couldn't archive", body: String(e.message ?? e), level: "error" }); cx.notify(); return; }
      for (const address of row.running ? row.terminals : []) this.closeChatPane(address);
      cx.notify();
    });
  },

  // Closes the pane a chat's terminal runs in, keeping the tab's other panes. The app treats the last pane of a tab as
  // closing the tab (and the last tab of a space as closing the space) and wants that confirmed: the person did, in the
  // archive (and its dialog while the agent works).
  closeChatPane(address) {
    const ps = panes();
    const pane = ps.find((p) => p.terminal === address);
    if (!pane) return;
    const sp = spaces().find((s) => (s.tabs ?? []).some((tb) => tb.id === pane.tab));
    const alone = ps.filter((p) => p.tab === pane.tab).length <= 1;
    if (!alone) run("pane.close", { pane: pane.pane });
    else if (sp && (sp.tabs ?? []).length > 1) run("tab.close", { id: pane.tab, confirmed: true });
    else if (sp) run("space.close", { id: sp.id, confirmed: true });
  },

  // ---- new chat

  // The card's +: a chat in its repo (a group spanning several repos asks which).
  // A card's +: the New space dialog in chat mode (mods/new-space) on the card's repo: a repo card's own folder, a
  // user group's most recent chat's folder.
  newChatIn(card, cx) {
    const folder = card.kind === "repo" && card.sub ? card.sub : card.rows.find((r) => r.kind === "chat" && r.folder)?.folder;
    if (!folder) { notify({ title: "New chat", body: `${card.title} has no folder yet`, level: "warning" }); return; }
    this.closeCards(cx);
    openOverlay({ mod: "new-space", kind: "dialog", width: 760, height: 600, props: newChatProps({ folder, machine: card.machine }) });
  },

  // The header's + (sidebar-header runs tree-sidebar.new-chat) in Chats mode: the dialog on the focused chat's folder.
  newChatFocused(cx) {
    const f = shared("tree-sidebar.chat-focus");
    openOverlay({ mod: "new-space", kind: "dialog", width: 760, height: 600, props: newChatProps(f?.folder ? { folder: f.folder, machine: f.machine } : {}) });
  },

  // A new agent in `folder` on `machine`: a tab in its open space, else a new space (settings.json's on_new_space, as the space + does).
  startChatIn(machine, folder, cx) {
    const on = onOf(machine);
    const ps = panes();
    const open = spaces().find((s) => (s.machine ?? null) === on && (this.folders[s.id] || ps.find((p) => (s.tabs ?? []).some((tb) => tb.id === p.tab) && p.cwd)?.cwd || s.folder) === folder);
    cx.spawn(async (cx) => {
      const line = on ? "" : (this.onNewSpace = await this.readOnNewSpaceLine());
      let argv;
      if (line) {
        this.shell ??= (await exec("sh", ["-c", "printf %s \"$SHELL\""]).catch(() => null))?.stdout?.trim() || "zsh";
        argv = [this.shell, "-ic", line];
      }
      if (open) run("tab.new", { space: open.id, folder, ...(argv ? { argv } : {}) });
      else run("space.new", { folder, machine: on ?? "", ...(argv ? { argv } : {}) });
      cx.notify();
    });
  },
};
