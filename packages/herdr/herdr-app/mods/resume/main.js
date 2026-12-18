// ctrl-b r (keys.json "mod.open:resume"): fast-resume (fr) as a native dialog. fr's index does the
// searching (`fr --json`, full text, its ranking); this draws the list, filters and preview.
//  - type to search (fr's keywords work: agent:, dir:, date:, -term);
//  - ctrl-o / ctrl-shift-o cycle the Claude account, tab / shift-tab the agent;
//  - ↑/↓ (ctrl-p/ctrl-n) move, the preview is fr's own snippet for the selected row;
//  - props.scope ({ repos, names }, from a Chats card's search button) and props.machine: the search is limited to
//    that card, on its machine, with no date limit (scope-search.js); the scope shows as a chip, removed by its × or by
//    backspace in an empty box, and the search then covers every session again.
//  - Enter: a session a terminal already runs is shown there; anything else opens in a new
//    space in its folder, a Claude session under kv the way it ran (see plan() in model.js).
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle, VirtualListScrollHandle, v_virtual_list, Scrollbar, TextView } from "gpui-base";
import { run, exec, home, theme, props, closeOverlay, terminals, readTextFile, notify } from "herdr";
import { searchArgs, refreshArgs, allArgs, parseSessions, parseTotal, facets, sessionAccount, cycle, ago, tilde, turns, terms, hits, shortDirectories, AGENT_COLOR, AGENT_ICON } from "./agent-model/fr.js";
import { parseModes, runningTerminal, plan } from "./agent-model/resume.js";
import { scopeQueries } from "./agent-model/fr.js";
import { scopedSearch, GIT_COMMON } from "./scope-search.js";
import { makeTools } from "./agent-model/tools.js";

const ROW = 46;
// fr answers a search in ~30ms, so a short pause is enough to skip keys typed in a burst.
const DEBOUNCE = 25;
// Previews fetched ahead of the selection, each way, so arrowing through them is instant.
const PREFETCH = 3;

// The last list, so a reopened dialog is full at once; replaced by each search.
let cache = { sessions: [], total: null, facets: { accounts: [], agents: [] } };

const rowKey = (s) => `${s.agent}:${s.id}`;
// fr as agent-model/tools.js finds it (PATH, then ~/.cargo/bin; at least the minimum version).
const tools = makeTools({ exec, home: (on) => (on ? undefined : home()) });
// Runs fr. Without a usable fr it throws the install hint (callers show it as their error); a
// start that fails asks tools to look again.
async function fr(args, opts, on) {
  const found = await tools.get("fr", on);
  if (found.state !== "available") throw new Error(found.hint ?? "fr is not available.");
  const r = await exec(found.path, args, on ? { ...opts, on } : opts);
  if (r.code === 127) tools.invalidate("fr", on);
  return r;
}

