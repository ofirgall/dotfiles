// The "New space" dialog (the sidebar's top +, each machine's + and its "New space there" row):
// what to run (tiles), where (project cards from ez, open and recent spaces, a search, Browse…),
// optionally a new branch, a first message, a name and the machine. Opening it and clicking
// Create gives what a bare space.new gives. ez is the data backend (`ez repo list --json`, …),
// as fr is for resume; without ez the dialog still makes plain spaces. Every decision is in
// model.js (`plan`); this draws and runs.
// Props (all optional): machine ("": this computer; absent: the shown space's), and choices to
// start from: folder (chosen, first card), tile (a tile key: "default", "terminal", an agent's),
// text (the search), branch (switch on, with that name), task, name, tab, background, and
// create: true to make it at once with those choices, as the worktree dialog does with a branch.
// mode: "chat" (tree-sidebar's New chat): titled "New chat", the message first and focused, agent tiles
// only, and Create puts the agent in a new tab of the open space for the folder (a new space when none is
// open; the branch switch still makes a worktree and its space). Start it with folder and machine.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, ScrollHandle, Scrollbar } from "gpui-base";
import {
  run, exec, home, appHome, theme, props, closeOverlay, openOverlay, spaces, panes, focused, machines, layout,
  knownAgents, pickFolder, readTextFile, notify, shared, setShared, checking,
} from "herdr";
import {
  repoArgs, workspaceArgs, branchArgs, touchArgs, parseRepos, parseWorkspace, parseBranches, parseError, ezError, madePath, basename,
} from "./agent-model/ez.js";
import {
  mergeProjects, workspaceCards, rank, tiles, agentTiles, keepTile, branchError, suggestBranch, spaceAt, plan, typedPath, tilde, inside, moveCard,
} from "./agent-model/new-space.js";
import { makeTools } from "./agent-model/tools.js";

// ez and its version, found per machine (agent-model/tools.js): PATH, then that machine's ~/.cargo/bin.
const tools = makeTools({ exec, home: (on) => (on ? undefined : home()) });

const W = "mods/workspace-chrome";
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
// The agents each machine last reported, shared with the tab bar's + menu (new-menu).
const KNOWN = "new-menu.agents";
const CARD = 54;
const GAP = 8;

// Per machine ("" here): what ez and the machine last answered, so a reopened dialog is full at once.
const cache = {};
const memo = (m) => (cache[m ?? ""] ??= { repos: null, ez: null, ezHint: null, home: null, workspace: null, branches: {}, git: {}, dirs: {} });

// #rrggbb[aa] at `a` times its own opacity.
function alpha(color, a) {
  if (typeof color !== "string" || !/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(color)) return color;
  const own = color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1;
  return color.slice(0, 7) + Math.round(Math.max(0, Math.min(1, own * a)) * 255).toString(16).padStart(2, "0");
}

// tree-sidebar's colors (its layout props), so selections and the primary button use the sidebar's blues.
function sidebarColors() {
  let found = null;
  const walk = (n) => {
    if (found || !n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.content?.mod === "tree-sidebar") found = n.content.props?.colors ?? {};
    for (const v of Object.values(n)) walk(v);
  };
  walk(layout());
  return found ?? {};
}

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s, all) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return all.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}

