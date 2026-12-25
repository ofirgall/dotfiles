// Tree sidebar: spaces with their agents as a tree. Built from the shipped spaces mod:
// its git plumbing (check/watch/ordered), click, drag and context menu stay; rows come
// from buildTree/flattenRows and token rows (tokens.js), drawn by render/rows.js. Click a
// space or agent to switch, right-click a space for its menu, drag a space to reorder.

import { View, div, svg } from "gpui-kit";
import * as herdr from "herdr";
import { Flip } from "./flip.js";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, agents, terminals, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, props, settings, checking, nextCommand, setAgentOrder, focused, notify, home, tabLayout, readTextFile, appHome } from "herdr";
import { readFile, readdir } from "fs/promises";
import { platform } from "os";
import { resolveProps } from "./props.js";
import { agentClick } from "./zoom-keep.js";
import { prSectionColors } from "./pr-tokens.js";
import { buildTree, flattenRows } from "./tree.js";
import { nestSpaces } from "./agent-model/space-tree.js";
import { planWorktreeMoves, programFolder, dropNesting } from "./worktree-spaces.js";
import { makeDrag, spaceTargets, planSpaceDrop } from "./drag.js";
import { chatMethods } from "./chats-view.js";
import { terminalFor } from "./chats-model.js";
import {
  parentsOf, foldersOf, withWorktreeSpace, withNesting, spaceLinks,
  groupsOf, groupOf, familyOf, withFamilyGroup, newGroupId, orderByGroups, withGroup, withNewGroup, withRenamedGroup, withoutGroup, withGroupHeaders, withGroupMinimized,
} from "./agent-model/space-meta.js";
import { jumpNumbers, agentLabels } from "./numbering.js";
import { parseCommand, planCommand } from "./commands.js";
import { resolveSpaceRow, resolveAgentRow } from "./tokens.js";
import { agentLinks } from "./agent-model/links.js";
import { makeDoc } from "./agent-model/hc-doc.js";
import { guardDoc } from "./doc-guard.js";
import { makeTools } from "./agent-model/tools.js";
import { DOCS, pick, migrate } from "./agent-model/docs.js";
import { prsByBranch, agentPrBranch, branchAgents } from "./agent-model/pull-requests.js";
import { NOTIFY_GLYPH, watchedSpaces } from "./notify-mark.js";
import { isWatched } from "./agent-model/notify.js";
import { makeActivity } from "./activity.js";
import { parsePeek, tailCommand } from "./agent-model/peek.js";
import { parseForks, lineageOf, linkLabel } from "./agent-model/lineage.js";
import { makeHover, keyDismiss } from "./hover.js";
import { STATUS_LOOK_KEY } from "./status-mark.js";
import { statusColor } from "./glyphs.js";
import { makeEzJobs, FRESH_KEY, seenFolder } from "./ez-jobs.js";
import { nestingRequests, applyNesting, freshMarks, isFreshCard, clearCommands } from "./adopted-spaces.js";
import { treeRow, gapRow } from "./render/rows.js";
import { cardGroup, cardActivity, CARD_GAP, CARD_INDENT } from "./render/cards.js";
import { motion, publish } from "./easymotion.js";
import { alpha, cardGroups, reviewsBySpace, foldMinimized, foldMinimizedGroups, minimizedIds, reorderAgents, reorderIndex, initial } from "./cards-model.js";
import { groupHeader, groupsMoreRow } from "./render/group-header.js";
import { activityRows } from "./render/activity-rows.js";

// Subagent and `$` shell rows under agents whose terminal carries a claude.transcript label.
const ACTIVITY_ENABLED = true;
// The addresses of the terminals labeled herdr.watch (the notify mod sets it).
const watchedTerminals = () => terminals().filter((t) => isWatched(t.labels)).map((t) => t.address);

const META_DOC = DOCS.spaceMeta.name;
const PR_DOC = DOCS.pullRequests.name;

// A shared document's value by agent-model/docs.js: the herdr.* one once it has ever been written, else
// the legacy ofir.* one while it holds a value.
async function readDoc(doc, key) {
  const current = await doc.get(DOCS[key].name);
  return pick(current, current.version > 0 ? null : await doc.get(DOCS[key].legacy)).value;
}
// Per tab id, the space its worktree detection would move it to ({ into, label }): the right-click
// menu (term-menu) reads it for "Move to <space>", which runs tree-sidebar.move-detected:<tab>.
const DETECTED_KEY = "tree-sidebar.detected";
// The agent hover card: rest on a row this long to open it, this long from another open card,
// and it closes this long after the pointer leaves both the row and the card.
const PEEK_OPEN_MS = 300;
const MINIMIZE_FADE_MS = 180; // render/cards.js FADE: a minimized space fades out, then folds
const PEEK_SWITCH_MS = 120;
// A jump into a collapsed group focuses its first space; the peek ends once the focus is outside the
// group, but not before herdr has had this long to move it in.
const PEEK_GRACE_MS = 1200;
// A group's "+" waits this long for the space it makes to appear.
const PENDING_GROUP_MS = 5000;
const PEEK_CLOSE_MS = 80;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const hex = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: the worktree it was made for (`folders`, from the meta doc), else its
// first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps, folders = {}) {
  if (folders[s.id]) return folders[s.id];
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const RAIL_CELL = 32;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps, folders) => JSON.stringify([s.machine ?? null, place(s, ps, folders)]);
// Where an agent is now, on its space's machine: its program's own folder (`fg`: address ->
// foreground cwd from `hc get`), else its pane's live folder (the shell's: an agent started
// from a shell in one worktree may run in another), null without either.
function agentWhere(a, ps, spaceById, fg = {}) {
  const cwd = fg[a.address] || ps.find((p) => p.pane === a.pane)?.cwd;
  return cwd ? JSON.stringify([spaceById.get(a.space)?.machine ?? null, cwd]) : null;
}
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

const readJson = (key, fallback) => {
  try { const v = JSON.parse(localStorage.getItem(key) ?? "null"); return v ?? fallback; } catch { return fallback; }
};
const writeJson = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
};

// The New space dialog (mods/new-space) on machine `m` (null: this computer); a plain space.new
// there where that mod isn't installed, so the + keeps working before it is deployed.
function newSpaceDialog(m) {
  const plain = () => run("space.new", { machine: m ?? "" });
  readTextFile(`${appHome()}/mods/new-space/mod.json`).then(
    (f) => (f ? openOverlay({ mod: "new-space", kind: "dialog", width: 760, height: 600, props: { machine: m ?? "" } }) : plain()),
    plain,
  );
}

// settings.json's on_new_space ("" without one): settings() doesn't carry it, so read the file.
async function readOnNewSpace() {
  try {
    const v = JSON.parse((await readTextFile(`${appHome()}/settings.json`)) ?? "{}").on_new_space;
    return typeof v === "string" ? v.trim() : "";
  } catch { return ""; }
}

