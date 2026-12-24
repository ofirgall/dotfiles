import { test, expect } from "bun:test";
import { sidekickPlan } from "../sidekick.js";

const nvim = { address: "t1", program: { key: "nvim" } };
const agent = { address: "t2", labels: { "sidekick.host": "t1" } };
const shell = { address: "t3" };
const terms = [nvim, agent, shell];
const panes = (zoomed = null) => [
  { pane: "p1", terminal: "t1", tab: "a", zoomed: zoomed === "p1" },
  { pane: "p2", terminal: "t2", tab: "a", zoomed: zoomed === "p2" },
  { pane: "p3", terminal: "t3", tab: "b", zoomed: false },
];

test("other commands are not sidekick's", () => {
  expect(sidekickPlan("left", { terminal: "t1" }, terms, panes(), new Map())).toBeNull();
  expect(sidekickPlan("editor_enter:t2", null, terms, panes(), new Map())).toBeNull();
});

test("alt-a and ctrl-e reach terminals sidekick didn't start", () => {
  expect(sidekickPlan("sidekick_minimize", { terminal: "t3" }, terms, panes(), new Map())).toEqual([
    ["terminal.send_key", { keys: "alt-a", terminal: "t3" }],
  ]);
  expect(sidekickPlan("sidekick_edit", { terminal: "t3" }, terms, panes(), new Map())).toEqual([
    ["terminal.send_key", { keys: "ctrl-e", terminal: "t3" }],
  ]);
});

test("ctrl-e in a sidekick agent opens its editor", () => {
  expect(sidekickPlan("sidekick_edit", { terminal: "t2" }, terms, panes(), new Map())).toEqual([
    ["terminal.send_key", { keys: "ctrl-g", terminal: "t2" }],
  ]);
});

test("alt-a zooms neovim, or moves a zoomed tab's zoom to it", () => {
  expect(sidekickPlan("sidekick_minimize", { terminal: "t2" }, terms, panes(), new Map())).toEqual([
    ["pane.focus", { pane: "p1" }],
    ["pane.zoom", { pane: "p1" }],
  ]);
  expect(sidekickPlan("sidekick_minimize", { terminal: "t2" }, terms, panes("p2"), new Map())).toEqual([
    ["pane.focus", { pane: "p1" }],
  ]);
});

test("f8 in a claude or codex pane restarts its chat; not once another program runs there", () => {
  const chat = (agent, key) => ({ address: "t9", session: { agent, id: "s" }, program: { key } });
  const plan = (t) => sidekickPlan("sidekick_restart", { terminal: "t9" }, [t], [{ pane: "p9", terminal: "t9", tab: "c" }], new Map());
  expect(plan(chat("claude", "claude"))).toEqual([["fork.restart:t9", {}]]);
  expect(plan(chat("codex", "codex"))).toEqual([["fork.restart:t9", {}]]);
  expect(plan(chat("claude", "kv"))).toEqual([["terminal.send_key", { keys: "f8", terminal: "t9" }]]);
  expect(plan(chat("pi", "pi"))).toEqual([["terminal.send_key", { keys: "f8", terminal: "t9" }]]);
});

test("f8 on a sidekick agent restarts its neovim, elsewhere it's the program's", () => {
  expect(sidekickPlan("sidekick_restart", { terminal: "t2" }, terms, panes(), new Map())).toEqual([
    ["terminal.send_key", { keys: "f8", terminal: "t1" }],
  ]);
  expect(sidekickPlan("sidekick_restart", { terminal: "t3" }, terms, panes(), new Map())).toEqual([
    ["terminal.send_key", { keys: "f8", terminal: "t3" }],
  ]);
});

test("alt-a on an agent whose neovim isn't shown keeps the key", () => {
  const away = [{ ...agent, labels: { "sidekick.host": "t9" } }];
  expect(sidekickPlan("sidekick_minimize", { terminal: "t2" }, away, panes(), new Map())).toEqual([
    ["terminal.send_key", { keys: "alt-a", terminal: "t2" }],
  ]);
});

test("an edit from a zoomed agent unzooms, then restores the zoom (with its group)", () => {
  const restore = new Map();
  expect(sidekickPlan("editor_enter:t2:t1", null, terms, panes("p2"), restore)).toEqual([
    ["pane.zoom", { pane: "p2", mode: "off" }],
    ["pane.focus", { pane: "p1" }],
  ]);
  expect(sidekickPlan("editor_leave:t2:t1", null, terms, panes(), restore)).toEqual([
    ["pane.focus", { pane: "p2" }],
    ["pane.zoom_group", { pane: "p2", mode: "on" }],
  ]);
  expect(restore.size).toBe(0);
});

test("an edit from an unzoomed agent only moves focus", () => {
  const restore = new Map();
  expect(sidekickPlan("editor_enter:t2:t1", null, terms, panes(), restore)).toEqual([["pane.focus", { pane: "p1" }]]);
  expect(sidekickPlan("editor_leave:t2:t1", null, terms, panes(), restore)).toEqual([["pane.focus", { pane: "p2" }]]);
});

const mpanes = (...hidden) => panes().map((p) => ({ ...p, minimized: hidden.includes(p.pane) }));

test("ctrl-alt-n shows the focused tab's hidden panes", () => {
  expect(sidekickPlan("show_hidden", { terminal: "t2" }, terms, mpanes("p1", "p3"), new Map())).toEqual([
    ["pane.minimize", { pane: "p1", mode: "off" }],
  ]);
  expect(sidekickPlan("show_hidden", { terminal: "t2" }, terms, mpanes(), new Map())).toEqual([]);
});

test("on another machine the host label names that machine's terminal", () => {
  const rterms = [
    { address: "vps/t1", program: { key: "nvim" } },
    { address: "vps/t2", labels: { "sidekick.host": "t1" } },
  ];
  const rpanes = [
    { pane: "vps/p1", terminal: "vps/t1", tab: "vps/a", zoomed: false },
    { pane: "vps/p2", terminal: "vps/t2", tab: "vps/a", zoomed: true },
  ];
  expect(sidekickPlan("sidekick_edit", { terminal: "vps/t2" }, rterms, rpanes, new Map())).toEqual([
    ["terminal.send_key", { keys: "ctrl-g", terminal: "vps/t2" }],
  ]);
  expect(sidekickPlan("sidekick_restart", { terminal: "vps/t2" }, rterms, rpanes, new Map())).toEqual([
    ["terminal.send_key", { keys: "f8", terminal: "vps/t1" }],
  ]);
  expect(sidekickPlan("sidekick_minimize", { terminal: "vps/t2" }, rterms, rpanes, new Map())).toEqual([
    ["pane.focus", { pane: "vps/p1" }],
  ]);
});