export default class NewSpace extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.overlay = p.overlay ?? null;
    this.chat = p.mode === "chat";
    this.machine = p.machine === undefined ? (spaces().find((s) => s.active)?.machine ?? null) : p.machine || null;
    this.onNewSpace = "";
    this.shell = "zsh";
    this.tileKey = null;
    this.agentsFailed = false;
    this.text = "";
    this.picked = [];
    this.sel = null; // the selected card's path; null: the first
    this.branchOn = false;
    this.more = false;
    this.background = false;
    this.busy = null; // what Create is doing, while it does
    this.error = "";
    this.recent = [];
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.search = InputState.new({ placeholder: "Search projects, or paste a folder" });
    this.search.on("change", (_e, cx) => {
      this.text = this.search.value();
      this.sel = null;
      this.error = "";
      this.scroll.scroll_to_item(0);
      this.onType(cx);
      cx.notify();
    });
    this.search.on("submit", (_e, cx) => this.create(cx));
    this.branch = InputState.new({ placeholder: "new-branch-name" });
    this.branch.on("change", (_e, cx) => { this.error = ""; cx.notify(); });
    this.branch.on("submit", (_e, cx) => this.create(cx));
    this.task = TextareaState.new({ placeholder: this.chat ? "What should it do?" : "What should it do? (optional)", rows: this.chat ? 3 : 2 });
    this.task.on("change", (_e, cx) => { this.error = ""; cx.notify(); });
    if (this.chat) this.task.on("submit", (_e, cx) => this.create(cx));
    this.taskFocused = false;
    this.task.on("focus", () => { this.taskFocused = true; });
    this.task.on("blur", () => { this.taskFocused = false; });
    this.name = InputState.new({ placeholder: "" });
    this.name.on("submit", (_e, cx) => this.create(cx));
    this.tab = InputState.new({ placeholder: "First tab's name (optional)" });
    this.tab.on("submit", (_e, cx) => this.create(cx));
    const first = this.chat ? this.task : this.search; // chat mode starts in the message box
    first.focus();
    this.handle.focus();
    cx.timer.after(150, () => first.focus());
    const pre = props() ?? {};
    if (typeof pre.folder === "string" && pre.folder.startsWith("/")) {
      const path = pre.folder.length > 1 ? pre.folder.replace(/\/+$/, "") : pre.folder;
      this.picked = [{ path, name: basename(path), branch: null, repo: null, is_git: null, default_branch: null, tags: ["chosen"] }];
      this.sel = path;
    }
    if (typeof pre.tile === "string") this.tileKey = pre.tile;
    if (typeof pre.text === "string" && pre.text) { this.search.set_value(pre.text); this.text = pre.text; }
    if (typeof pre.branch === "string" && pre.branch) { this.branchOn = true; this.branch.set_value(pre.branch); }
    if (typeof pre.task === "string") this.task.set_value(pre.task);
    if (typeof pre.name === "string") { this.name.set_value(pre.name); this.more = true; }
    if (typeof pre.tab === "string") { this.tab.set_value(pre.tab); this.more = true; }
    if (pre.background === true) { this.background = true; this.more = true; }
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        this.onNewSpace = String(JSON.parse((await readTextFile(`${appHome()}/settings.json`)) ?? "{}").on_new_space ?? "").trim();
      } catch {}
      this.shell = (await exec("sh", ["-c", 'printf %s "$SHELL"']).catch(() => null))?.stdout?.trim() || "zsh";
      try {
        this.recent = JSON.parse((await readTextFile(`${appHome()}/view.json`)) ?? "{}").recent ?? [];
      } catch {}
      cx.notify();
    });
    this.load(cx);
    if (this.text) this.onType(cx);
    if (pre.create === true) {
      this.pending = true;
      cx.timer.after(10000, (cx) => { if (this.pending) { this.pending = false; this.create(cx); } });
    }
  }

  // props.create: Create once what the choices need has answered (ez, the agents, git and the
  // branches for a branch). Called as each of those lands.
  settle(cx) {
    if (!this.pending) return;
    if (this.m.repos === null || !this.agentsLoaded) return;
    if (this.branchOn) {
      const list = this.shown();
      const git = this.gitOf(list[this.at(list)], cx);
      if (git === undefined) return;
      if (git && this.m.ez && (this.branchesOf(git.main, cx), this.m.branches[git.main] == null)) return;
    }
    this.pending = false;
    this.create(cx);
  }

  // ---- data

  get m() { return memo(this.machine); }

  // ez as agent-model/tools.js finds it on the machine (PATH, then ~/.cargo/bin there, minimum version).
  // `missing`: no usable ez there (not installed, too old or broken); `err` is then the install hint.
  async ez(args, { cwd, timeout = 20000, vars = [] } = {}) {
    const on = this.machine;
    const opts = { on, timeout, ...(cwd ? { cwd } : {}) };
    const found = await tools.get("ez", on);
    if (found.state !== "available") return { ok: false, missing: true, out: "", err: found.hint ?? "ez is not available here." };
    let r = null;
    try { r = await exec("env", [...vars, found.path, "--no-color", ...args], opts); } catch {}
    if (!r || r.code === 127) {
      tools.invalidate("ez", on);
      return { ok: false, missing: true, out: "", err: "ez could not be started." };
    }
    return { ok: r.code === 0, missing: false, out: (r.stdout ?? "").trim(), err: (r.stderr || r.stdout || "").trim() };
  }

  // The machine's home, its agents and its ez projects; each lands when it answers.
  load(cx) {
    const machine = this.machine;
    const m = this.m;
    const where = machine ?? "";
    if (!this.agentList) this.agentList = shared(KNOWN)?.[where] ?? [];
    this.agentsFailed = false;
    cx.spawn(async (cx) => {
      if (machine && !m.home) {
        const r = await exec("sh", ["-c", 'printf %s "$HOME"'], { on: machine }).catch(() => null);
        if (r?.code === 0 && r.stdout.trim()) m.home = r.stdout.trim();
      } else if (!machine) m.home = home();
      if (this.machine === machine) cx.notify();
      let r = await this.ez(repoArgs(true));
      // An ez before `--sort`: its own order.
      if (!r.ok && !r.missing) r = await this.ez(repoArgs(false));
      m.ezHint = r.missing ? r.err : null;
      // The parser answers [] plus an error for output it cannot read; an unreadable answer means no ez here.
      const parsed = r.ok ? parseRepos(r.out) : null;
      const repos = parsed && parseError(parsed) === null ? parsed : null;
      m.ez = !!repos;
      m.repos = repos ?? [];
      if (this.machine === machine) { cx.notify(); this.settle(cx); }
    });
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on: machine });
        setShared(KNOWN, { ...(shared(KNOWN) ?? {}), [where]: list });
        if (this.machine === machine) this.agentList = list;
      } catch { if (this.machine === machine) this.agentsFailed = true; }
      if (this.machine === machine) { this.agentsLoaded = true; cx.notify(); this.settle(cx); }
    });
  }

  // The first keystroke asks ez for the projects under its workspace roots, once per machine; a
  // typed path is checked for a folder.
  onType(cx) {
    const m = this.m;
    const machine = this.machine;
    if (m.workspace === null && m.ez) {
      m.workspace = [];
      cx.spawn(async (cx) => {
        const r = await this.ez(workspaceArgs());
        m.workspace = (r.ok && parseWorkspace(r.out)) || [];
        if (this.machine === machine) cx.notify();
      });
    }
    const path = typedPath(this.text, m.home);
    if (path && m.dirs[path] === undefined) {
      m.dirs[path] = null;
      cx.spawn(async (cx) => {
        const r = await exec("test", ["-d", path], { on: machine }).catch(() => null);
        m.dirs[path] = r?.code === 0;
        if (this.machine === machine) cx.notify();
      });
    }
  }

  // The git repo a card is in: { main, top } (main: the main checkout), null outside git,
  // undefined while looking.
  gitOf(card, cx) {
    if (!card) return null;
    const m = this.m;
    if (card.repo && card.is_git) return { main: card.path, top: card.path };
    if (card.is_git === false) return null;
    if (m.git[card.path] !== undefined) return m.git[card.path];
    m.git[card.path] = undefined;
    if (cx && !checking() && !this.gitAsked?.has(card.path)) {
      (this.gitAsked ??= new Set()).add(card.path);
      const machine = this.machine;
      cx.spawn(async (cx) => {
        const r = await exec("git", ["rev-parse", "--show-toplevel", "--path-format=absolute", "--git-common-dir"], { cwd: card.path, on: machine }).catch(() => null);
        const [top, common] = r?.code === 0 ? r.stdout.trim().split("\n") : [];
        const main = common ? (common.endsWith("/.git") ? common.slice(0, -5) : common) : null;
        m.git[card.path] = top && main ? { top, main } : null;
        if (this.machine === machine) { cx.notify(); this.settle(cx); }
      });
    }
    return undefined;
  }

  // The repo's branches from `ez repo branches --json` (newer ez), once per repo; [] otherwise.
  branchesOf(main, cx) {
    const m = this.m;
    if (!main) return [];
    if (m.branches[main] !== undefined) return m.branches[main] ?? [];
    if (m.ez === null || !cx || checking()) return []; // asked once ez has answered
    if (!m.ez) return (m.branches[main] = []);
    m.branches[main] = null;
    {
      const machine = this.machine;
      cx.spawn(async (cx) => {
        const r = await this.ez(branchArgs(main));
        m.branches[main] = (r.ok && parseBranches(r.out)) || [];
        if (!this.branch.value() && this.machine === machine) this.branch.set_value(suggestBranch(new Date(), m.branches[main].map((b) => b.name)));
        if (this.machine === machine) { cx.notify(); this.settle(cx); }
      });
    }
    return [];
  }

  // Folders of this machine's open spaces, with their ids.
  places() {
    const all = panes();
    return spaces().filter((s) => (s.machine ?? null) === this.machine).map((s) => ({ id: s.id, path: place(s, all) })).filter((x) => x.path);
  }

  focusedCwd() {
    const f = focused();
    const s = f && spaces().find((x) => x.id === f.space);
    return f?.cwd && (s?.machine ?? null) === this.machine ? f.cwd : (this.m.home ?? (this.machine ? null : home()));
  }

  tileList() {
    const all = tiles(this.onNewSpace, this.agentList ?? [], this.machine, this.shell);
    return this.chat ? agentTiles(all) : all;
  }

  // The open spaces on this machine for plan()'s chat mode: { id, folder, machine }.
  chatSpaces() {
    return this.places().map((x) => ({ id: x.id, folder: x.path, machine: this.machine }));
  }

  // Where Create will put the chat: "New tab in <space>" or "New space" (a branch always makes a space).
  openHint(card, tile) {
    if (!card || !tile) return "";
    const p = plan({ tile, folder: card.path, machine: this.machine, branch: null }, { chat: true, spaces: this.chatSpaces() });
    if (this.branchOn || p.kind !== "tab") return "Opens as: New space";
    const name = spaces().find((x) => x.id === p.space)?.name;
    return `Opens as: New tab in ${name || "the open space"}`;
  }

  tile() {
    const list = this.tileList();
    return list.find((t) => t.key === keepTile(list, this.tileKey)) ?? list[0];
  }

  // The cards shown now: a typed folder, picked folders, then the ranked projects.
  shown() {
    const m = this.m;
    const h = m.home ?? "";
    const recent = this.recent.filter((r) => (r.machine ?? null) === this.machine).map((r) => r.folder);
    let list = mergeProjects({ focusedCwd: this.focusedCwd(), spaces: this.places().map((x) => x.path), recent, repos: m.repos ?? [], home: h });
    if (this.text.trim() && m.workspace?.length) {
      const have = new Set(list.map((c) => c.path));
      list = [...list, ...workspaceCards(m.workspace, h).filter((c) => !have.has(c.path))];
    }
    const typed = typedPath(this.text, h);
    const head = [];
    if (typed && m.dirs[typed]) head.push(list.find((c) => c.path === typed) ?? { path: typed, name: basename(typed), branch: null, repo: null, is_git: null, default_branch: null, tags: ["use this folder"] });
    for (const c of this.picked) if (!head.some((x) => x.path === c.path)) head.push(list.find((x) => x.path === c.path) ?? c);
    const skip = new Set(head.map((c) => c.path));
    return [...head, ...rank(list.filter((c) => !skip.has(c.path)), typed ? "" : this.text, h)];
  }

  at(list) {
    const i = list.findIndex((c) => c.path === this.sel);
    return i < 0 ? 0 : i;
  }

  // ---- actions

  dismiss() {
    if (this.overlay) closeOverlay(this.overlay);
  }

  setMachine(machine, cx) {
    if (this.busy || machine === this.machine) return;
    this.machine = machine;
    this.agentList = null;
    this.agentsLoaded = false;
    this.sel = null;
    this.picked = [];
    this.branchOn = false;
    this.error = "";
    this.load(cx);
    cx.notify();
  }

  select(card, cx) {
    if (this.busy) return;
    if (card.path !== this.sel) this.branch.set_value("");
    this.sel = card.path;
    this.error = "";
    cx.notify();
  }

  move(by, cx) {
    const list = this.shown();
    const i = moveCard(this.at(list), by, list.length);
    this.sel = list[i]?.path ?? null;
    this.scroll.scroll_to_item(Math.floor(i / 2));
    cx.notify();
  }

  cycleTile(by, cx) {
    const list = this.tileList();
    const i = list.findIndex((t) => t.key === this.tile()?.key);
    this.tileKey = list[(i + by + list.length) % list.length]?.key ?? null;
    this.error = "";
    cx.notify();
  }

  browse(cx) {
    if (this.busy || this.machine) return;
    cx.spawn(async (cx) => {
      const dir = await pickFolder({ prompt: "Choose" }).catch(() => null);
      if (!dir) return;
      const path = dir.length > 1 ? dir.replace(/\/+$/, "") : dir;
      this.picked = [{ path, name: basename(path), branch: null, repo: null, is_git: null, default_branch: null, tags: ["chosen"] }, ...this.picked.filter((c) => c.path !== path)];
      this.search.set_value("");
      this.text = "";
      this.sel = path;
      this.scroll.scroll_to_item(0);
      this.search.focus();
      cx.notify();
    });
  }

  toggleBranch(cx) {
    if (this.busy) return;
    const card = this.shown()[this.at(this.shown())];
    if (!this.gitOf(card, cx)) return;
    this.branchOn = !this.branchOn;
    this.error = "";
    if (this.branchOn) {
      const git = this.gitOf(card, cx);
      const names = this.branchesOf(git.main, cx).map((b) => b.name);
      if (!this.branch.value()) this.branch.set_value(suggestBranch(new Date(), names));
      this.branch.focus();
    } else this.search.focus();
    cx.notify();
  }

  // Create, with `card` (a card's Start) or the selected card.
  create(cx, card = null) {
    if (this.busy) return;
    const list = this.shown();
    card ??= list[this.at(list)];
    if (!card) return;
    const m = this.m;
    const tile = this.tile();
    const machineInfo = this.machine ? machines().find((x) => x.name === this.machine) : null;
    const connected = !this.machine || (machineInfo && machineInfo.layout !== "unavailable");
    const git = this.branchOn ? this.gitOf(card, cx) : null;
    const branchName = this.branchOn ? this.branch.value().trim() : null;
    let existing = null;
    let repo = null;
    if (git) {
      const repos = m.repos ?? [];
      repo = { main: git.main, registered: repos.some((r) => r.path === git.main) };
      const known = (m.branches[git.main] ?? []).find((b) => b.name === branchName);
      if (known?.checkout) {
        const others = (m.branches[git.main] ?? []).map((b) => b.checkout).filter(Boolean);
        existing = { checkout: known.checkout, space: spaceAt(known.checkout, this.places(), [git.main, ...others]) };
      }
    }
    const choice = {
      tile, folder: card.path, machine: this.machine, name: this.more ? this.name.value() : "", tab: this.more ? this.tab.value() : "",
      task: tile?.takesTask ? this.task.value() : "", background: this.more && this.background,
      branch: this.branchOn ? branchName : null, repo, existing, repoId: card.repo,
    };
    if (this.branchOn && !git) return this.fail("This folder is not in a git repository, so it can't have a branch.", cx);
    this.createFolder = card.path;
    this.go(plan(choice, { connected, ez: !!m.ez, ...(this.chat ? { chat: true, spaces: this.chatSpaces() } : {}) }), cx);
  }

  fail(error, cx) {
    this.busy = null;
    this.error = error;
    cx.notify();
  }

  go(p, cx) {
    if (p.error) return this.fail(p.error, cx);
    if (p.kind === "space") {
      if (p.touch && this.m.ez) this.ez(touchArgs(p.touch)).catch(() => null); // started now, not awaited
      run("space.new", p.args);
      return this.dismiss();
    }
    if (p.kind === "tab") {
      // chat mode: the agent as a new tab of the open space (tab.new takes the tab's name as `name`)
      const { argv, task, tab, focus } = p.args;
      run("tab.new", { space: p.space, folder: this.createFolder, argv, ...(task ? { task } : {}), ...(tab ? { name: tab } : {}), focus: focus !== false });
      return this.dismiss();
    }
    if (p.kind === "select") {
      run("space.select", { id: p.id });
      return this.dismiss();
    }
    if (p.kind === "worktree") {
      openOverlay({ mod: "ez-worktree", kind: "dialog", width: 460, height: 280, props: p.props });
      return this.dismiss();
    }
    this.busy = p.kind === "add" ? "Adding the project…" : p.background ? "Starting the branch…" : "Making the branch…";
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      if (p.kind === "add") {
        const r = await this.ez(p.args, { cwd: p.cwd, timeout: 60000 });
        if (r.ok) {
          (this.m.repos ??= []).push({ path: p.cwd, id: p.cwd, name: basename(p.cwd), is_git: true });
          this.busy = null;
          return this.go(p.next, cx);
        }
        this.busy = null;
        return this.go(p.fallback, cx);
      }
      const r = await this.ez(p.args, { cwd: p.cwd, timeout: p.background ? 60000 : 600000, vars: p.env });
      if (!r.ok) return this.fail(`Could not create the branch: ${ezError(r.err, "ez session new")}`, cx);
      if (p.background) {
        notify({ title: p.toast, body: "Its space opens when the worktree is ready.", level: "info", timeout: 4000 });
        return this.dismiss();
      }
      const path = madePath(r.out);
      if (!path) return this.fail("ez made the branch but did not say where.", cx);
      run("space.new", { folder: path, ...p.space });
      this.dismiss();
    });
  }

  // ---- drawing

  look() {
    const t = theme();
    const c = sidebarColors();
    return {
      t,
      fill: c.focused_row || t.selected || alpha(t.accent, 0.2),
      edge: c.active_border || t.accent,
      ink: c.agent_title_focused || t.accent,
      hoverFill: c.header ? alpha(c.header, 0.6) : alpha(t.accent, 0.3),
      title: c.space_title || t.foreground,
      titleOn: c.space_title_active || c.space_title || t.foreground,
      branch: t.done || t.accent,
    };
  }

  button(L, id, label, onClick, { primary = false, enabled = true, tip = "" } = {}) {
    const { t } = L;
    return h_flex().id(id).flex_none().h(34).px(14).gap(6).items_center().justify_center().rounded(6).border_1().text_size(12.5)
      .when(primary, (el) => el.bg(L.fill).border_color(L.edge).text_color(L.ink).font_weight(600))
      .when(!primary, (el) => el.border_color(t.border).text_color(t.foreground).bg(t.canvas ?? t.background))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => (primary ? s.bg(L.hoverFill).border_color(L.ink) : s.bg(t.hover))))
      .when(!enabled, (el) => el.opacity(0.5))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((e, cx) => { if (enabled) onClick(e, cx); })
      .child(label);
  }

  link(L, id, label, onClick, { enabled = true, tip = "" } = {}) {
    const { t } = L;
    return div().id(id).flex_none().h(32).px(6).flex().items_center().rounded(5).text_size(12)
      .text_color(enabled ? L.ink : t.dim)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((e, cx) => { if (enabled && !this.busy) onClick(e, cx); })
      .child(label);
  }

  step(L, n, label) {
    const { t } = L;
    return h_flex().flex_none().h(18).gap(8).items_center()
      .child(div().size(16).flex_none().rounded(8).bg(alpha(t.foreground, 0.08)).flex().items_center().justify_center().text_size(10).text_color(t.muted).child(String(n)))
      .child(div().text_size(12).font_weight(600).text_color(t.muted).child(label));
  }

  icon(src, tint, color, size = 20) {
    if (!src) return div().size(size).flex_none().flex().items_center().justify_center().text_size(size - 4).text_color(color).child("✦");
    return tint ? svg(src).size(size).flex_none().text_color(color) : image(src).size(size).flex_none();
  }

  renderHeader(L, remotes) {
    const { t } = L;
    const chip = (name, label, iconSrc) => {
      const on = (this.machine ?? null) === name;
      const info = name ? machines().find((x) => x.name === name) : null;
      const away = name && info?.layout === "unavailable";
      return h_flex().id(`ns-m-${name ?? "local"}`).flex_none().h(28).px(10).gap(6).items_center().rounded(14).border_1().text_size(12)
        .border_color(on ? L.edge : t.border).bg(on ? L.fill : alpha(t.foreground, 0.03)).text_color(on ? L.ink : away ? t.dim : t.foreground)
        .cursor_pointer().hover((s) => s.bg(on ? L.hoverFill : t.hover))
        .tooltip(away ? `${name} is not connected. Click to open Settings → Machines.` : `Make the space on ${name ?? "this computer"}`)
        .on_click((_e, cx) => {
          if (away) { run("app.settings", { section: "machines" }); return this.dismiss(); }
          this.setMachine(name, cx);
        })
        .child(svg(`${W}/${iconSrc}.svg`).size(13).flex_none()).child(label);
    };
    const addMachine = div().id("ns-m-add").flex_none().size(28).flex().items_center().justify_center().rounded(14).border_1().border_color(t.border)
      .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Add a machine…: make spaces on another computer over ssh")
      .on_click(() => { openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); this.dismiss(); })
      .child(svg(`${W}/plus.svg`).size(12));
    return h_flex().flex_none().h(32).gap(6).items_center()
      .child(div().flex_1().text_size(16).font_weight(600).text_color(t.foreground).child(this.chat ? "New chat" : "New space"))
      .when(remotes.length > 0, (el) => el.child(chip(null, "This computer", "monitor")).children(remotes.map((r) => chip(r, r, "server"))))
      .child(addMachine)
      .child(div().id("ns-close").flex_none().ml(6).size(32).flex().items_center().justify_center().rounded(6).text_size(15).text_color(t.muted)
        .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close (Esc)").on_click(() => this.dismiss()).child("✕"));
  }

  renderTiles(L, list, current) {
    const { t } = L;
    return h_flex().flex_none().flex_wrap().gap(GAP).children(list.map((x) => {
      const on = x.key === current?.key;
      return v_flex().id(`ns-tile-${x.key}`).w(112).h(62).flex_none().px(10).py(8).justify_between().rounded(8).border_1()
        .bg(on ? L.fill : t.canvas ?? t.background).border_color(on ? L.edge : t.border)
        .cursor_pointer().hover((s) => s.bg(on ? L.hoverFill : t.hover)).tooltip(x.tip)
        .on_click((_e, cx) => { if (this.busy) return; this.tileKey = x.key; this.error = ""; cx.notify(); })
        .child(x.key === "terminal"
          ? div().h(20).flex().items_center().text_size(13).font_weight(700).text_color(on ? L.ink : t.muted).child(">_")
          : this.icon(x.icon, x.tint, on ? L.ink : t.foreground))
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(on ? L.ink : t.foreground).when(on, (d) => d.font_weight(600)).child(x.name))
          .when(Boolean(x.tag), (el) => el.child(div().flex_none().text_size(10).text_color(t.dim).child(x.tag))));
    }));
  }

  renderTask(L, tile) {
    const { t } = L;
    const enabled = !!tile?.takesTask;
    const reason = tile?.key === "terminal" ? "A terminal takes no first message: it's a plain shell."
      : `${tile?.name ?? "This"} runs a command line, which can't take a first message. Pick an agent to give it one.`;
    return div().id("ns-task").flex_none().h(this.chat ? 76 : 52).px(10).py(6).rounded(8).border_1().border_color(enabled ? t.input ?? t.border : alpha(t.border, 0.6))
      .bg(enabled ? t.background : alpha(t.foreground, 0.02))
      .tooltip(enabled ? `The first thing ${tile.name} is told to do. Leave it empty to start it idle.` : reason)
      .child(enabled
        ? Textarea.new(this.task).size_full().text_size(12.5).text_color(t.foreground)
        : div().text_size(12.5).text_color(alpha(t.dim, 0.7)).child(this.chat ? "What should it do?" : "What should it do? (optional)"));
  }

  renderCard(L, card, on, i) {
    const { t } = L;
    const h = this.m.home ?? "";
    const tags = card.tags.join(" · ");
    return v_flex().id(`ns-card-${i}`).flex_1().min_w(0).h(CARD).px(12).py(7).justify_between().rounded(8).border_1()
      .bg(on ? L.fill : t.canvas ?? t.background).border_color(on ? L.edge : t.border)
      .cursor_pointer().hover((s) => s.bg(on ? L.hoverFill : t.hover))
      .tooltip(`${tilde(card.path, h)}: click to choose it, double-click or Start to make the space there`)
      .on_click((e, cx) => {
        if (this.busy) return;
        if (e.click_count >= 2) return this.create(cx, card);
        this.select(card, cx);
      })
      .child(h_flex().gap(8).items_center().min_w(0)
        .child(div().flex_initial().min_w(0).truncate().text_size(13).font_weight(on ? 600 : 500).text_color(on ? L.titleOn : L.title).child(card.name))
        .when(Boolean(card.branch), (el) => el.child(h_flex().flex_none().gap(3).items_center().text_size(11).text_color(L.branch)
          .child(svg(`${W}/git-branch.svg`).size(11)).child(card.branch)))
        .child(div().flex_1())
        .child(h_flex().id(`ns-start-${i}`).flex_none().h(24).px(8).gap(3).items_center().rounded(5).border_1().text_size(11.5).font_weight(600)
          .border_color(on ? L.edge : alpha(t.border, 0.6)).text_color(on ? L.ink : t.dim).bg(on ? alpha(L.fill, 0.6) : alpha(t.foreground, 0.02))
          .hover((s) => s.bg(L.fill).border_color(L.ink).text_color(L.ink))
          .tooltip(`Make the space in ${card.name} now, with the chosen program`)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.create(cx, card); })
          .child("Start ▸")))
      .child(h_flex().gap(8).items_center().min_w(0).text_size(11)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(tilde(card.path, h)))
        .when(Boolean(tags), (el) => el.child(div().flex_none().text_color(card.tags.includes("here") ? L.ink : t.muted).child(tags))));
  }

  renderCards(L, list, at, rows) {
    const { t } = L;
    const local = !this.machine;
    const empty = (label) => h_flex().id("ns-empty").flex_1().h(CARD).px(12).items_center().justify_center().rounded(8).border_1().border_dashed()
      .border_color(t.border).text_size(12.5).text_color(t.muted)
      .when(local, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Open the folder picker").on_click((_e, cx) => this.browse(cx)))
      .child(label);
    const grid = [];
    for (let i = 0; i < list.length; i += 2) {
      grid.push(h_flex().flex_none().gap(GAP)
        .child(this.renderCard(L, list[i], i === at, i))
        .child(list[i + 1] ? this.renderCard(L, list[i + 1], i + 1 === at, i + 1) : div().flex_1()));
    }
    if (!list.length) grid.push(h_flex().flex_none().child(empty(local ? "Nothing found. Choose a folder…" : "Nothing found. Paste a folder's full path.")));
    else if (!this.text && !(this.m.repos?.length) && this.m.repos !== null && local) grid.push(h_flex().flex_none().gap(GAP).child(empty("Choose a folder…")).child(div().flex_1()));
    const n = Math.max(1, Math.min(rows, grid.length));
    const height = n * CARD + (n - 1) * GAP;
    return div().relative().flex_none().h(height)
      .child(v_flex().id("ns-cards").size_full().gap(GAP).pr(10).overflow_y_scroll().track_scroll(this.scroll).children(grid))
      .child(Scrollbar.vertical("ns-cards").absolute().inset_0());
  }

  renderBranch(L, card, git, cx) {
    const lines = 2 - (this.more ? 1 : 0) - (this.error ? 1 : 0);
    const { t } = L;
    const list = this.branchesOf(git.main, cx);
    const value = this.branch.value().trim();
    const bad = value ? branchError(value) : null;
    const from = card.default_branch || (this.m.repos ?? []).find((r) => r.path === git.main)?.default_branch;
    const places = this.places();
    const checkouts = list.map((b) => b.checkout).filter(Boolean);
    const chips = list.filter((b) => !b.is_default).slice(0, 10).map((b) => {
      const open = b.checkout && spaceAt(b.checkout, places, [git.main, ...checkouts]);
      const mark = open ? "open" : b.checkout ? "has a folder" : b.remote_only ? "on origin" : "";
      const on = value === b.name;
      return h_flex().id(`ns-br-${b.name}`).flex_none().h(30).px(10).gap(6).items_center().rounded(15).border_1().text_size(12)
        .border_color(on ? L.edge : t.border).bg(on ? L.fill : alpha(t.foreground, 0.03)).text_color(on ? L.ink : L.branch)
        .cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip(open ? `${b.name} is open in a space: Create shows it` : b.checkout ? `${b.name} has a folder (${tilde(b.checkout, this.m.home ?? "")}): Create opens a space there` : `Continue ${b.name} in a new copy of the project`)
        .on_click((_e, cx) => { if (this.busy) return; this.branch.set_value(b.name); this.error = ""; cx.notify(); })
        .child(b.name).when(Boolean(mark), (el) => el.child(div().text_size(10.5).text_color(t.dim).child(mark)));
    });
    return v_flex().flex_none().gap(8)
      .child(h_flex().gap(10).items_center()
        .child(h_flex().w(320).h(34).px(10).gap(8).items_center().rounded(7).border_1().border_color(bad ? t.blocked : L.edge).bg(t.background)
          .tooltip("A new branch name, or one that exists")
          .child(svg(`${W}/git-branch.svg`).size(13).text_color(L.branch))
          .child(Input.new(this.branch).flex_1().h_full().text_size(12.5).text_color(t.foreground)))
        .when(Boolean(from), (el) => el.child(div().text_size(12).text_color(t.dim).child(`from  ${from}`)))
        .when(Boolean(bad) && !this.error, (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.blocked).child(bad))))
      // Up to two lines of chips, fewer while More options or an error take the room.
      .when(chips.length > 0 && lines > 0, (el) => el.child(h_flex().flex_wrap().gap(6).items_center().max_h(lines * 36 - 6).overflow_hidden()
        .child(div().flex_none().h(30).flex().items_center().text_size(11.5).text_color(t.dim).child("Or continue one:"))
        .children(chips)));
  }

  renderMore(L, card) {
    const { t } = L;
    const field = (id, state, tip) => h_flex().id(id).flex_1().h(34).px(10).items_center().rounded(7).border_1().border_color(t.input ?? t.border).bg(t.background).tooltip(tip)
      .child(Input.new(state).flex_1().h_full().text_size(12.5).text_color(t.foreground));
    const box = h_flex().id("ns-bg").flex_none().h(34).px(6).gap(8).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip("Make it without switching to it: it waits in the sidebar")
      .on_click((_e, cx) => { if (this.busy) return; this.background = !this.background; cx.notify(); })
      .child(div().size(16).flex_none().rounded(4).border_1().border_color(this.background ? L.edge : t.input ?? t.border).bg(this.background ? L.fill : t.background)
        .flex().items_center().justify_center().text_size(11).text_color(L.ink).child(this.background ? "✓" : ""))
      .child(div().text_size(12.5).text_color(t.foreground).child("Open in the background"));
    return h_flex().flex_none().gap(8).items_center()
      .child(field("ns-name", this.name, `The space's name. Empty: it is called after its project (${card?.name ?? "its folder"}) and follows it`))
      .child(field("ns-tab", this.tab, "A name for its first tab. Empty: its number"))
      .child(box);
  }

  render(cx) {
    const L = this.look();
    const { t } = L;
    const m = this.m;
    const remotes = machines().filter((x) => x.name).map((x) => x.name);
    const list = this.shown();
    const at = this.at(list);
    const card = list[at];
    const git = this.gitOf(card, cx);
    const branchOn = this.branchOn && !!git;
    const tileList = this.tileList();
    const tile = this.tile();
    const wrapRows = Math.ceil(tileList.length / 6);
    // The card list takes what the rest leaves.
    let rows = 3 - (wrapRows - 1) - (this.more ? 1 : 0) - (this.error ? 1 : 0) - (this.chat ? 1 : 0);
    if (branchOn) rows = 1;
    rows = Math.max(1, rows);
    const shownList = branchOn ? [card] : list;
    const value = this.branch.value().trim();
    const known = branchOn ? (m.branches[git.main] ?? []).find((b) => b.name === value) : null;
    const where = this.machine ? `Where on ${this.machine}?` : "Where?";
    const createLabel = this.chat && !branchOn ? "Create chat" : branchOn ? (known?.checkout ? "Open branch in a space" : "Create branch and space") : "Create space";
    const canCreate = !!card && !this.busy && !(branchOn && branchError(value)) && !(this.chat && !tile);
    const hint = this.chat ? (tile ? this.openHint(card, tile) : "No agent is installed here: install one to start a chat.") : "";
    const note = m.repos === null ? "Loading your projects…" : m.ez === false ? `${m.ezHint ?? "ez is not installed here."} Showing open and recent spaces.` : this.agentsFailed ? "Could not check installed agents." : "";

    return v_flex().id("new-space").track_focus(this.handle).size_full().min_h(0).px(20).py(16).gap(10).bg(t.popover).text_size(13)
      .on_key_down((ev, cx) => {
        const k = ev.key;
        const ctrl = ev.modifiers.control;
        const cmd = ev.modifiers.platform;
        if (k === "escape") return this.dismiss();
        if (this.busy) return;
        if (k === "enter" && !this.taskFocused && !ev.modifiers.shift) this.create(cx);
        else if (k === "enter" && this.chat && (cmd || ctrl)) this.create(cx);
        else if (k === "down" || (ctrl && k === "n")) this.move(1, cx);
        else if (k === "up" || (ctrl && k === "p")) this.move(-1, cx);
        else if (k === "tab") this.cycleTile(ev.modifiers.shift ? -1 : 1, cx);
        else if (cmd && k === "o") this.browse(cx);
        else if (cmd && k === "b") this.toggleBranch(cx);
        else return;
        cx.stop_propagation();
      })
      .child(this.renderHeader(L, remotes))
      .when(this.chat, (el) => el.child(this.step(L, 1, "What should it do?")).child(this.renderTask(L, tile))
        .child(this.step(L, 2, "Which agent?")).child(this.renderTiles(L, tileList, tile)).child(this.step(L, 3, where)))
      .when(!this.chat, (el) => el.child(this.step(L, 1, "What do you want to run?")).child(this.renderTiles(L, tileList, tile))
        .child(this.renderTask(L, tile)).child(this.step(L, 2, where)))
      .child(h_flex().flex_none().gap(8)
        .child(h_flex().id("ns-search").flex_1().h(36).px(10).gap(8).items_center().rounded(8).border_1().border_color(L.edge).bg(t.background)
          .tooltip("Type to filter the projects by name or folder, or paste a folder's path")
          .child(svg(`${W}/search.svg`).size(14).text_color(t.dim))
          .child(Input.new(this.search).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
        .when(!this.machine, (el) => el.child(this.button(L, "ns-browse", "Browse…", (_e, cx) => this.browse(cx), { tip: "Choose any folder with the system's folder picker (⌘O)" }))))
      .child(this.renderCards(L, shownList, branchOn ? 0 : at, rows))
      .when(branchOn, (el) => el.child(this.renderBranch(L, card, git, cx)))
      .child(h_flex().flex_none().h(32).gap(14).items_center()
        .when(!!git, (el) => el.child(h_flex().id("ns-branch").flex_none().h(32).px(6).gap(8).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip(`Makes a separate copy of the project for this branch, so other work is not disturbed (⌘B)${card?.repo ? "" : ". The project is added to ez's list"}`)
          .on_click((_e, cx) => this.toggleBranch(cx))
          .child(div().w(30).h(16).flex_none().rounded(8).p(2).bg(branchOn ? L.edge : alpha(t.foreground, 0.15)).flex().when(branchOn, (d) => d.justify_end())
            .child(div().size(12).rounded(6).bg(branchOn ? L.ink : t.muted)))
          .child(div().text_size(12.5).text_color(t.foreground).child("Work on a new branch"))))
        .child(h_flex().id("ns-more").flex_none().h(32).px(6).gap(6).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip("A name for the space, a name for its first tab, and opening it in the background")
          .on_click((_e, cx) => { if (this.busy) return; this.more = !this.more; cx.notify(); })
          .child(svg(`${W}/chevron-${this.more ? "down" : "right"}.svg`).size(11).text_color(t.muted))
          .child(div().text_size(12.5).text_color(t.foreground).child("More options")))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(11).text_color(t.dim).child([hint, note].filter(Boolean).join(" · "))))
      .when(this.more, (el) => el.child(this.renderMore(L, card)))
      .when(Boolean(this.error), (el) => el.child(h_flex().flex_none().min_h(30).px(10).py(5).gap(8).items_center().rounded(6).bg(alpha(t.blocked, 0.12)).border_1().border_color(alpha(t.blocked, 0.4))
        .child(div().flex_none().text_color(t.blocked).child("⚠")).child(div().flex_1().min_w(0).text_size(12).text_color(t.blocked).child(this.error))))
      .child(div().flex_1())
      .child(h_flex().flex_none().pt(10).border_t_1().border_color(t.border).gap(4).items_center()
        .child(this.link(L, "ns-resume", "Resume a past chat…", () => { run("mod.open", { name: "resume" }); this.dismiss(); }, { tip: "Open a chat an agent had before, where it left off" }))
        .child(this.link(L, "ns-worktree", "Open an existing worktree…", () => {
          openOverlay({ mod: "ez-worktree", kind: "dialog", width: 560, height: 480, props: { folder: card.path, machine: this.machine ?? "", action: "open" } });
          this.dismiss();
        }, { enabled: !!git, tip: git ? "A branch of this project that already has its own folder (a worktree)" : "Choose a git project first" }))
        .child(div().flex_1())
        .child(this.button(L, "ns-create",
          this.busy ? h_flex().gap(6).items_center().child(div().frames(SPIN, 90)).child(this.busy) : createLabel,
          (_e, cx) => this.create(cx),
          { primary: true, enabled: canCreate, tip: card ? `Make the space in ${tilde(card.path, m.home ?? "")} (Enter)` : "Choose a folder first" })));
  }
}