export default class TreeSidebar extends View {
  init(_props, cx) {
    this.flip = new Flip("top", () => settings().zoom ?? 1); // moved spaces and agents slide (cards style)
    // settings.json's on_new_space (settings() leaves it out): what a space header's + runs.
    this.onNewSpace = "";
    if (!checking()) cx.spawn(async (cx) => { this.onNewSpace = await readOnNewSpace(); cx.notify(); });
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked, top }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    // The row drag of the Spaces list (drag.js): a space pressed, what dropping it now would do.
    this.spaceTargets = spaceTargets(() => ({ spaces: spaces() }));
    this.drag = makeDrag({ targets: this.spaceTargets });
    this.dragTab = null; // an agent row pressed: { tab, address, space } (its tab can be dropped on another space)
    this.tabOver = null; // the space that tab would move into
    this.tabSlot = null; // that tab dragged within its own space: { space, tab, target, after } (rows previewed there)
    this.reordered = null; // a dropped tabSlot, held until Herdr lists the tab in its new place
    this.movingTab = false;
    this.moving = null; // a dropped tab on its way: its ghost (see ghost()) until Herdr has moved it
    this.ghostKey = null; // "tab>space" of the ghost drawn; a new one starts its rows closed
    this.ghostArmed = false; // a frame later its rows open (and its old rows close), animated
    this.ghostHeights = new Map(); // address -> the row's height when the ghost started
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.rowIndex = new Map(); // row key -> its place among the list's children (headers and rows)
    this.tree = []; // the tree as last drawn: key commands plan over it
    this.reveal = null; // a row key a command wants in view
    this.orderKey = "";
    this.cfgKey = null;
    this.warned = new Set();
    this.expanded = readJson("tree.expanded", {}); // space id -> expanded override
    if (!this.expanded || typeof this.expanded !== "object" || Array.isArray(this.expanded)) this.expanded = {};
    this.skip = new Set(); // space ids left out of the jump numbers (doc herdr.space-meta)
    this.minimized = new Set(); // space ids folded into their list's "+N more" (doc herdr.space-meta)
    this.groups = []; // the doc's groups in drawn order (groups.js)
    this.numTree = []; // the tree with group headers, collapsed and minimized groups folded: space numbers count over it
    this.peeked = null; // id of the collapsed group a jump opened (memory only; groups.js withGroupHeaders' peeked)
    this.peekAt = 0;
    this.pendingGroup = null; // { machine, group, known: Set<space id>, at, folder? }: the next new space on machine (with that folder, when given) joins group
    this.groupOver = null; // id of the group header an agent's tab is dragged over (a space's is this.drag)
    this.moreOpen = new Set(); // "+N more" folds shown open (cards-model.js foldMinimized keys)
    this.numberSkip = new Set(); // skip plus what minimize hides: left out of space and agent numbers
    this.leaving = new Set(); // spaces fading out before their minimize is written
    this.drawnCards = null; // card and "+N more" ids drawn last frame: a new one fades in
    this.nowDrawn = new Set();
    this.entering = new Set();
    this.meta = null;
    this.nestTried = new Set(); // space ids whose herdr.space.parent request was applied or skipped
    this.clearing = new Set(); // herdr.fresh clears under way (an hc label each)
    this.metaLoaded = false; // the meta doc was read once: worktree spaces wait for it
    this.parents = {}; // space id -> the space it hangs under (doc herdr.space-meta)
    this.folders = {}; // space id -> the worktree folder it was made for (doc herdr.space-meta)
    this.worktreeDone = new Set(readJson("worktree.moved", [])); // moves tried once (worktree-spaces.js moveKey)
    this.movingWorktree = false;
    this.prs = new Map(); // open pull requests by head branch (doc herdr.pull-requests)
    this.fg = {}; // agent address -> its program's folder (hc get's foreground.cwd), "" when unknown
    this.fgChecked = {}; // agent address -> when that was last asked
    this.fgStatus = {}; // agent address -> its status at the last look (a turn's end asks again)
    this.fgPending = new Set();
    this.hidden = { subagents: new Set(), history: new Set() }; // per agent address, for the activity rows
    this.peeks = new Map(); // agent address -> { key, peek, loading }: its hover card's transcript facts
    this.peekOpen = new Set(); // agent addresses whose hover card shows the last turn under the recap
    // The open hover card, agent (`agent:<address>`) or pull request (`pr:<id>`): one at a time.
    this.hover = makeHover({ sleep: (ms, cx) => this.sleep(ms, cx), openMs: PEEK_OPEN_MS, switchMs: PEEK_SWITCH_MS, closeMs: PEEK_CLOSE_MS, blocked: () => Boolean(this.dragTab), onEnter: (cx) => this.keyDismiss.arm(cx) });
    // The agent hover cards inside the "+N more" card (a second sidebar): their own open state, so
    // opening one keeps that card open (this.hover holds it); being on one counts as being on it.
    this.innerHover = makeHover({ sleep: (ms, cx) => this.sleep(ms, cx), openMs: PEEK_OPEN_MS, switchMs: PEEK_SWITCH_MS, closeMs: PEEK_CLOSE_MS, onEnter: (cx) => this.keyDismiss.arm(cx) });
    // Any key press closes the open card (host call nextKeyPress, absent on an older app): asked for
    // when the pointer enters a row, one wait for both controllers.
    this.keyDismiss = keyDismiss({ nextKey: () => herdr.nextKeyPress?.(), close: () => this.closeCards(), open: () => Boolean(this.hover.shown || this.innerHover.shown) });
    this.branchKey = null; // the last published tree-sidebar.branch-agents, as JSON
    this.doc = makeDoc({ exec });
    this.tools = makeTools({ exec, home: (on) => (on ? undefined : home()) });
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    // Collapsed group ids, per window like the machine folds.
    try { this.groupsCollapsed = new Set(JSON.parse(localStorage.getItem("groups.collapsed") ?? "[]")); } catch { this.groupsCollapsed = new Set(); }
    if (!checking()) this.refreshMachines(cx);
    this.initChats(cx, checking());
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
    if (!checking()) {
      this.followMeta(cx);
      this.followPrs(cx);
      this.startCommands(cx);
      // ez background creates: "creating" cards, new spaces drawn green, failures toasted (ez-jobs.js).
      this.ezJobs = makeEzJobs({ exec, tools: this.tools, watchFolder, notify, sleep: (ms) => this.sleep(ms, cx), shared, setShared, changed: () => cx.notify() });
      cx.spawn(async () => { try { await this.ezJobs.run(); } catch {} });
      // ACTIVITY HOOK: per-agent subagent/shell tracking, kept in step with the terminals' labels.
      if (ACTIVITY_ENABLED) {
        this.fold = { subagents: new Set(), shells: new Set() }; // agents showing every row, not the newest few
        this.runningDrawn = false; // a row that changes with the clock was drawn since the last tick
        const sleep = (ms) => this.sleep(ms, cx);
        this.activity = makeActivity({ watchFolder, exec, readdir, readFile, now: Date.now, sleep, platform: platform(), cfg: this.config(theme()) });
        this.activityActions = {
          toggleExpanded: (address) => { this.toggleIn(this.hidden.subagents, address); cx.notify(); },
          toggleHistory: (address) => { this.toggleIn(this.hidden.history, address); cx.notify(); },
          toggleShowAll: (kind, address) => { this.toggleIn(this.fold[kind], address); cx.notify(); },
        };
        this.syncActivity(); // later syncs run from render(), which reads the terminals: they follow a change at once
        cx.spawn(async (cx) => { for (;;) { await this.activity.waitForChange(); cx.notify(); } });
        // The clock for elapsed times and lingering rows. It runs only while render() drew such a
        // row (render wakes it), repaints once a second, and stops at the first tick without one.
        this.clockWanted = false;
        this.clockWake = null;
        cx.spawn(async (cx) => {
          for (;;) {
            if (!this.clockWanted) await new Promise((resolve) => { this.clockWake = resolve; });
            this.clockWake = null;
            for (;;) {
              await this.sleep(1000, cx);
              if (!this.runningDrawn) break;
              this.runningDrawn = false;
              cx.notify();
            }
            this.clockWanted = false;
          }
        });
      }
    }
  }

  // Keeps the activity tracker in step with the terminals' labels; called from render().
  syncActivity() {
    const labels = new Map(terminals().map((t) => [t.address, t.labels || {}]));
    const live = agents();
    const tracked = [];
    for (const a of live) {
      const l = labels.get(a.address) || {};
      if (l["claude.transcript"]) tracked.push({ address: a.address, transcript: l["claude.transcript"], startedAt: Number(l["claude.started"]) || null });
    }
    const key = JSON.stringify(tracked);
    if (key !== this.trackedKey) {
      this.trackedKey = key;
      this.activity.sync(tracked);
    }
    const present = new Set(live.map((a) => a.address));
    for (const set of [this.hidden.subagents, this.hidden.history, this.fold.subagents, this.fold.shells]) {
      for (const address of [...set]) if (!present.has(address)) set.delete(address);
    }
  }

  // An agent gone to work in another worktree of its space's repo (Claude's EnterWorktree, a `cd`):
  // its tab moves into a space for that worktree, under the space it came from, or into the
  // space already open there. Each agent and worktree is tried once (worktree-spaces.js).
  autoWorktrees(cx) {
    if (this.movingWorktree || !this.metaLoaded) return;
    this.publishDetected();
    if (!this.cfg?.worktree_spaces) return;
    const [m] = this.planMoves(this.worktreeDone);
    if (m) this.applyWorktreeMove(m, cx);
  }

  // Worktree moves for tabs whose agents work in another worktree of their space's repo; `done`
  // leaves out the ones already made once (worktree-spaces.js).
  planMoves(done = new Set(), anyRepo = false) {
    const ps = panes(), sp = spaces();
    const spaceById = new Map(sp.map((s) => [s.id, s]));
    return planWorktreeMoves({
      spaces: sp, panes: ps, agents: agents(), done, anyRepo,
      agentGit: (a) => { const k = agentWhere(a, ps, spaceById, this.fg); return k ? this.git[k] ?? null : null; },
      spaceGit: (s) => this.git[where(s, ps, this.folders)] ?? null,
    });
  }

  // Every tab's detected move, made or not, for the right-click menu's "Move to <space>".
  publishDetected() {
    const sp = spaces();
    const out = {};
    for (const m of this.planMoves(new Set(), true)) {
      const name = m.into ? (sp.find((s) => s.id === m.into)?.name ?? m.name) : m.name;
      out[m.tab] = { into: m.into, name, label: m.into ? name : `new space ${name}` };
    }
    const key = JSON.stringify(out);
    if (key !== this.detectedKey) { this.detectedKey = key; setShared(DETECTED_KEY, out); }
  }

  // The menu's "Move to <space>": that tab's detected move, made now (auto mode or not).
  moveDetected(tab, cx) {
    if (this.movingWorktree || !this.metaLoaded) { this.warn("move to detected space: a move is already running, try again"); return; }
    const m = this.planMoves(new Set(), true).find((x) => x.tab === tab);
    if (!m) { this.warn(`move to detected space: nothing detected for tab ${tab}`); return; }
    this.applyWorktreeMove(m, cx);
  }

  // Moves the tab of plan `m` into its worktree's space, making that space (under the one it came
  // from) when none is open there. Recorded as made, so auto mode doesn't make it again.
  applyWorktreeMove(m, cx) {
    this.worktreeDone.add(m.key);
    writeJson("worktree.moved", [...this.worktreeDone].slice(-200));
    this.movingWorktree = true;
    cx.spawn(async (cx) => {
      try {
        let id = m.into;
        if (!id) {
          // A new space for the worktree: space.new opens it with a shell tab of its own, which
          // goes once the moved tab is in.
          const before = new Set(spaces().map((s) => s.id));
          run("space.new", { name: m.name, folder: m.top, focus: false });
          if (!await this.until(cx, () => spaces().some((s) => !before.has(s.id)), 3000)) throw new Error("its new space did not show up");
          const made = spaces().find((s) => !before.has(s.id));
          id = made.id;
          this.setMeta(await this.updateMeta( (v) => withWorktreeSpace(v, id, m.parent, m.top)));
          this.moveTab(m.tab, id);
          for (const t of made.tabs ?? []) run("tab.close", { id: t.id });
        } else this.moveTab(m.tab, id);
      } catch (e) {
        this.warn(`worktree space for ${m.address}: ${e.message ?? e}`);
      }
      this.movingWorktree = false;
      cx.notify();
    });
  }

  // Moves a tab into another space of its machine, whole (herdr-app's tab.move {space}): its
  // splits, zoom and zoom group, names and running terminals go with it; shown, it stays shown.
  moveTab(tab, space, index = null) {
    run("tab.move", index == null ? { id: tab, space } : { id: tab, space, index });
  }

  // The hover card of agent `a` wants its transcript's facts: read its tail again unless nothing
  // changed (same transcript, status and status time) since the last read. Local agents only.
  wantPeek(a, cx) {
    const path = a.labels?.["claude.transcript"];
    if (typeof path !== "string" || !path || a.address.includes("/")) return;
    const key = `${path}|${a.status}|${a.since ?? ""}`;
    const e = this.peeks.get(a.address) ?? { key: null, peek: null, loading: false };
    if (e.loading || e.key === key) return;
    e.loading = true;
    this.peeks.set(a.address, e);
    cx.spawn(async (cx) => {
      try {
        const [cmd, args] = tailCommand(path);
        const res = await exec(cmd, args, { timeout: 5000 });
        e.peek = parsePeek(res?.stdout ?? "");
        e.lineage = await this.readLineage(path);
        e.key = key;
      } catch (err) { this.warn(`hover card for ${a.address}: ${err?.message ?? err}`); }
      e.loading = false;
      for (const address of this.peeks.keys()) if (!agents().some((x) => x.address === address)) this.peeks.delete(address);
      cx.notify();
    });
  }

  // The hover card's fork lineage (mods/fork): the session's parent and forks from
  // claude-forks.tsv, each labeled from its own transcript's tail. Null when it has none.
  async readLineage(path) {
    const id = path.slice(path.lastIndexOf("/") + 1).replace(/\.jsonl$/, "");
    const tsv = await readTextFile(`${home()}/.local/state/herdr-app/claude-forks.tsv`).catch(() => null);
    if (!tsv) { console.log(`fork: lineage of ${id}: claude-forks.tsv missing or empty`); return null; }
    const l = lineageOf(parseForks(tsv), id);
    const links = [...(l.parent ? [l.parent] : []), ...l.forks];
    console.log(`fork: lineage of ${id}: parent ${l.parent?.id ?? "none"}, ${l.forks.length + l.more} fork(s)`);
    if (!links.length) return null;
    await Promise.all(links.map(async (k) => {
      let peek = null;
      if (k.transcript) {
        const [cmd, args] = tailCommand(k.transcript);
        const r = await exec(cmd, args, { timeout: 5000 }).catch(() => null);
        if (r?.stdout) peek = parsePeek(r.stdout);
      }
      k.peek = peek;
      k.label = linkLabel(k.id, peek);
    }));
    return l;
  }

  // The pointer entered or left an agent's row or its open card (hover.js: open after PEEK_OPEN_MS,
  // close after PEEK_CLOSE_MS, not while dragging). A row hover also reads the transcript's facts.
  hoverPeek(a, part, hovered, cx) {
    if (part === "row" && hovered) this.wantPeek(a, cx);
    this.hover.over(`agent:${a.address}`, part, hovered, cx);
  }

  // Who works on each branch, for the PR hover cards; published for the pull-requests panel
  // when it changed.
  branchMap() {
    const ps = panes(), sp = spaces();
    const spaceById = new Map(sp.map((s) => [s.id, s]));
    return branchAgents({
      agents: agents(), spaces: sp,
      agentGit: (a) => { const k = agentWhere(a, ps, spaceById, this.fg); return k ? this.git[k] ?? null : null; },
      spaceGit: (s) => this.git[where(s, ps, this.folders)] ?? null,
    });
  }

  // How agent rows draw a status (colors, check size), for the PR hover card in pull-requests.
  publishStatusLook(t, cfg) {
    const colors = {};
    for (const s of ["working", "blocked", "done", "idle", "unknown"]) colors[s] = statusColor(t, cfg.colors, s) || t.dim;
    const look = { colors, check: cfg.text_sizes.check };
    const key = JSON.stringify(look);
    if (key !== this.lookKey) { this.lookKey = key; setShared(STATUS_LOOK_KEY, look); }
  }

  publishBranches() {
    const map = this.branchMap();
    const key = JSON.stringify(map);
    if (key !== this.branchKey) { this.branchKey = key; setShared("tree-sidebar.branch-agents", map); }
  }

  // ---- dragging an agent's tab to another space ----------------------------------------

  // An agent row pressed: its tab may be dragged onto another space. Clears a space drag the
  // same press started (the space's card or row gets the press too).
  // An agent row's click: its agent, unless its tab is zoomed onto something else (zoom-keep.js).
  focusAgent(address) {
    const a = agents().find((x) => x.address === address);
    const shown = spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id ?? null;
    const [name, args] = a ? agentClick(a, shown, a.tab ? tabLayout(a.tab) : null) : ["agent.focus", { terminal: address }];
    run(name, args);
  }

  // A press or a choice closes every open hover card (both controllers) and keeps the row under the pointer closed.
  closeCards(cx) {
    const open = Boolean(this.hover.shown || this.innerHover.shown);
    this.hover.close();
    this.innerHover.close();
    if (open) cx?.notify();
  }

  pressAgent(a, cx) {
    this.dragTab = a.tab ? { tab: a.tab, address: a.address, space: a.space } : null;
    this.tabOver = null; this.tabSlot = null; this.overSlot = null; this.swapLock = null; this.lastDragLog = null; this.dragY = null;
    if (this.dragTab) this.dragLog(`press on ${a.paneName} (tab ${a.tab}) in space ${a.space}`);
    this.closeCards(cx); // a press closes the hover card (a drag would carry it along)
    if (this.dragTab) this.drag.cancel();
  }

  // Dragging a tab over space `s`: it would move there unless it is the tab's own space, or either
  // is on another machine (terminals move by their labels, on this computer only).
  hoverTab(s, cx, e) {
    const d = this.dragTab;
    if (!d) return;
    const sp = spaces();
    const from = sp.find((x) => x.id === d.space), to = sp.find((x) => x.id === s.id);
    const over = from && to && to.id !== from.id && !from.machine && !to.machine ? to.id : null;
    const slot = to?.id === d.space ? this.tabSlot : null;
    if (this.tabSlot && !slot) this.dragLog(`left space ${d.space} for ${to?.id ?? "?"}: preview dropped`);
    let overSlot = over && this.overSlot?.space === over ? this.overSlot : null;
    // Entering another space: the tab's rows start at the end of its card nearest the pointer
    // (first in the upper half, last in the lower); its rows then place them (hoverAgent).
    if (over && !overSlot) {
      const rows = (this.tree ?? []).find((n) => n.id === over)?.agents.filter((a) => a.tab && !a.review) ?? [];
      const upper = Boolean(e?.local_position && e?.bounds?.height) && e.local_position.y < e.bounds.height / 2;
      if (rows.length) overSlot = upper ? { space: over, target: rows[0].tab, after: false } : { space: over, target: rows[rows.length - 1].tab, after: true };
      if (overSlot) this.dragLog(`entered space ${over} in its ${upper ? "upper" : "lower"} half: rows go ${upper ? "first" : "last"}`);
      this.swapLock = null;
    }
    if (this.tabOver !== over || this.tabSlot !== slot || this.overSlot !== overSlot) { this.tabOver = over; this.tabSlot = slot; this.overSlot = overSlot; cx.notify(); }
  }

  // Dragging a tab over agent row `a` of its own space: its rows swap past that row's tab (after it
  // when they are drawn above it now, before it when below), and the list slides into the new
  // order. The row swapped with is passed over until another row is entered: it is still under
  // the pointer while it slides away, and taking it again would swap back and forth (flicker).
  hoverAgent(a, e, cx) {
    const d = this.dragTab;
    if (!d || a.review || !a.tab) return;
    // Its own space (its rows there, not those leaving for another), or the space it is over
    // (that space's rows, and its own rows arriving there).
    const own = a.space === d.space && !a.ghost && !this.tabOver;
    const other = Boolean(this.tabOver) && a.space === this.tabOver && a.ghost !== "out";
    if (!own && !other) return;
    // Pointer in the row and in the window, and the row's top in the window (it moves while the
    // row slides, which is what can put a row under a still pointer).
    const r = (v) => (v == null ? "?" : Math.round(v));
    const where = `y=${r(e?.local_position?.y)}/${r(e?.bounds?.height)} pointer=${r(e?.position?.y)} rowTop=${r(e?.bounds?.y)}`;
    const name = a.paneName ?? a.tabName ?? a.title ?? "?";
    // Rows sliding under a still pointer report moves too (GPUI re-hit-tests as they move): only
    // a pointer that moved decides anything, and only toward where it moves (down: after a row
    // below; up: before a row above). Else two rows of different heights trade places forever.
    const py = e?.position?.y, prevY = this.dragY;
    if (py == null || py === prevY) return this.dragLog(`pointer still at ${r(py)}: ${name} slid under it, ignored ${where}`, true);
    this.dragY = py;
    const dir = prevY == null ? 0 : Math.sign(py - prevY);
    if (a.tab === d.tab || a.tab !== this.swapLock) {
      if (this.swapLock) this.dragLog(`lock on ${this.swapLock} released: entered ${a.tab === d.tab ? "the dragged row" : `row ${name} (${a.tab})`} ${where}`);
      this.swapLock = null;
    }
    if (a.tab === d.tab) return this.dragLog(`over the dragged row ${name}: no swap ${where}`, true);
    if (a.tab === this.swapLock) return this.dragLog(`over ${name} (${a.tab}), the row just swapped with: locked, no swap ${where}`, true);
    if (other) return this.hoverOther(a, d, dir, name, where, cx);
    const rows = (this.tree ?? []).find((n) => n.id === d.space)?.agents ?? [];
    const s = this.tabSlot;
    const drawn = (s ? reorderAgents(rows, s.tab, s.target, s.after) : rows).map((x) => x.tab);
    const after = drawn.indexOf(d.tab) < drawn.indexOf(a.tab);
    if (dir !== 0 && dir !== (after ? 1 : -1)) return this.dragLog(`over ${name} (${a.tab}) moving ${dir > 0 ? "down" : "up"}, but it lies ${after ? "below" : "above"} the dragged row: no swap ${where}`, true);
    this.tabSlot = { space: d.space, tab: d.tab, target: a.tab, after };
    this.swapLock = a.tab;
    const next = reorderAgents(rows, d.tab, a.tab, after).map((x) => x.tab);
    this.dragLog(`SWAP: entered ${name} (${a.tab}) moving ${dir > 0 ? "down" : dir < 0 ? "up" : "(first move)"} ${where}; dragged ${d.tab} was ${after ? "above" : "below"} it in the drawn order, so it goes ${after ? "after" : "before"} it: [${[...new Set(drawn)].join(",")}] -> [${[...new Set(next)].join(",")}]; lock on ${a.tab}`);
    cx.notify();
  }

  // Dragging a tab over row `a` of another space: its arriving rows swap past that row, as in its
  // own space (hoverAgent's rules), and drop at that place (dropTab).
  hoverOther(a, d, dir, name, where, cx) {
    const rows = this.otherRows(d, this.tabOver);
    const s = this.overSlot;
    const drawn = (s ? reorderAgents(rows, d.tab, s.target, s.after) : rows).map((x) => x.tab);
    const after = drawn.indexOf(d.tab) < drawn.indexOf(a.tab);
    if (dir !== 0 && dir !== (after ? 1 : -1)) return this.dragLog(`in ${this.tabOver}: over ${name} moving ${dir > 0 ? "down" : "up"}, but it lies ${after ? "below" : "above"} the dragged rows: no swap ${where}`, true);
    this.overSlot = { space: this.tabOver, target: a.tab, after };
    this.swapLock = a.tab;
    this.dragLog(`SWAP in ${this.tabOver}: entered ${name} (${a.tab}) moving ${dir > 0 ? "down" : dir < 0 ? "up" : "(first move)"} ${where}; dragged rows go ${after ? "after" : "before"} it; lock on ${a.tab}`);
    cx.notify();
  }

  // Space `to`'s rows with tab `d`'s rows added at its end (they are placed from there).
  otherRows(d, to) {
    const rows = (this.tree ?? []).find((n) => n.id === to)?.agents ?? [];
    const mine = (this.tree ?? []).find((n) => n.id === d.space)?.agents.filter((a) => a.tab === d.tab) ?? [];
    return [...rows.filter((a) => a.tab !== d.tab), ...mine];
  }

  // Drag-reorder trace for the herdr-app log: each decision while a tab is held. `quiet` ones (no
  // swap) are logged only when they differ from the line before, not on every pointer move.
  dragLog(msg, quiet = false) {
    if (quiet && msg.replace(/ y=.*/, "") === this.lastDragLog) return;
    this.lastDragLog = msg.replace(/ y=.*/, "");
    console.warn(`tree-sidebar drag ${Date.now() % 100000}: ${msg}`);
  }

  // The press ended over space `s`: move the dragged tab there if that is where it was headed.
  releaseTab(s, cx) {
    const d = this.dragTab, over = this.tabOver, slot = this.tabSlot, overSlot = this.overSlot;
    this.dragTab = null; this.tabOver = null; this.tabSlot = null; this.overSlot = null;
    if (d) this.dragLog(`release over space ${s.id}: ${over === s.id ? `move to space ${s.id}${overSlot ? ` ${overSlot.after ? "after" : "before"} ${overSlot.target}` : ""}` : slot ? `reorder ${slot.tab} ${slot.after ? "after" : "before"} ${slot.target}` : "no change"}`);
    if (d && over === s.id) this.dropTab(d, s.id, overSlot, cx);
    else if (d && slot && slot.space === s.id) this.reorderTab(slot, cx);
    cx.notify();
  }

  // A tab dropped in its own space at `slot`: tab.move to that index. The preview stays until
  // Herdr lists the tab there (or a moment passes), so the rows don't jump back first.
  reorderTab(slot, cx) {
    const rows = (this.tree ?? []).find((n) => n.id === slot.space)?.agents ?? [];
    const me = rows.find((a) => a.tab === slot.tab), to = rows.find((a) => a.tab === slot.target);
    const index = me && to ? reorderIndex(me.tabIndex, to.tabIndex, slot.after) : null;
    if (index === null) return;
    run("tab.move", { id: slot.tab, index });
    this.reordered = slot;
    cx.spawn(async (cx) => {
      await this.until(cx, () => agents().some((a) => a.tab === slot.tab && a.tab_index === index), 1500);
      if (this.reordered === slot) { this.reordered = null; cx.notify(); }
    });
  }

  dropTab(d, to, slot, cx) {
    if (this.movingTab) return;
    if (!spaces().some((x) => x.id === d.space)) return;
    this.movingTab = true;
    // The rows stay where they were dropped until the moved agents are listed there.
    const agentsOf = (this.tree ?? []).find((n) => n.id === d.space)?.agents.filter((a) => a.tab === d.tab) ?? [];
    this.moving = agentsOf.length ? { tab: d.tab, from: d.space, to, agents: agentsOf, dropped: true, slot } : null;
    // Its place there: before the target's tab, or after it.
    const target = slot && (this.tree ?? []).find((n) => n.id === to)?.agents.find((a) => a.tab === slot.target);
    const index = target ? target.tabIndex + (slot.after ? 1 : 0) : null;
    this.moveTab(d.tab, to, index);
    cx.spawn(async (cx) => {
      const moved = new Set(agentsOf.map((a) => a.address));
      await this.until(cx, () => !moved.size || agents().some((a) => moved.has(a.address) && a.space === to), 2000);
      this.movingTab = false;
      this.moving = null;
      cx.notify();
    });
  }

  // Waits (at most `ms`) until `ok()` holds; resolves whether it did.
  async until(cx, ok, ms) {
    for (const end = Date.now() + ms; Date.now() < end; await this.sleep(100, cx)) if (ok()) return true;
    return ok();
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    this.checkForeground(now, cx);
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    this.autoWorktrees(cx);
    this.assignPendingGroup(sp);
    this.nestAdopted(sp);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps, this.folders);
    // An agent's own folder too: its branch picks the PR its row shows (when not the space's).
    const spaceById = new Map(sp.map((s) => [s.id, s]));
    const live = agents();
    for (const a of live) {
      const k = agentWhere(a, ps, spaceById, this.fg);
      if (k) at[`agent:${a.address}`] = k;
    }
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    const paneAt = new Map(live.map((x) => [x.pane, at[`agent:${x.address}`]]).filter(([, k]) => k));
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) {
        this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
        if (paneAt.has(p.pane)) this.sameRepo(paneAt.get(p.pane), keys).forEach((k) => due.add(k));
      }
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  // Agents whose program folder to ask for: new ones, those whose turn just ended, and
  // (while the window is in front) any not asked for in FALLBACK.
  checkForeground(now, cx) {
    const live = agents();
    const present = new Set(live.map((a) => a.address));
    for (const k of Object.keys(this.fgChecked)) if (!present.has(k)) {
      delete this.fg[k]; delete this.fgChecked[k]; delete this.fgStatus[k];
    }
    for (const a of live) {
      const was = this.fgStatus[a.address];
      this.fgStatus[a.address] = a.status;
      const stale = window().active && now - (this.fgChecked[a.address] ?? 0) > FALLBACK;
      if (!(a.address in this.fgChecked) || (was === "working" && a.status !== "working") || stale) {
        this.fgChecked[a.address] = now;
        this.fgPending.add(a.address);
      }
    }
    if (!this.fgPending.size || this.fgRefreshing) return;
    this.fgRefreshing = true;
    cx.spawn(async (cx) => {
      let changed = false;
      while (this.fgPending.size) {
        const list = [...this.fgPending];
        this.fgPending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, async () => {
          while (next < list.length) {
            const address = list[next++];
            let cwd = "";
            try {
              const r = await hc(["get", address, "--json"]);
              if (r.code === 0) cwd = programFolder(JSON.parse(r.stdout));
            } catch {}
            if (address in this.fgChecked && this.fg[address] !== cwd) { this.fg[address] = cwd; changed = true; }
          }
        }));
      }
      this.fgRefreshing = false;
      if (changed) cx.notify();
    });
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      this.publishBranches();
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git`, top };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w, cx) {
    this.closeCards(cx);
    // A popup is as tall as its items; height is only the most.
    // term-menu: its worktree items go through ez (mods/ez-worktree).
    openOverlay({ mod: "term-menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  // An agent row's right-click: the terminal menu (mods/term-menu), as right-clicking its pane would.
  agentMenu(a, cx) {
    cx?.stop_propagation();
    this.closeCards(cx);
    openOverlay({ mod: "term-menu", kind: "popup", width: 270, height: 300, props: { tab: "pane", target: { pane: a.pane, terminal: a.address } } });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered(compact = true) {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps, this.folders) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    if (!compact) { this.ordering = null; return sp.filter((w) => this.shown.has(w.id)).map((w, i) => ({ w, i })); }
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps, this.folders)] ?? null }));
    // Worktrees under their repo's main space, worktree spaces under the space they came from.
    const nested = nestSpaces(list, { idOf: (r) => r.w.id, gitOf: (r) => r.g, parentOf: (r) => this.parents[r.w.id] ?? null });
    // Then the families group by group (stable: herdr's order holds inside a group).
    const out = orderByGroups(nested, this.meta, { idOf: (e) => e.item.w.id, machineOf: (e) => e.item.w.machine ?? null })
      .map(({ item, depth, last }) => ({ ...item, tree: depth ? (last ? "└─" : "├─") : null }));
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // ---- props, doc, commands -------------------------------------------------------

  warn(msg) {
    if (this.warned.has(msg)) return;
    this.warned.add(msg);
    console.warn(`tree-sidebar: ${msg}`);
  }

  // The resolved props, kept until the props or the theme change; each warning is logged once.
  config(t) {
    // The PR section's colors too: a space's PR tokens are drawn in them.
    const prColors = prSectionColors(layout());
    const key = JSON.stringify([props() ?? null, t, prColors]);
    if (this.cfgKey !== key) {
      const { cfg, warnings } = resolveProps(props(), t);
      for (const w of warnings) this.warn(w);
      this.cfg = { ...cfg, prColors };
      this.cfgKey = key;
    }
    return this.cfg;
  }

  sleep(ms, cx) {
    return new Promise((resolve) => cx.timer.after(ms, () => resolve()));
  }

  setMeta(value) {
    this.meta = value && typeof value === "object" ? value : null;
    const spacesMeta = this.meta?.spaces && typeof this.meta.spaces === "object" ? this.meta.spaces : {};
    this.skip = new Set(Object.entries(spacesMeta).filter(([, v]) => v && v.skip).map(([id]) => id));
    this.minimized = new Set(Object.entries(spacesMeta).filter(([, v]) => v && v.minimized).map(([id]) => id));
    // term-menu's space menu offers Minimize or Restore from this.
    setShared("tree-sidebar.minimized", [...this.minimized]);
    // The groups, in drawn order; term-menu lists them for "Move to group".
    this.groups = groupsOf(this.meta);
    setShared("tree-sidebar.groups", this.groups);
    this.parents = parentsOf(this.meta);
    this.folders = foldersOf(this.meta);
    this.metaLoaded = true;
  }

  // The legacy ofir.space-meta is copied into herdr.space-meta once before the first write (create-only: two
  // windows starting together write it once); a failed attempt is tried again at the next write.
  ensureMigrated() {
    this.migration ??= migrate(this.doc, "spaceMeta").catch((e) => { this.migration = null; throw e; });
    return this.migration;
  }

  // Every write of the shared space-meta.
  async updateMeta(fn) {
    await this.ensureMigrated();
    // A document written by a newer version is left alone: the write is skipped and logged once.
    this.guarded ??= guardDoc(this.doc, (name, v) => this.warn(`${name} has v ${v}, newer than this tree-sidebar knows: not writing it`));
    return this.guarded.update(META_DOC, fn);
  }

  // A space another client made with `herdr.space.parent` hangs under that space, once: only while
  // the space has no meta entry (the check runs again inside the CAS write), so a drag by the user
  // is never undone. The parent's machine and the id forms are the app's (`<machine>/<id>`).
  nestAdopted(sp) {
    if (!this.metaLoaded) return;
    const ps = panes();
    const asks = nestingRequests(this.meta, sp, terminals()).filter((r) => !this.nestTried.has(r.id));
    for (const ask of asks) {
      this.nestTried.add(ask.id);
      const space = sp.find((s) => s.id === ask.id);
      const git = space ? this.git[where(space, ps, this.folders)] : null;
      const request = git?.linked && git.top ? { ...ask, folder: ask.folder ?? git.top } : ask;
      this.setMeta(applyNesting(this.meta, request) ?? this.meta);
      this.updateMeta((v) => applyNesting(v, request)).then((v) => this.setMeta(v))
        .catch((e) => { this.nestTried.delete(ask.id); this.warn(`nest ${ask.id} under ${ask.parent} failed: ${e.message ?? e}`); });
    }
  }

  readOnNewSpaceLine() { return readOnNewSpace(); }

  // Selecting a space another client made clears its new mark on every terminal that carries it
  // (hc label <address> herdr.fresh=), so every window, home and the phone drop it. A failed clear
  // is tried again on the next render.
  clearFreshMarks(marks) {
    const active = spaces().find((s) => s.active)?.id;
    for (const cmd of clearCommands(marks, active)) {
      const address = cmd[1];
      if (this.clearing.has(address)) continue;
      this.clearing.add(address);
      hc(cmd).then((r) => { if (r.code !== 0) this.warn(`clear herdr.fresh on ${address}: ${(r.stderr || "").trim() || `exit ${r.code}`}`); })
        .catch((e) => this.warn(`clear herdr.fresh on ${address}: ${e.message ?? e}`))
        .finally(() => this.clearing.delete(address));
    }
  }

  // Skip flags live in the shared doc: read it, then read again at each change anyone makes.
  followMeta(cx) {
    cx.spawn(async (cx) => {
      // The first start copies a legacy ofir.space-meta into herdr.space-meta (before any write of ours).
      await this.ensureMigrated().catch((e) => this.warn(`${META_DOC} migration: ${e.message ?? e}`));
      for (;;) {
        try {
          const value = await readDoc(this.doc, "spaceMeta");
          this.setMeta(value);
          cx.notify();
        } catch (e) {
          this.warn(`${META_DOC} unavailable: ${e.message ?? e}`);
          await this.sleep(10000, cx);
          continue;
        }
        const started = Date.now();
        await this.doc.follow(META_DOC);
        // A follow that ends at once (hc missing, core away) must not spin.
        if (Date.now() - started < 2000) await this.sleep(5000, cx);
      }
    });
  }

  // The pull-requests mod polls GitHub into a shared doc; the cards style shows its tokens.
  followPrs(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        try {
          const value = await readDoc(this.doc, "pullRequests");
          this.prs = prsByBranch(value);
          cx.notify();
        } catch {
          await this.sleep(30000, cx);
          continue;
        }
        const started = Date.now();
        await this.doc.follow(PR_DOC);
        if (Date.now() - started < 2000) await this.sleep(5000, cx);
      }
    });
  }

  toggleSkip(id, cx) { this.toggleFlag(id, "skip", cx); }

  // Minimizing fades the space out first (render/cards.js), then folds it; restoring shows it at
  // once and it fades in. Both change the local set first: the doc write (hc, which can be slow)
  // follows, and a failed one puts the space back as it was.
  // The space header's +: a new tab in that space running settings.json's on_new_space (shell
  // source, so through the person's shell; the tab's shell stays when it ends). A space on another
  // machine, or no on_new_space, gets a plain shell tab.
  newAgent(s, cx) {
    this.closeCards();
    cx.spawn(async (cx) => {
      // Read again on each click: settings.json may have changed since.
      const line = (this.onNewSpace = await readOnNewSpace());
      cx.notify();
      let argv;
      if (line && !s.machine) {
        this.shell ??= (await exec("sh", ["-c", "printf %s \"$SHELL\""]).catch(() => null))?.stdout?.trim() || "zsh";
        argv = [this.shell, "-ic", line];
      }
      run("tab.new", { space: s.id, ...(argv ? { argv } : {}) });
    });
  }

  toggleMinimized(id, cx) {
    if (this.leaving.has(id)) return;
    const restore = this.minimized.has(id);
    const local = (on) => {
      on ? this.minimized.add(id) : this.minimized.delete(id);
      setShared("tree-sidebar.minimized", [...this.minimized]);
    };
    cx.spawn(async (cx) => {
      if (!restore) {
        this.leaving.add(id);
        cx.notify();
        await this.sleep(MINIMIZE_FADE_MS, cx);
        this.leaving.delete(id);
      }
      local(!restore);
      cx.notify();
      if (!(await this.updateFlag(id, "minimized", !restore))) { local(restore); cx.notify(); }
    });
  }

  // Group header or chevron click: collapse or open. A peeked group opens for good.
  toggleGroupCollapse(gid, cx) {
    if (this.peeked === gid) { this.peeked = null; this.groupsCollapsed.delete(gid); }
    else this.toggleIn(this.groupsCollapsed, gid);
    // Ids of deleted groups are dropped on the way.
    const known = new Set(this.groups.map((g) => g.id));
    if (this.metaLoaded) this.groupsCollapsed = new Set([...this.groupsCollapsed].filter((id) => known.has(id)));
    localStorage.setItem("groups.collapsed", JSON.stringify([...this.groupsCollapsed]));
    cx.notify();
  }

  // A jump to a collapsed group's number: open it, and focus its first space. render() ends the peek
  // when the focus is outside the group.
  peekGroup(gid, cx) {
    this.peeked = gid;
    this.peekAt = Date.now();
    const first = this.tree.find((n) => groupOf(this.meta, this.tree, n.id) === gid);
    if (first) run("space.select", { id: first.id });
    cx.spawn(async (cx) => { await this.sleep(PEEK_GRACE_MS + 100, cx); cx.notify(); });
    cx.notify();
  }

  // The group's "+": a space on its machine, which joins the group when it appears.
  newSpaceIn(group, cx) {
    const machine = group.machine ?? null;
    if (group.id) this.pendingGroup = { machine, group: group.id, known: new Set(spaces().map((s) => s.id)), at: Date.now() };
    run("space.new", { machine: machine ?? "" });
    cx.notify();
  }

  // The first space never seen before on the pending machine takes its group (local meta first, so
  // ordering doesn't leave it behind while the doc write is on its way).
  assignPendingGroup(sp) {
    const p = this.pendingGroup;
    if (!p) return;
    if (Date.now() - p.at > PENDING_GROUP_MS) { this.pendingGroup = null; return; }
    // An agent dropped on the group asked for a space on its folder: only that one joins.
    const made = sp.find((s) => !p.known.has(s.id) && (s.machine ?? null) === p.machine
      && (!p.folder || s.folder === p.folder || place(s, panes()) === p.folder));
    if (!made) return;
    this.pendingGroup = null;
    this.setMeta(withGroup(this.meta, [made.id], p.group));
    this.updateMeta( (v) => withGroup(v, [made.id], p.group)).then((v) => this.setMeta(v))
      .catch((e) => this.warn(`group ${p.group} for ${made.id} failed: ${e.message ?? e}`));
  }

  // Group minimize, as toggleMinimized: fade the header and its spaces out, fold locally, write the
  // doc, roll back when it fails. Restoring needs no fade.
  toggleGroupMinimized(gid, cx) {
    const key = `group:${gid}`;
    if (this.leaving.has(key) || !this.groups.some((g) => g.id === gid)) return;
    const restore = this.groups.find((g) => g.id === gid).minimized;
    cx.spawn(async (cx) => {
      if (!restore) {
        this.leaving.add(key);
        cx.notify();
        await this.sleep(MINIMIZE_FADE_MS, cx);
        this.leaving.delete(key);
      }
      this.setMeta(withGroupMinimized(this.meta, gid, !restore));
      cx.notify();
      try { this.setMeta(await this.updateMeta( (v) => withGroupMinimized(v, gid, !restore))); }
      catch (e) {
        this.warn(`group minimize ${gid} failed: ${e.message ?? e}`);
        this.setMeta(withGroupMinimized(this.meta, gid, restore));
      }
      cx.notify();
    });
  }

  // ---- group menus, naming, moving ---------------------------------------------------

  // A group header's right-click: its menu (term-menu "group"); Ungrouped's offers New group only.
  groupMenu(n, cx) {
    cx?.stop_propagation();
    openOverlay({ mod: "term-menu", kind: "popup", width: 200, height: 200, props: { tab: "group", target: { id: n.group.id, machine: n.machine ?? null } } });
  }

  // The space menu's "Move to group ›" for `id` (term-menu "group-pick"); the move-space-to-group command too.
  groupPick(id) {
    openOverlay({ mod: "term-menu", kind: "popup", width: 220, height: 300, props: { tab: "group-pick", target: { id } } });
  }

  // The naming dialog (mods/group-name); it comes back as tree-sidebar.group-named:<json>. With `space`,
  // the new group takes that space's family.
  newGroup(machine, space = null) {
    openOverlay({ mod: "group-name", kind: "dialog", width: 360, height: 170, props: { mode: "new", machine: machine ?? null, ...(space ? { space } : {}) } });
  }

  renameGroup(gid) {
    const g = this.groups.find((x) => x.id === gid);
    if (g) openOverlay({ mod: "group-name", kind: "dialog", width: 360, height: 170, props: { mode: "rename", id: gid, machine: g.machine, name: g.name } });
  }

  // The dialog's answer: { mode: "new" | "rename", id?, machine, space?, name }.
  groupNamed(p, cx) {
    const name = String(p?.name ?? "").trim();
    if (!name) return;
    if (p.mode === "rename") { this.writeMeta((v) => withRenamedGroup(v, p.id, name), `rename group ${p.id}`, cx); return; }
    // The id is made once, so a replay of the doc update after a conflict makes the same group.
    const id = newGroupId();
    const family = p.space ? familyOf(this.tree, p.space) : [];
    this.writeMeta((v) => {
      const made = withNewGroup(v, { id, name, machine: p.machine ?? null });
      return family.length ? withFamilyGroup(made, family, id) : made;
    }, `new group ${name}`, cx);
  }

  // Deleting a group sends its spaces to Ungrouped; nothing is closed.
  deleteGroup(gid, cx) {
    this.writeMeta((v) => withoutGroup(v, gid), `delete group ${gid}`, cx);
  }

  // A space (with its whole family: root and worktrees) into group `gid` (null: Ungrouped), a group of
  // its own machine only. The meta changes here first, so ordering doesn't pull it back while the doc
  // write is on its way; ordered() then places it at the end of the group.
  moveSpaceToGroup(spaceId, gid, cx) {
    const sp = spaces().find((x) => x.id === spaceId);
    const g = gid ? this.groups.find((x) => x.id === gid) : null;
    if (!sp || (gid && (!g || (g.machine ?? null) !== (sp.machine ?? null)))) return;
    const family = familyOf(this.tree ?? [], spaceId);
    if ((groupOf(this.meta, this.tree ?? [], spaceId) ?? null) === (gid || null)) return;
    this.writeMeta((v) => withFamilyGroup(v, family, gid || null), `group ${gid || "none"} for ${spaceId}`, cx);
  }

  // A change to the meta doc: local first, then written; a failed write is logged (the next read of the doc puts things right).
  writeMeta(update, what, cx) {
    this.setMeta(update(this.meta));
    cx.notify();
    cx.spawn(async (cx) => {
      try { this.setMeta(await this.updateMeta( update)); }
      catch (e) { this.warn(`${what} failed: ${e.message ?? e}`); }
      cx.notify();
    });
  }

  // What dropping the dragged thing on group header `n` would do: "space" (a space of the header's
  // machine), "agent" (an agent's tab, this computer only, not on Ungrouped), else null.
  groupDrop(n) {
    const g = n.group;
    if (this.dragTab) {
      const from = spaces().find((x) => x.id === this.dragTab.space);
      return from && !from.machine && !n.machine && !g.ungrouped ? "agent" : null;
    }
    if (this.drag.from !== null) return this.spaceTargets(this.drag.from, this.headerHit(n)) ? "space" : null;
    return null;
  }

  // Dragging over group header `n`: it lights up when it would take the drop; the row or card the
  // drag came from stops showing its own drop mark.
  hoverGroup(n, cx) {
    if (this.drag.from !== null && !this.dragTab) { if (this.drag.hover(this.headerHit(n))) cx.notify(); return; }
    if (!this.dragTab) return;
    const next = this.groupDrop(n) ? n.id : null;
    if (this.groupOver !== next || this.tabOver !== null) {
      this.groupOver = next;
      this.tabOver = null; this.overSlot = null;
      cx.notify();
    }
  }

  // What a drag sees of group header `n` (drag.js hit).
  headerHit(n) {
    return { kind: "header", id: n.id, machine: n.machine ?? null, group: n.group.id ?? null };
  }

  // The press ended on group header `n`: a space (with its family) joins the group, an agent's tab goes to its space there.
  dropOnGroup(n, cx) {
    const kind = this.groupDrop(n);
    if (!kind) return;
    const d = this.dragTab;
    const released = kind === "space" ? this.drag.release(this.headerHit(n)) : null;
    if (kind !== "space") this.drag.cancel();
    this.groupOver = null;
    this.dragTab = null; this.tabOver = null; this.tabSlot = null; this.overSlot = null;
    if (kind === "space") { if (released?.target) this.moveSpaceToGroup(released.from, n.group.id, cx); }
    else this.dropAgentOnGroup(d, n.group.id, cx);
    cx.notify();
  }

  // An agent's tab dropped on group `gid`: into the group's space for the agent's folder, as its last
  // tab; without one, a space for that folder is made (space.new, not focused) and joins the group
  // through pendingGroup (matched by folder), then the tab moves in and the space's own shell tab goes.
  dropAgentOnGroup(d, gid, cx) {
    if (this.movingTab || this.movingWorktree || !this.metaLoaded) return;
    const ps = panes(), sp = spaces();
    const spaceById = new Map(sp.map((s) => [s.id, s]));
    const a = agents().find((x) => x.address === d.address);
    const key = a && spaceById.get(a.space) && !spaceById.get(a.space).machine ? agentWhere(a, ps, spaceById, this.fg) : null;
    const folder = key ? JSON.parse(key)[1] : null;
    if (!folder) { this.warn(`agent ${d.address} dropped on a group: its folder is unknown`); return; }
    const inGroup = sp.find((s) => !s.machine && place(s, ps, this.folders) === folder && groupOf(this.meta, this.tree, s.id) === gid);
    if (inGroup) {
      // Already its space: nothing to move.
      if (inGroup.id !== d.space) this.dropTab(d, inGroup.id, null, cx);
      return;
    }
    this.movingWorktree = true; // auto worktree moves wait
    const known = new Set(sp.map((s) => s.id));
    this.pendingGroup = { machine: null, group: gid, known, at: Date.now(), folder };
    run("space.new", { name: base(folder), folder, focus: false });
    cx.spawn(async (cx) => {
      try {
        if (!await this.until(cx, () => spaces().some((s) => !known.has(s.id) && (s.folder === folder || place(s, panes()) === folder)), PENDING_GROUP_MS)) throw new Error("its new space did not show up");
        const made = spaces().find((s) => !known.has(s.id) && (s.folder === folder || place(s, panes()) === folder));
        this.assignPendingGroup(spaces());
        this.moveTab(d.tab, made.id);
        for (const t of made.tabs ?? []) run("tab.close", { id: t.id });
      } catch (e) { this.warn(`space for ${d.address} in group ${gid}: ${e.message ?? e}`); }
      this.movingWorktree = false;
      cx.notify();
    });
  }

  // A per-space flag in the meta doc (skip, minimized), on or off.
  toggleFlag(id, flag, cx) {
    cx.spawn(async (cx) => {
      await this.updateFlag(id, flag);
      cx.notify();
    });
  }

  // Sets the flag (on: true/false), or flips it (on: undefined). True when the doc took it.
  async updateFlag(id, flag, on) {
    try {
      const next = await this.updateMeta( (v) => {
        const meta = v && typeof v === "object" && !Array.isArray(v) ? v : { v: 1, spaces: {} };
        meta.v ??= 1;
        meta.spaces = meta.spaces && typeof meta.spaces === "object" ? meta.spaces : {};
        const entry = { ...(meta.spaces[id] ?? {}) };
        if (on ?? !entry[flag]) entry[flag] = true; else delete entry[flag];
        if (Object.keys(entry).length) meta.spaces[id] = entry; else delete meta.spaces[id];
        return meta;
      });
      this.setMeta(next);
      return true;
    } catch (e) {
      this.warn(`toggle-${flag} failed: ${e.message ?? e}`);
      return false;
    }
  }

  // A space dropped on another. On the row's right side (`under`) it hangs under that space, as
  // its first child; else it takes the row's place, joining the row's nesting when the row is
  // nested, or leaving its own when dropped on a top-level row of another group. The meta changes
  // here first, so ordering doesn't pull the space back while the doc write is on its way.
  dropSpace(from, onto, under, cx) {
    const plan = planSpaceDrop({ tree: this.tree ?? [], ids: spaces().map((x) => x.id), from, onto, under });
    if (!plan) return;
    const nest = plan.nest;
    if (nest) {
      this.setMeta(withNesting(this.meta, from, nest.parent));
      cx.spawn(async (cx) => {
        try { this.setMeta(await this.updateMeta( (v) => withNesting(v, from, nest.parent))); }
        catch (e) { this.warn(`nesting ${from} under ${nest.parent || "the top"} failed: ${e.message ?? e}`); }
        cx.notify();
      });
    }
    if (plan.move !== null) run("space.move", { id: from, index: plan.move });
  }

  // Dragging over space `s`: which space it would land on, and whether on its right side (under).
  hoverSpace(s, e, cx) {
    if (this.drag.from === null) return;
    const hit = { kind: "row", id: s.id, x: e?.local_position?.x, width: e?.bounds?.width };
    if (this.drag.hover(hit)) cx.notify();
  }

  // The drop mark on space `s`: "nest" (under it), "above"/"below" (its place) or null.
  dropMark(s, fromIndex) {
    const mark = this.drag.mark(s.id);
    if (!mark) return null;
    if (mark === "nest") return dropNesting(this.tree ?? [], this.drag.from, s.id, true) ? "nest" : null;
    return fromIndex < spaces().findIndex((x) => x.id === s.id) ? "below" : "above";
  }

  // The tab dragged over another space, or dropped and on its way there: its agent rows show in
  // that space's card (and leave their own) before Herdr has moved anything.
  ghost() {
    if (this.moving) return this.moving;
    const d = this.dragTab;
    if (!d || !this.tabOver) return null;
    const agentsOf = (this.tree ?? []).find((n) => n.id === d.space)?.agents.filter((a) => a.tab === d.tab) ?? [];
    return agentsOf.length ? { tab: d.tab, from: d.space, to: this.tabOver, agents: agentsOf, dropped: false, slot: this.overSlot } : null;
  }

  // Each render: a new ghost starts with its rows closed and opens them a frame later, so the
  // height and opacity transitions run (one into the target card, one out of the source).
  armGhost(g, cx) {
    const key = g ? `${g.tab}>${g.to}` : null;
    if (key === this.ghostKey) return;
    this.ghostKey = key;
    this.ghostArmed = false;
    if (!g) return;
    // Heights as last measured in the source card, before the closing rows shrink them.
    this.ghostHeights = new Map(g.agents.map((a) => [a.address, this.flip.sizes.get(`agents:${g.from}\0${a.address}`) ?? 26]));
    cx.timer.after(20, (cx) => { if (this.ghostKey === key) { this.ghostArmed = true; cx.notify(); } });
  }

  // The nodes with the ghost applied: its rows marked leaving in their own space, and added
  // (marked arriving) at the end of the target's, which opens to show them.
  withGhost(nodes, g) {
    if (!g) return nodes;
    const addresses = new Set(g.agents.map((a) => a.address));
    return nodes.map((n) => {
      if (n.id === g.from && n.id !== g.to) return { ...n, agents: n.agents.map((a) => (addresses.has(a.address) ? { ...a, ghost: "out" } : a)) };
      if (n.id !== g.to) return n;
      const have = new Set(n.agents.map((a) => a.address));
      const add = g.agents.filter((a) => !have.has(a.address)).map((a) => ({ ...a, space: n.id, ghost: "in" }));
      if (!add.length) return n;
      // At the place the pointer chose (g.slot), else at the end.
      const list = [...n.agents, ...add];
      return { ...n, expanded: true, agents: g.slot ? reorderAgents(list, g.tab, g.slot.target, g.slot.after) : list };
    });
  }

  toggleExpanded(node, cx) {
    this.expanded = { ...this.expanded, [node.id]: !node.expanded };
    writeJson("tree.expanded", this.expanded);
    cx.notify();
  }

  startCommands(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const name = await nextCommand();
        try { this.command(name, cx); } catch (e) { this.warn(`command ${name}: ${e.message ?? e}`); }
      }
    });
  }

  // One key command ("space-3", "next-agent", ...) planned over the tree as last drawn.
  command(name, cx) {
    if (name === "toggle-mode") { this.toggleMode(cx); return; }
    if (name.startsWith("chat-menu:")) { this.chatMenuById(name.slice("chat-menu:".length), cx); return; }
    if (name.startsWith("fold-machine:")) { this.foldChatMachine(name.slice("fold-machine:".length), cx); return; }
    if (name === "new-chat") { this.newChatFocused(cx); return; }
    if (name.startsWith("chat-action:")) {
      let a = null;
      try { a = JSON.parse(name.slice("chat-action:".length)); } catch (e) { this.warn(`chat-action: ${e.message}`); }
      if (a) this.chatAction(a, cx);
      return;
    }
    // In Chats mode the numbers are the chats' (conversations.js index), not the spaces' agents.
    if (this.chatsMode() && /^agent-[0-9]$/.test(name)) {
      const terminal = terminalFor(this.chatBuilt?.index ?? new Map(), Number(name.slice(6)) || 10);
      if (terminal) this.focusAgent(terminal);
      return;
    }
    if (name.startsWith("toggle-minimize:")) { this.toggleMinimized(name.slice("toggle-minimize:".length), cx); return; }
    if (name.startsWith("toggle-group-minimize:")) { this.toggleGroupMinimized(name.slice("toggle-group-minimize:".length), cx); return; }
    if (name.startsWith("new-group:")) { this.newGroup(name.slice("new-group:".length) || null); return; }
    if (name.startsWith("new-group-for:")) {
      const id = name.slice("new-group-for:".length);
      this.newGroup(spaces().find((s) => s.id === id)?.machine ?? null, id);
      return;
    }
    if (name.startsWith("rename-group:")) { this.renameGroup(name.slice("rename-group:".length)); return; }
    if (name.startsWith("delete-group:")) { this.deleteGroup(name.slice("delete-group:".length), cx); return; }
    if (name.startsWith("move-to-group:")) {
      // <space id>:<group id>, the group empty for Ungrouped.
      const rest = name.slice("move-to-group:".length), at = rest.lastIndexOf(":");
      if (at > 0) this.moveSpaceToGroup(rest.slice(0, at), rest.slice(at + 1) || null, cx);
      return;
    }
    if (name.startsWith("group-named:")) {
      let p = null;
      try { p = JSON.parse(name.slice("group-named:".length)); } catch (e) { this.warn(`group-named: ${e.message}`); }
      if (p) this.groupNamed(p, cx);
      return;
    }
    if (name.startsWith("move-detected:")) { this.moveDetected(name.slice("move-detected:".length), cx); cx.notify(); return; }
    const cmd = parseCommand(name);
    if (!cmd) { this.warn(`unknown command "${name}"`); return; }
    for (const action of planCommand(cmd, { tree: this.tree, skip: this.numberSkip, jumpTree: this.numTree, meta: this.meta, chats: this.chatsMode() ? this.chatStepModel() : null })) {
      if (action.run) run(action.run[0], action.run[1]);
      else if (action.peekGroup) this.peekGroup(action.peekGroup, cx);
      else if ("newGroup" in action) this.newGroup(action.newGroup);
      else if (action.moveSpaceToGroup) this.groupPick(action.moveSpaceToGroup);
      else if (action.toggleGroupCollapse) this.toggleGroupCollapse(action.toggleGroupCollapse, cx);
      else if (action.toggleGroupMinimize) this.toggleGroupMinimized(action.toggleGroupMinimize, cx);
      else if (action.reveal) this.reveal = action.reveal;
      else if (action.toggleSkip) this.toggleSkip(action.toggleSkip, cx);
      else if (action.toggleMinimize) this.toggleMinimized(action.toggleMinimize, cx);
      // ACTIVITY HOOK: per-agent flags the activity rows read (expanded by default; history is a mode, not persisted).
      else if (action.toggleSubagents) this.toggleIn(this.hidden.subagents, action.toggleSubagents);
      else if (action.toggleHistory) this.toggleIn(this.hidden.history, action.toggleHistory);
    }
    cx.notify();
  }

  toggleIn(set, key) {
    set.has(key) ? set.delete(key) : set.add(key);
  }

  // ---- drawing ---------------------------------------------------------------------

  // The tree for what is shown now: spaces in the app's order (worktrees under their repo).
  buildTree(cfg, shownSpaces) {
    const ps = panes();
    const git = {};
    for (const s of shownSpaces) git[s.id] = this.git[where(s, ps, this.folders)] ?? null;
    const terms = terminals();
    const reviews = reviewsBySpace(ps, spaces(), new Map(terms.map((x) => [x.address, x.labels || {}])), focused()?.terminal ?? null);
    return buildTree({
      spaces: shownSpaces,
      agents: agents(),
      terminals: terms,
      reviews,
      git,
      expandedOverrides: this.expanded,
      mode: cfg.agent_children,
      compact: cfg.compact_tree,
      parents: this.parents,
    });
  }

  // Segment lines for one row (rows the tokens leave empty are dropped).
  lines(rows, ctx) {
    const warn = (m) => this.warn(m);
    return rows.map((r) => ctx.kind === "space" ? resolveSpaceRow(r, { ...ctx, warn }) : resolveAgentRow(r, { ...ctx, warn })).filter(Boolean);
  }

  // [element, key] pairs for the tree's rows of these nodes.
  drawNodes(nodes, ctx) {
    const { t, cfg, jumps, numbers } = ctx;
    const out = [];
    const spaceIndex = (id) => spaces().findIndex((s) => s.id === id);
    const fromIndex = this.drag.from === null ? -1 : spaceIndex(this.drag.from);
    const watched = watchedSpaces(watchedTerminals(), panes(), spaces());
    for (const row of flattenRows(nodes, cfg)) {
      if (row.kind === "gap") { out.push([gapRow(row), row.key]); continue; }
      if (row.kind === "space") {
        const s = row.node;
        const g = s.git;
        let lines = this.lines(cfg.space_rows, {
          kind: "space", name: s.name, jump: jumps.get(s.id) ?? null, branch: g?.branch ?? s.branch ?? null,
          git: g ? { ahead: g.ahead, behind: g.behind } : null, status: s.status, showStatus: cfg.show_space_status,
          focused: row.focused, suppressGit: false, showDefaultBranch: cfg.show_default_branch, links: spaceLinks(this.meta, s.id), labels: watched.has(s.id) ? { notify: NOTIFY_GLYPH } : {},
          glyphs: cfg.status_glyphs, colors: cfg.colors, theme: t,
        });
        if (!lines.length) lines = [[{ kind: "text", token: "name", text: s.name, frames: null, color: null, bold: false, dim: false, link: null }]];
        out.push([treeRow(row, {
          theme: t, cfg, lines, idPrefix: `space-${s.id}`, em: { mo: this.em, key: `space:${s.id}` },
          faded: this.drag.faded(s.id),
          drop: this.tabOver === s.id ? "nest" : this.dropMark(s, fromIndex),
          toggle: cfg.agent_children !== "off" && s.agents.length > 0 ? { expanded: s.expanded } : null,
          on: {
            down: (_e, cx) => { this.closeCards(cx); this.drag.press(s.id); this.dragTab = null; this.tabOver = null; },
            move: null,
            up: (_e, cx) => {
              if (this.dragTab) { this.releaseTab(s, cx); return; }
              const r = this.drag.release({ kind: "row", id: s.id });
              if (r?.target) this.dropSpace(r.from, s.id, r.target.nest, cx);
              else if (r?.click) run("space.select", { id: s.id });
              cx.notify();
            },
            menu: (_e, cx) => this.menu(s, cx),
            toggle: (_e, cx) => this.toggleExpanded(s, cx),
          },
        }).on_mouse_move((e, cx) => (this.dragTab ? this.hoverTab(s, cx, e) : this.hoverSpace(s, e, cx))), row.key]);
        continue;
      }
      const a = row.node;
      const space = nodes.find((n) => n.id === a.space);
      const lines = this.lines(cfg.agent_rows, {
        kind: "agent", tabName: a.tabName, tabPosition: a.tabIndex, agentNumber: numbers.get(a.address) ?? null,
        status: a.status, focused: a.focused, workspace: space?.name ?? "", title: a.title, paneName: a.paneName,
        app: a.app, labels: a.labels, links: agentLinks(a.labels), glyphs: cfg.status_glyphs, colors: cfg.colors, theme: t,
      });
      if (!lines.length) continue;
      // ACTIVITY HOOK: subagent and `$` shell rows under this agent (render/activity-rows.js), part of its row.
      let act = { trailing: [], extra: [] };
      if (this.activity) {
        const view = {
          expanded: !this.hidden.subagents.has(a.address), history: this.hidden.history.has(a.address),
          showAllSubagents: this.fold.subagents.has(a.address), showAllShells: this.fold.shells.has(a.address),
        };
        const focus = () => this.focusAgent(a.address);
        const mark = () => { this.runningDrawn = true; };
        act = activityRows({ row, agent: a, theme: t, cfg, snapshot: this.activity.snapshot(a.address), view, actions: this.activityActions, focus, mark });
      }
      out.push([treeRow(row, {
        theme: t, cfg, lines, idPrefix: `agent-${a.address}`, em: { mo: this.em, key: `agent:${a.address}` }, toggle: null, trailing: act.trailing, extra: act.extra,
        faded: this.tabOver !== null && this.dragTab?.tab === a.tab,
        drop: space && this.tabOver === space.id ? "nest" : null,
        on: {
          down: (_e, cx) => this.pressAgent(a, cx),
          up: (_e, cx) => { if (this.dragTab && space) this.releaseTab(space, cx); },
          click: () => this.focusAgent(a.address), menu: (_e, cx) => this.agentMenu(a, cx),
        },
      }).on_mouse_move((_e, cx) => { if (this.dragTab && space) this.hoverTab(space, cx); }), row.key]);
    }
    return out;
  }

  // The cards style: one element per space group (render/cards.js); its key list holds the
  // space, worktree and agent row keys, so reveal and scrolling find them.
  drawCards(nodes, { t, cfg, jumps, numbers, scope = "" }) {
    const programs = new Map(terminals().map((x) => [x.address, x.program ?? null]));
    const ps = panes();
    const spaceById = new Map(spaces().map((s) => [s.id, s]));
    // An agent hover card's facts; `hover` is the controller whose entrance it follows.
    const peekOf = (a, hover) => {
      const k = agentWhere(a, ps, spaceById, this.fg);
      const e = this.peeks.get(a.address);
      return { peek: e?.peek ?? null, loading: Boolean(e?.loading), expanded: this.peekOpen.has(a.address), armed: hover.armed, branch: (k && this.git[k]?.branch) || null, cwd: this.fg[a.address] || ps.find((p) => p.pane === a.pane)?.cwd || null, home: home(), copy,
        lineage: e?.lineage ?? null, terminals: terminals(), openLink: (transcript, cx) => { console.log(`fork: hover card link to ${transcript}`); this.closeCards(cx); run(`fork.open:${transcript}`); },
        link: hover === this.hover ? linkHooks : undefined };
    };
    // The lineage links of an agent hover card open a nested card (render/peek-card.js) on this.innerHover.
    // The agent running link `k`: its terminal by the transcript label (terminals() carry labels), with them.
    const runningOf = (k) => {
      const t = terminals().find((x) => String(x.labels?.["claude.transcript"] ?? "").endsWith(`/${k.id}.jsonl`));
      const a = t && agents().find((x) => x.address === t.address);
      return a ? { ...a, labels: { ...(t.labels ?? {}), ...(a.labels ?? {}) } } : null;
    };
    const linkHooks = {
      isOpen: (k) => String(this.hover.shown).startsWith("agent:") && this.innerHover.shown === `link:${k.id}`,
      of: (k) => {
        const a = runningOf(k);
        if (a) return { agent: a, info: { name: k.label, ...peekOf(a, this.innerHover), link: undefined, toggle: (cx) => { this.toggleIn(this.peekOpen, a.address); cx.notify(); } } };
        const address = `session:${k.id}`;
        const agent = { address, status: null, labels: {} };
        return { agent, info: { name: k.label, peek: k.peek ?? null, loading: false, notRunning: true, expanded: this.peekOpen.has(address), armed: this.innerHover.armed,
          branch: k.peek?.branch ?? null, cwd: k.peek?.cwd ?? null, home: home(), copy, lineage: null, terminals: terminals(), openLink: (transcript, cx) => { this.closeCards(cx); run(`fork.open:${transcript}`); },
          toggle: (cx) => { this.toggleIn(this.peekOpen, address); cx.notify(); } } };
      },
      hover: (k, part, hovered, cx) => {
        const a = runningOf(k);
        if (part === "row" && hovered && a) this.wantPeek(a, cx);
        this.innerHover.over(`link:${k.id}`, part, hovered, cx);
        // The nested card lies outside the outer one: being on it keeps the outer card open.
        const outer = this.hover.shown;
        if (part === "card" && String(outer).startsWith("agent:")) this.hover.over(outer, "side", hovered, cx);
      },
    };
    // A hover card's click-to-copy (branch, folder, name), with a toast saying what was copied.
    const copy = (text, cx) => { cx.write_to_clipboard(text); notify({ title: `Copied ${text}`, level: "success", timeout: 1500 }); };
    // A space's tabs with no agent in them (shells, editors, tools), for its hover card.
    const plainTabs = (n) => {
      const mine = new Set(n.agents.map((a) => a.pane));
      return (spaceById.get(n.id)?.tabs ?? []).map((tab) => ({ tab, panes: ps.filter((p) => p.tab === tab.id) }))
        .filter(({ panes }) => !panes.some((p) => p.status || p.program?.agent || mine.has(p.pane)))
        .map(({ tab, panes }) => ({ id: tab.id, index: tab.index, name: tab.named ? tab.name : null, active: tab.active, panes: panes.filter((p) => !p.minimized) }));
    };
    const spaceIndex = (id) => spaces().findIndex((s) => s.id === id);
    const fromIndex = this.drag.from === null ? -1 : spaceIndex(this.drag.from);
    const fresh = new Set(Array.isArray(shared(FRESH_KEY)) ? shared(FRESH_KEY) : []);
    const marks = freshMarks(terminals());
    this.clearFreshMarks(marks);
    const creating = this.ezJobs?.creating() ?? [];
    const g = this.ghost();
    nodes = this.withGhost(nodes, g);
    // A tab dragged within its space (or just dropped there): its rows in their new place.
    const slot = this.tabSlot ?? this.reordered;
    if (slot) nodes = nodes.map((n) => (n.id === slot.space ? { ...n, agents: reorderAgents(n.agents, slot.tab, slot.target, slot.after) } : n));
    const ctx = {
      ghost: g && { armed: this.ghostArmed, dropped: g.dropped, height: (address) => this.ghostHeights.get(address) ?? 26 },
      t, cfg, jumps, numbers, now: Date.now(), flip: this.flip, em: this.em,
      // ez background creates: is this space new (unseen), and which are still being made under a repo.
      fresh: (n) => isFreshCard(n, fresh, marks),
      creatingUnder: (n) => creating.filter((c) => c.repoPath === n.folder),
      programOf: (address) => programs.get(address) ?? null,
      prOf: (branch) => (branch ? this.prs.get(branch) ?? null : null),
      // An agent whose folder is on another branch than its space (another worktree or repo)
      // shows that branch's PR on its row: { branch, pr }, or null.
      agentPrOf: (a, space) => {
        if (a.review) return null;
        const k = agentWhere(a, ps, spaceById, this.fg);
        const branch = k ? agentPrBranch(this.git[k], space.git) : null;
        return branch ? { branch, pr: this.prs.get(branch) ?? null } : null;
      },
      watched: ((set) => (id) => set.has(id))(watchedSpaces(watchedTerminals(), panes(), spaces())),
      focusAgent: (address) => this.focusAgent(address),
      agentMenu: (a, cx) => this.agentMenu(a, cx),
      pressAgent: (a, cx) => this.pressAgent(a, cx),
      moveAgent: (a, e, cx) => this.hoverAgent(a, e, cx),
      // The tab being dragged (reordered in its space, or over another space): its rows outlined,
      // where they are drawn now (the rows arriving in the other space, not those leaving).
      liftedTab: this.dragTab && (this.tabSlot || this.tabOver) ? this.dragTab.tab : null,
      // The PR hover card (render/cards.js prBits, pr-card.js): the one hover controller, who works
      // on each branch, and the actions of a linked agent or space.
      prPeek: {
        hover: this.hover,
        branches: this.branchMap(),
        agents: agents(), spaces: spaces(), terminals: terminals(),
        focusAgent: (address, cx) => { this.closeCards(cx); run("agent.focus", { terminal: address }); },
        focusSpace: (id, cx) => { this.closeCards(cx); run("space.select", { id }); },
      },
      // The header +'s tooltip: what it runs (settings.json's on_new_space).
      newAgentTip: this.onNewSpace ? `New agent: ${this.onNewSpace}` : "New tab",
      // The space hover card (render/space-card.js), on the same controller as the agent card.
      spacePeek: {
        of: (n) => ({
          armed: this.hover.armed, home: home(), copy, tabs: plainTabs(n),
          parent: n.depth > 0 && n.parent ? spaceById.get(n.parent)?.name ?? null : null,
          selectTab: (id, cx) => { this.closeCards(cx); run("space.select", { id: n.id }); run("tab.select", { id }); },
        }),
        isOpen: (n) => this.hover.shown === `space:${n.id}`,
        hover: (n, part, hovered, cx) => this.hover.over(`space:${n.id}`, part, hovered, cx),
      },
      // The agent hover card (render/peek-card.js): its transcript's facts, read when the row is hovered.
      peek: {
        of: (a) => peekOf(a, this.hover),
        isOpen: (a) => this.hover.shown === `agent:${a.address}`,
        hover: (a, part, hovered, cx) => this.hoverPeek(a, part, hovered, cx),
        toggle: (a, cx) => { this.toggleIn(this.peekOpen, a.address); cx.notify(); },
      },
      draggedTab: this.tabOver !== null ? this.dragTab?.tab ?? null : null,
      activityOf: (a) => {
        if (!this.activity) return null;
        const view = {
          expanded: !this.hidden.subagents.has(a.address), history: this.hidden.history.has(a.address),
          showAllSubagents: this.fold.subagents.has(a.address), showAllShells: this.fold.shells.has(a.address),
        };
        const r = cardActivity(t, cfg, a, this.activity.snapshot(a.address), view, this.activityActions, () => this.focusAgent(a.address));
        if (r?.live) this.runningDrawn = true;
        return r;
      },
      handlers: (s) => {
        return {
          faded: this.drag.faded(s.id),
          drop: this.dropMark(s, fromIndex),
          tabDrop: this.tabOver === s.id,
          // An agent row's press (pressAgent) reaches the card too: it starts a tab drag, not a space drag.
          down: (_e, cx) => { this.closeCards(cx); if (this.dragTab) return; this.drag.press(s.id); },
          move: (e, cx) => (this.dragTab ? this.hoverTab(s, cx, e) : this.hoverSpace(s, e, cx)),
          up: (_e, cx) => {
            if (this.dragTab) { this.releaseTab(s, cx); return; }
            const r = this.drag.release({ kind: "row", id: s.id });
            if (r?.target) this.dropSpace(r.from, s.id, r.target.nest, cx);
            else if (r?.click) run("space.select", { id: s.id });
            cx.notify();
          },
          menu: (_e, cx) => this.menu(s, cx),
          toggle: (_e, cx) => this.toggleExpanded(s, cx),
          minimize: (_e, cx) => this.toggleMinimized(s.id, cx),
          newAgent: (_e, cx) => this.newAgent(s, cx),
        };
      },
      toggleMore: (key, cx) => { this.toggleIn(this.moreOpen, key); cx.notify(); },
      // The "+N more" hover card (render/more-card.js): open a hidden space, or restore it.
      moreCard: {
        hover: this.hover, select: (id) => run("space.select", { id }), restore: (id, cx) => this.toggleMinimized(id, cx),
        // Its agents' hover cards, on this.innerHover; only while a "+N more" card is open.
        peek: {
          of: (a) => peekOf(a, this.innerHover),
          isOpen: (a) => String(this.hover.shown).startsWith("more:") && this.innerHover.shown === `agent:${a.address}`,
          hover: (a, part, hovered, cx) => {
            if (part === "row" && hovered) this.wantPeek(a, cx);
            this.innerHover.over(`agent:${a.address}`, part, hovered, cx);
            const more = this.hover.shown;
            if (part === "card" && String(more).startsWith("more:")) this.hover.over(more, "side", hovered, cx);
          },
          toggle: (a, cx) => { this.toggleIn(this.peekOpen, a.address); cx.notify(); },
          close: () => this.innerHover.close(),
        },
      },
      // Fading: out while minimizing, in for one drawn for the first time (render() arms it a frame later).
      shownOpacity: (id) => (this.leaving.has(id) || this.entering.has(id) ? 0 : 1),
    };
    // All the cards in one slide list, in drawn order, indented by depth: a card moved into or out
    // of a nesting slides there too, not only one moved within its list.
    // Minimized spaces fold into a "+N more" row ending their sibling list.
    nodes = foldMinimized(nodes, this.minimized, this.moreOpen, scope);
    for (const n of nodes) {
      this.nowDrawn.add(n.id);
      if (this.drawnCards && !this.drawnCards.has(n.id)) this.entering.add(n.id);
    }
    const groups = cardGroups(nodes);
    ctx.cardsKey = `cards:${nodes[0]?.machine ?? ""}${scope}`;
    this.flip.list(ctx.cardsKey, nodes.map((n) => n.id), CARD_GAP, new Map(nodes.map((n) => [n.id, n.depth * CARD_INDENT])));
    return groups.map((g) => {
      const keys = [g.main, ...g.worktrees].filter((n) => !n.more).flatMap((n) => [`space:${n.id}`, ...(n.expanded ? n.agents.map((a) => `agent:${a.address}`) : [])]);
      return [div().id(`cards-group-${g.main.id}`).pb(CARD_GAP).min_w(0).bg(t.chrome).child(cardGroup(g, ctx)), keys];
    });
  }

  // The rows, under a header per machine once one isn't this computer. Returns [element, rowKey|null] pairs.
  grouped(t, collapsed, cfg) {
    const rows = this.ordered(cfg.compact_tree);
    const shownSpaces = rows.map((r) => r.w);
    const tree = this.buildTree(cfg, shownSpaces);
    // The peek ends once the focused space is outside the peeked group.
    const here = this.peeked && tree.find((n) => n.active);
    if (here && Date.now() - this.peekAt > PEEK_GRACE_MS && groupOf(this.meta, tree, here.id) !== this.peeked) this.peeked = null;
    this.tree = tree;
    // Group headers go in per machine, collapsed groups drop their spaces, minimized groups fold into
    // a "+N more groups" row: space numbers count over what is left.
    const headed = withGroupHeaders(tree, this.meta, { collapsed: this.groupsCollapsed, peeked: this.peeked });
    const shown = foldMinimizedGroups(headed);
    this.numTree = shown;
    const inView = new Set(shown.map((n) => n.id));
    // A minimized space, and what it hides, gives up its number and its agents' numbers; so does a space hidden by its group.
    this.numberSkip = new Set([...this.skip, ...minimizedIds(tree, this.minimized), ...tree.filter((n) => !inView.has(n.id)).map((n) => n.id)]);
    const jumps = jumpNumbers(shown, this.numberSkip);
    const numbers = agentLabels(tree, this.numberSkip);
    const drawRun = (nodes, scope = "") => (collapsed
      ? nodes.map((n) => [this.compact(n, jumps, t), `space:${n.id}`])
      : cfg.style === "cards"
        ? this.drawCards(nodes, { t, cfg, jumps, numbers, scope })
        : this.drawNodes(nodes, { t, cfg, jumps, numbers }));
    // With groups: the header of each, then its run of spaces drawn as without; a leaving group fades.
    const drawNodes = (nodes) => {
      if (!nodes.some((n) => n.group || n.moreGroups)) return drawRun(nodes);
      const out = [];
      let batch = [], scope = "", leaving = false;
      const fade = (pairs, i) => pairs.map(([el, key], k) => [collapsed ? el : div().id(`group-fade-${i}-${k}`).min_w(0).opacity(leaving ? 0 : 1).transition("opacity", { duration: 140, easing: "ease-out" }).child(el), key]);
      const flush = () => { if (batch.length) out.push(...fade(drawRun(batch, scope), scope)); batch = []; };
      for (const n of nodes) {
        if (n.group) {
          flush();
          scope = `:${n.id}`;
          leaving = this.leaving.has(n.id);
          out.push(...fade([[this.groupHeader(t, cfg, n, jumps, collapsed), n.id]], n.id));
        } else if (n.moreGroups) {
          flush();
          out.push([collapsed ? this.groupsMoreCell(n, t) : groupsMoreRow(t, cfg, n, {
            hover: this.hover, restore: (id, cx) => this.toggleGroupMinimized(id, cx), closeCard: () => this.hover.close(),
          }), n.id]);
        } else batch.push(n);
      }
      flush();
      return out;
    };
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    const remote = [...new Set([...tree.map(n => n.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    if (!remote.length) {
      if (loading(null) && !tree.length) return [[loadingRow(null), null]];
      return drawNodes(shown);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = shown.filter((n) => (n.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().font_weight(400).italic().text_color(cfg.colors.space_title || t.foreground).child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .tooltip(`New space on ${m ?? "this computer"}…`)
            .on_click((_e, cx) => { cx.stop_propagation(); newSpaceDialog(m); }).child("+")))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        // The rail's small + stays a plain space.new; the full row opens the New space dialog.
        .on_click(() => (collapsed ? run("space.new", { machine: m ?? "" }) : newSpaceDialog(m)))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { return [[head, null]]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [[cell(head), null], ...guidance.map((g) => [g, null]), ...(folded ? [] : mine.length ? drawNodes(mine) : [[loading(m) ? loadingRow(m) : cell(empty), null]])];
      return items;
    });
  }

  // A group's header: the full row, or a cell of the rail (its number when collapsed, else its initial).
  groupHeader(t, cfg, n, jumps, collapsed) {
    const g = n.group;
    const toggle = (cx) => this.toggleGroupCollapse(g.id ?? n.id, cx);
    const open = !g.collapsed || g.peeked;
    // Ungrouped has no collapse state of its own: its header only labels.
    const click = g.ungrouped ? () => {} : toggle;
    // A dragged space or agent lights the header when it would take the drop.
    const drag = {
      lit: (this.groupOver === n.id && Boolean(this.groupDrop(n))) || this.drag.lit(n.id),
      move: (_e, cx) => this.hoverGroup(n, cx),
      leave: (cx) => { if (this.groupOver === n.id) { this.groupOver = null; cx.notify(); } if (this.drag.leave("header", n.id)) cx.notify(); },
      up: (_e, cx) => this.dropOnGroup(n, cx),
      menu: (cx) => this.groupMenu(n, cx),
    };
    if (collapsed) {
      return railCell(h_flex().id(`group-${n.id}`).w(RAIL_CELL).h(22).mt(4).rounded(6).justify_center().items_center()
        .text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip(`${g.name}${open ? "" : " · collapsed"}`)
        .on_click((_e, cx) => click(cx))
        .on_mouse_move(drag.move).on_hover((h, cx) => { if (!h) drag.leave(cx); }).on_mouse_up("left", drag.up).on_mouse_down("right", (_e, cx) => drag.menu(cx))
        .when(drag.lit, (el) => el.bg(alpha(t.accent || t.foreground, 0.28)))
        .child(jumps.get(n.id) ?? initial(g.name)));
    }
    return groupHeader(t, cfg, n, {
      number: jumps.get(n.id) ?? null, toggle: click, color: cfg.colors.space_title, ...drag,
      add: (cx) => this.newSpaceIn({ id: g.id, machine: n.machine }, cx),
    });
  }

  // The rail's stand-in for the "+N more groups" row.
  groupsMoreCell(n, t) {
    const names = n.moreGroups.groups.map((g) => g.name).join(", ");
    return railCell(h_flex().id(`group-more-${n.moreGroups.key}`).w(RAIL_CELL).h(22).rounded(6).justify_center().items_center()
      .text_size(10).text_color(t.dim).tooltip(`${n.moreGroups.count} minimized groups: ${names}`).child(`+${n.moreGroups.count}`));
  }

  compact(n, jumps, t) {
    return railCell(h_flex()
      .id(`space-${n.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(n.active, (el) => el.bg(t.selected))
      .when(!n.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: n.id }))
      .child(div().text_color(n.active ? t.foreground : t.muted).child(jumps.get(n.id) ?? String(n.position)))
      .child(div().absolute().right(5).text_color(tone(t, n.status ?? "unknown")).child(glyph(n.status ?? "unknown"))));
  }

  // An open hover card draws over the panes, but a web pane's page draws above everything the
  // app draws: while one is open, web panes show a still of their page instead.
  coverWebs(open) {
    if (open === Boolean(this.webCovered)) return;
    this.webCovered = open;
    herdr.setWebCovered?.(open);
  }

  render(cx) {
    this.coverWebs(Boolean(this.hover.shown || this.innerHover?.shown));
    const t = theme();
    const cfg = this.config(t);
    this.publishStatusLook(t, cfg);
    // A space made by an ez background create stops being "new" once it's shown.
    const fresh = Array.isArray(shared(FRESH_KEY)) ? shared(FRESH_KEY) : [];
    const left = fresh.length ? seenFolder(fresh, spaces().find((s) => s.active)?.folder) : null;
    if (left) setShared(FRESH_KEY, left);
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    // Forget expand flags of spaces that are gone.
    const stale = Object.keys(this.expanded).filter((id) => !ids.has(id));
    if (stale.length && sp.length) {
      this.expanded = Object.fromEntries(Object.entries(this.expanded).filter(([id]) => ids.has(id)));
      writeJson("tree.expanded", this.expanded);
    }
    if (this.activity) { this.runningDrawn = false; this.syncActivity(); }
    this.armGhost(cfg.style === "cards" && !collapsed ? this.ghost() : null, cx);
    this.nowDrawn = new Set();
    this.entering = new Set();
    this.em = motion();
    this.syncMode();
    const chats = this.chatsMode() && !collapsed;
    if (!this.chatsMode()) this.publishCardStrip(null);
    const pairs = chats ? this.groupedChats(t, cfg, cx) : this.grouped(t, collapsed, cfg);
    // Cards drawn for the first time were drawn see-through: a frame later they fade in.
    this.drawnCards = this.nowDrawn.size ? this.nowDrawn : null;
    if (this.entering.size) cx.spawn(async (cx) => { await this.sleep(30, cx); this.entering = new Set(); cx.notify(); });
    if (this.activity && this.runningDrawn && !this.clockWanted) { this.clockWanted = true; this.clockWake?.(); }
    const list = pairs.map((p) => p[0]);
    this.rowIndex = new Map();
    pairs.forEach(([, key], i) => { for (const k of [].concat(key ?? [])) this.rowIndex.set(k, i); });
    publish("sidebar", [...this.rowIndex.keys()].filter((k) => /^(space|agent):/.test(k)));

    // The built-in agent.next / agent.select follow the numbers drawn here (a skipped space's
    // agents have none).
    // (Chats mode sets it from its own list: groupedChats.)
    if (!chats) {
      const order = this.tree.flatMap((s) => (s.expanded && !this.numberSkip.has(s.id) ? s.agents.map((a) => a.address) : []));
      const orderKey = order.join("\n");
      if (orderKey !== this.orderKey) {
        this.orderKey = orderKey;
        setAgentOrder(order);
      }
    }

    // Bring the focused agent (else the active space; in Chats mode the focused chat) into view when it, or its place in
    // the list, changes; a row already in view stays put. A key command can ask for a row too.
    const focusedAgent = chats ? null : this.tree.flatMap((s) => (s.expanded ? s.agents : [])).find((a) => a.focused);
    const focus = chats ? focused()?.terminal : null;
    // A chat on two terminals is found by either; one with no row drawn (folded, behind "show more") has no place to go to.
    const focusedChat = focus ? [...this.chatWorld.rows.values()].find((r) => r.terminal === focus || r.terminals?.includes(focus)) : null;
    const activeKey = chats ? (focusedChat ? `chat:${focusedChat.id}` : null) : focusedAgent ? `agent:${focusedAgent.address}` : (this.tree.find((s) => s.active) ? `space:${this.tree.find((s) => s.active).id}` : null);
    const want = this.reveal ?? activeKey;
    const at = want ? (this.rowIndex.get(want) ?? -1) : -1;
    if (want !== this.revealed || at !== this.revealedAt || this.reveal) {
      this.revealed = want;
      this.revealedAt = at;
      this.reveal = null;
      if (at >= 0) this.scroll.scroll_to_item(at);
    }
    this.flip.run(cx);
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      // The full sidebar's + is in the header (sidebar-header); the rail keeps its own.
      .when(collapsed, el => el.child(h_flex().h(22).flex_none().items_center().justify_center().text_size(11).text_color(t.dim)
        .child(div().id("space-new").size(20).flex_none().flex().items_center().justify_center().rounded(5).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(12)))))
      // Named: an unnamed scroll list is numbered by draw order, so a card opening or closing renamed it,
      // every row in it lost its state, and a press that closed a card never became a click.
      .child(v_flex().id("tree-sidebar-list").flex_1().min_h(0).pl(collapsed ? 0 : 8).pr(collapsed ? 0 : 16).pb(14).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the focused row out.
        .on_size_change((_size, cx) => { const i = this.rowIndex.get(this.revealed); if (i !== undefined) { this.scroll.scroll_to_item(i); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.drag.cancel(); this.chatDrag.cancel(); this.groupOver = null; this.dragTab = null; this.tabOver = null; this.tabSlot = null; this.overSlot = null; cx.notify(); })
        // A tab drag released outside the list (no release reaches it): drop the drag on the next move.
        .on_window_mouse_move((e, cx) => { if (this.chatDrag.from !== null && e.pressed_button !== "left") { this.chatDrag.cancel(); cx.notify(); } if (this.dragTab && e.pressed_button !== "left") { this.dragLog("released outside the list: drag cancelled"); this.dragTab = null; this.tabOver = null; this.tabSlot = null; this.overSlot = null; cx.notify(); } })
        .children(list));
  }
}

Object.assign(TreeSidebar.prototype, chatMethods);