export default class Resume extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.overlay = p.overlay ?? null;
    // The card's search: its scope and machine ("" or absent: this computer).
    this.scope = p.scope?.repos?.length ? p.scope : null;
    this.machine = p.machine || null;
    this.repos = new Map(); // folder -> git common dir, for the scope filter
    this.text = "";
    this.account = null;
    this.agent = null;
    this.sessions = this.scope ? [] : cache.sessions;
    this.facets = cache.facets;
    this.total = this.scope ? null : cache.total;
    this.at = 0;
    this.seq = 0;
    this.loading = true;
    this.error = null;
    this.preview = null; // { key, turns }
    this.previews = new Map();
    this.list = VirtualListScrollHandle.new();
    this.pane = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: this.scope ? "Search these chats…" : "Search sessions…  (agent:codex  dir:api  date:<2d  -term)" });
    this.input.on("change", (_e, cx) => {
      this.text = this.input.value();
      this.search(cx, DEBOUNCE);
    });
    this.input.on("submit", (_e, cx) => this.go(cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.search(cx, 0);
    this.loadFacets(cx);
    // Serve the index as it is first, then scan for new sessions once and search again.
    cx.spawn(async (cx) => {
      const r = await fr(refreshArgs(), { timeout: 60000 }, this.machine).catch(() => null);
      if (r?.code === 0) {
        this.previews.clear();
        this.done?.clear();
        this.search(cx, 0);
        this.loadFacets(cx);
      }
    });
  }

  // The chips: every account and agent fr has a session of, not just those ranked on top.
  loadFacets(cx) {
    cx.spawn(async (cx) => {
      const r = await fr(allArgs(), { timeout: 20000 }, this.machine).catch(() => null);
      if (r?.code !== 0) return;
      cache.facets = this.facets = facets(parseSessions(r.stdout));
      cx.notify();
    });
  }

  key() {
    return `${this.text}\u0000${this.account ?? ""}\u0000${this.agent ?? ""}${this.scope ? `\u0000${this.scope.repos.join(",")}` : ""}`;
  }

  // Searches after `delay` ms unless another search starts first; only the newest answer lands.
  search(cx, delay) {
    const seq = ++this.seq;
    const args = searchArgs(this.text, { account: this.account, agent: this.agent });
    const go = async (cx) => {
      if (seq !== this.seq) return;
      if (this.scope) return this.searchScope(cx, seq);
      // The top row's preview is fetched alongside the list, not after it.
      this.fetchPreview(cx, 0);
      const r = await fr(args, { timeout: 20000 }, this.machine).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
      if (seq !== this.seq) return;
      this.loading = false;
      this.error = r.code === 0 ? null : (r.stderr || r.stdout || `fr exited ${r.code}`).trim().split("\n").pop();
      this.sessions = r.code === 0 ? parseSessions(r.stdout) : [];
      this.total = r.code === 0 ? parseTotal(r.stdout) : null;
      if (!this.text && !this.account && !this.agent && r.code === 0) Object.assign(cache, { sessions: this.sessions, total: this.total });
      this.at = 0;
      this.list.scroll_to_item(0);
      this.loadPreview(cx);
      cx.notify();
    };
    if (delay) cx.timer.after(delay, (cx) => cx.spawn(go));
    else cx.spawn(go);
  }

  // The scoped search: one fr per repo on the card's machine, merged and filtered (scope-search.js).
  async searchScope(cx, seq) {
    const on = this.machine;
    const scope = this.scope;
    const r = await scopedSearch({
      scope, text: this.text, opts: { account: this.account, agent: this.agent }, repos: this.repos,
      run: (args) => fr(args, { timeout: 20000 }, on).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) })),
      git: (dir) => exec("git", GIT_COMMON, { cwd: dir, on: on ?? undefined, timeout: 8000 }).then((x) => (x.code === 0 ? x.stdout.trim() || null : null), () => null),
    });
    if (seq !== this.seq || scope !== this.scope) return;
    this.loading = false;
    this.error = r.error;
    this.sessions = r.sessions;
    this.total = r.error ? null : r.total;
    this.at = 0;
    this.list.scroll_to_item(0);
    this.loadPreview(cx);
    cx.notify();
  }

  // The chip's text: the card's repos by name, "+N" for those the search does not cover (scopeQueries' extra).
  scopeLabel() {
    const { extra } = scopeQueries(this.scope, "");
    const names = this.scope.names?.length ? this.scope.names : this.scope.repos.map((r) => r.split("/").filter(Boolean).pop() ?? r);
    const used = names.slice(0, names.length - (extra?.repos.length ?? 0));
    return `${used.join(", ")}${extra ? ` +${extra.repos.length}` : ""}`;
  }

  removeScope(cx) {
    if (!this.scope) return;
    this.scope = null;
    this.previews.clear();
    this.done?.clear();
    this.preview = null;
    this.input.focus();
    this.search(cx, 0);
    cx.notify();
  }

  // The preview of row `at` under the current query: fr's snippet for that row alone. Kept by
  // query and row, so a fetch started before the list arrived is the one the list then uses.
  fetchPreview(cx, at) {
    const key = `${this.key()}\u0000${at}`;
    if (this.previews.has(key)) return this.previews.get(key);
    // A scoped list is merged from several searches: its rows are fetched by id.
    const row = this.scope ? this.sessions[at] : null;
    if (this.scope && !row) return Promise.resolve({ id: null, turns: [] });
    const args = this.scope
      ? searchArgs(`id:${row.id}`, { limit: 1, snippet: true })
      : searchArgs(this.text, { account: this.account, agent: this.agent, offset: at, limit: 1, snippet: true });
    const p = fr(args, { timeout: 20000 }, this.machine)
      .catch(() => null)
      .then((r) => {
        const got = parseSessions(r?.stdout ?? "")[0];
        return got ? { id: got.id, turns: turns(got.snippet) } : { id: null, turns: [] };
      });
    this.previews.set(key, p);
    return p;
  }

  loadPreview(cx) {
    const s = this.sessions[this.at];
    if (!s) return (this.preview = null);
    const at = this.at;
    const key = `${this.key()}\u0000${at}`;
    if (this.preview?.key === key) return;
    this.pane.scroll_to_item(0);
    const done = this.done?.get(key);
    this.preview = { key, turns: done ?? null };
    const n = this.sessions.length;
    for (let d = 1; d <= PREFETCH; d++) {
      if (at + d < n) this.fetchPreview(cx, at + d);
      if (at - d >= 0) this.fetchPreview(cx, at - d);
    }
    if (done) return;
    const p = this.fetchPreview(cx, at);
    cx.spawn(async (cx) => {
      const got = await p;
      const t = got.id === s.id ? got.turns : [];
      (this.done ??= new Map()).set(key, t);
      if (this.preview?.key === key) {
        this.preview = { key, turns: t };
        cx.notify();
      }
    });
  }

  dismiss() {
    closeOverlay(this.overlay);
  }

  move(by, cx) {
    const n = this.sessions.length;
    if (!n) return;
    this.at = (this.at + by + n) % n;
    this.list.scroll_to_item(this.at);
    this.loadPreview(cx);
  }

  setFilter(cx, what, value) {
    this[what] = value;
    this.input.focus();
    this.search(cx, 0);
  }

  go(cx) {
    const s = this.sessions[this.at];
    if (!s) return;
    cx.spawn(async () => {
      const [tsv, dir] = await Promise.all([
        this.machine
          ? exec("sh", ["-c", 'cat "${XDG_STATE_HOME:-$HOME/.local/state}/herdr-app/claude-sessions.tsv" 2>/dev/null'], { on: this.machine, timeout: 5000 }).then((x) => x?.stdout ?? null, () => null)
          : readTextFile(`${home()}/.local/state/herdr-app/claude-sessions.tsv`).catch(() => null),
        s.directory ? exec("test", ["-d", s.directory], this.machine ? { on: this.machine } : undefined).catch(() => ({ code: 1 })) : { code: 1 },
      ]);
      const env = this.machine ? await tools.machine(this.machine).catch(() => null) : null;
      const p = plan(s, { terminals: terminals(), modes: parseModes(tsv), folderExists: () => dir.code === 0, home: this.machine ? env?.home ?? "" : home(), machine: this.machine });
      if (!p) return notify({ title: "Resume", body: `fr has no resume command for ${s.agent}`, level: "error" });
      this.dismiss();
      if (p.focus) run("agent.focus", { terminal: p.focus });
      else run("space.new", { folder: p.folder, argv: p.argv, ...(this.machine ? { machine: this.machine } : {}) });
    });
  }

  chip(t, id, label, on, onClick, color) {
    return div()
      .id(id)
      .flex_none()
      .px(8)
      .py(2)
      .rounded(5)
      .text_size(11)
      .cursor_pointer()
      .text_color(on ? (color ?? t.foreground) : t.dim)
      .when(on, (el) => el.bg(t.hover))
      .hover((s) => s.text_color(t.foreground))
      .on_click(onClick)
      .child(label);
  }

  // The scope as a chip in the search box: the card's repo names (+N for ones not searched) and a × that removes it.
  scopeChip(t) {
    return h_flex().id("res-scope").flex_none().max_w(260).h(22).pl(8).pr(2).gap(4).items_center().rounded(5).bg(t.hover)
      .tooltip("Searching only this card's chats, any age. Backspace in an empty box (or ×) searches everything")
      .child(div().min_w(0).truncate().text_size(11.5).text_color(t.foreground).child(this.scopeLabel()))
      .child(div().id("res-scope-x").flex_none().size(18).flex().items_center().justify_center().rounded(4).text_size(11).text_color(t.dim).cursor_pointer()
        .hover((s) => s.bg(t.border).text_color(t.foreground)).on_click((_e, cx) => this.removeScope(cx)).child("✕"));
  }

  // The rows' directory names, worked out once per list: a name depends on every row's directory.
  shortDir(s) {
    if (this.shortDirsOf !== this.sessions) {
      this.shortDirsOf = this.sessions;
      this.shortDirs = shortDirectories(this.sessions.map((x) => x.directory ?? ""), home());
    }
    return this.shortDirs.get(s.directory ?? "") ?? "";
  }

  row(t, s, i, live) {
    const on = i === this.at;
    const color = AGENT_COLOR[s.agent] ?? t.accent;
    // The agent's icon says which agent it is; one without an icon keeps a colored bar and its name.
    const pic = AGENT_ICON[s.agent];
    return h_flex()
      .flex_none()
      .h(ROW - 2)
      .my(1)
      .mx(4)
      .px(10)
      .gap(10)
      .rounded(7)
      .items_center()
      .cursor_pointer()
      .when(on, (el) => el.bg(t.hover))
      .hover((el) => el.bg(t.hover))
      .child(pic
        ? (pic.tint ? svg(pic.icon).size(18).flex_none().text_color(color) : image(pic.icon).w(18).h(18).flex_none())
        : div().w(3).h(26).flex_none().rounded(2).bg(color))
      .child(
        v_flex().flex_1().min_w(0).gap(2)
          .child(
            h_flex().gap(6).items_center().min_w(0)
              .when(!!s.account, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.accent).child(sessionAccount(s))))
              .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).when(on, (d) => d.font_semibold()).child(s.title || "(untitled)")),
          )
          .child(
            h_flex().gap(8).items_center().min_w(0).text_size(11).text_color(t.dim)
              .when(!pic, (el) => el.child(div().flex_none().text_color(color).child(s.agent)))
              .child(div().flex_1().min_w(0).truncate().child(this.shortDir(s))),
          ),
      )
      .child(
        v_flex().flex_none().items_end().gap(2).text_size(10.5)
          .child(div().text_color(t.muted).child(ago(s.timestamp)))
          .child(live ? div().text_color(t.done ?? t.accent).child("● open") : div().text_color(t.dim).child(`${s.message_count} msg`)),
      );
  }

  renderPreview(t) {
    const s = this.sessions[this.at];
    if (!s) return div().p(16).text_color(t.dim).child(this.loading ? "Loading…" : "");
    const color = AGENT_COLOR[s.agent] ?? t.accent;
    const words = terms(this.text);
    const hit = t.selection ?? t.blocked;
    const turn = (x, i) => {
      if (x.role === "other") return div().flex_none().px(4).text_size(11).text_color(t.dim).child(x.text);
      const md = TextView.markdown(`res-turn-${i}`, x.text).selectable(true).raw_html(false);
      for (const [a, b] of hits(x.text, words)) md.highlight_range(a, b, hit);
      return v_flex().flex_none().gap(4)
        .child(div().text_size(10.5).font_semibold().text_color(x.role === "user" ? t.accent : color).child(x.role === "user" ? "you" : s.agent))
        .child(
          div().px(10).py(6).rounded(7).text_size(12.2).text_color(t.foreground)
            .when(x.role === "user", (el) => el.bg(t.hover))
            .when(x.role === "agent", (el) => el.border_l_2().border_color(color))
            .child(md),
        );
    };
    const body = this.preview?.turns;
    return v_flex().size_full().min_h(0).gap(10)
      .child(
        v_flex().flex_none().gap(3).pb(8).border_b_1().border_color(t.border)
          .child(div().text_size(14).font_semibold().text_color(t.foreground).truncate().child(s.title || "(untitled)"))
          .child(
            h_flex().gap(10).text_size(11).text_color(t.dim)
              .child(div().text_color(color).child(s.agent))
              .when(!!s.account, (el) => el.child(div().text_color(t.accent).child(sessionAccount(s))))
              .child(div().flex_1().min_w(0).truncate().child(tilde(s.directory, home())))
              .child(div().flex_none().child(new Date(s.timestamp).toLocaleString())),
          ),
      )
      .child(
        v_flex().id("res-preview").flex_1().min_h(0).gap(12).pr(6).overflow_y_scroll().track_scroll(this.pane)
          .children(body === null || body === undefined
            ? [div().text_color(t.dim).child("Loading…")]
            : body.length ? body.map(turn) : [div().text_color(t.dim).child("No conversation text.")]),
      );
  }

  render() {
    const t = theme();
    if (!this.overlay) return div();
    const rows = this.sessions;
    // Read the terminals once: terminals() builds the whole list on every call.
    const running = terminals();
    const live = new Set(rows.filter((s) => s.agent === "claude" && runningTerminal(s.id, running)).map((s) => s.id));

    return v_flex()
      .id("resume")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((ev, cx) => {
        const k = ev.key;
        const ctrl = ev.modifiers.control;
        const shift = ev.modifiers.shift;
        if (k === "escape") {
          if (this.text || this.account || this.agent) {
            this.account = this.agent = null;
            this.input.set_value("");
            this.text = "";
            this.search(cx, 0);
          } else return this.dismiss();
        } else if (k === "backspace" && this.scope && !this.text && !this.input.value()) this.removeScope(cx);
        else if (k === "down" || (ctrl && k === "n")) this.move(1, cx);
        else if (k === "up" || (ctrl && k === "p")) this.move(-1, cx);
        else if (k === "pagedown") this.move(10, cx);
        else if (k === "pageup") this.move(-10, cx);
        else if (ctrl && k === "o") this.setFilter(cx, "account", cycle(this.facets.accounts, this.account, shift ? -1 : 1));
        else if (k === "tab") this.setFilter(cx, "agent", cycle(this.facets.agents, this.agent, shift ? -1 : 1));
        else if (ctrl && k === "u") {
          this.input.set_value("");
          this.text = "";
          this.search(cx, 0);
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex().items_center().gap(4)
          .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child("Resume"))
          .child(div().flex_1().pl(8).text_size(11).text_color(t.dim).child(this.error ?? (this.loading ? "loading…" : `${this.total ?? rows.length} sessions${(this.total ?? 0) > rows.length ? `, top ${rows.length}` : ""}`)))
          .when(this.facets.accounts.length > 1, (el) =>
            el.children([null, ...this.facets.accounts].map((a) =>
              this.chip(t, `res-a-${a ?? "all"}`, a ?? "all accounts", this.account === a, (_e, cx) => this.setFilter(cx, "account", a), t.accent)))
              .child(div().w(1).h(14).mx(4).bg(t.border)))
          .children([null, ...this.facets.agents].map((g) =>
            this.chip(t, `res-g-${g ?? "all"}`, g ?? "all agents", this.agent === g, (_e, cx) => this.setFilter(cx, "agent", g), g ? AGENT_COLOR[g] : null)))
          .child(div().id("res-esc").ml(6).px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.dismiss()).child("Esc")),
      )
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .when(Boolean(this.scope), (el) => el.child(this.scopeChip(t)))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        h_flex().flex_1().min_h(0).items_start().gap(14)
          .child(
            v_flex().w_2_5().h_full().flex_none().min_h(0).relative()
              .child(rows.length
                ? v_virtual_list("res-list", rows.length, ROW, (i) => rowKey(rows[i]),
                    (range) => rows.slice(range.start, range.end).map((s, k) => this.row(t, s, range.start + k, live.has(s.id))))
                    .size_full()
                    .track_scroll(this.list)
                    .on_item_click((key, cx) => {
                      const i = rows.findIndex((s) => rowKey(s) === key);
                      if (i < 0) return;
                      if (this.at === i) return this.go(cx);
                      this.at = i;
                      this.loadPreview(cx);
                      cx.notify();
                    })
                : div().px(14).py(8).text_color(t.dim).child(this.loading ? "Loading…" : "Nothing matches."))
              .when(rows.length > 0, (el) => el.child(Scrollbar.vertical("res-list").absolute().inset_0())),
          )
          .child(div().w(1).h_full().flex_none().bg(t.border))
          .child(v_flex().flex_1().h_full().min_w(0).min_h(0).child(this.renderPreview(t))),
      )
      .child(
        h_flex().flex_none().gap(14).px(4).text_size(11).text_color(t.dim)
          .child("↵ resume / show")
          .child("^o account")
          .child("tab agent")
          .child("^u clear")
          .child("esc reset · close"),
      );
  }
}
