import { beforeEach, describe, expect, test } from "bun:test";
import { host, byId, idsOf, texts, makeCx } from "./fake-host.js";

const { default: NewSpace } = await import("../main.js");

const AGENTS = [
  { key: "claude", name: "Claude", installed: true, run: ["claude"], icon: "icons/claude.svg", tint: true },
  { key: "codex", name: "Codex", installed: true, run: ["codex"], icon: "icons/codex.svg", tint: true },
];
const DRIFT = { id: "s1", name: "drift-api", folder: "/w/drift-api", tabs: [] };

function open(p, { spaces = [DRIFT], agents = AGENTS } = {}) {
  host.props = { overlay: "ov", ...p };
  host.spaces = spaces;
  host.runs = [];
  const cx = makeCx();
  const v = new NewSpace();
  v.init({}, cx);
  v.agentList = agents;
  v.onNewSpace = "";
  return { v, cx };
}
const view = (v, cx) => v.render(cx);

describe("new-space chat mode", () => {
  beforeEach(() => { host.runs = []; host.closed = []; });

  test("title, message box first and focused, agent tiles only", () => {
    const { v, cx } = open({ mode: "chat", folder: "/w/drift-api", machine: "" });
    const tree = view(v, cx);
    expect(texts(tree)).toContain("New chat");
    expect(texts(tree)).not.toContain("New space");
    const t = texts(tree);
    expect(t.indexOf("What should it do?")).toBeGreaterThan(-1);
    expect(t.indexOf("What should it do?")).toBeLessThan(t.indexOf("Which agent?"));
    expect(idsOf(tree, "ns-tile-").sort()).toEqual(["ns-tile-claude", "ns-tile-codex"]); // no terminal tile
    expect(v.task.focused).toBeGreaterThan(0);
    expect(v.search.focused).toBe(0);
    cx.timers.forEach(([, f]) => f());
    expect(v.search.focused).toBe(0);
  });

  test("plain mode is unchanged: Terminal tile, title, search focused", () => {
    const { v, cx } = open({ folder: "/w/drift-api", machine: "" });
    const tree = view(v, cx);
    expect(texts(tree)).toContain("New space");
    expect(idsOf(tree, "ns-tile-")).toContain("ns-tile-terminal");
    expect(v.search.focused).toBeGreaterThan(0);
  });

  test("hint names the open space, or a new space", () => {
    const a = open({ mode: "chat", folder: "/w/drift-api", machine: "" });
    expect(texts(view(a.v, a.cx)).join(" ")).toContain("Opens as: New tab in drift-api");
    const b = open({ mode: "chat", folder: "/w/other", machine: "" });
    expect(texts(view(b.v, b.cx)).join(" ")).toContain("Opens as: New space");
  });

  test("Create runs tab.new in the matching space with the agent and message, focused", () => {
    const { v, cx } = open({ mode: "chat", folder: "/w/drift-api", machine: "" });
    v.task.set_value("fix the flaky test");
    v.create(cx);
    expect(host.runs).toEqual([["tab.new", { space: "s1", folder: "/w/drift-api", argv: ["claude"], task: "fix the flaky test", focus: true }]]);
    expect(host.closed.length).toBe(1);
  });

  test("Create with no open space makes a new space running the agent", () => {
    const { v, cx } = open({ mode: "chat", folder: "/w/other", machine: "" });
    v.task.set_value("hello");
    v.create(cx);
    expect(host.runs).toEqual([["space.new", { folder: "/w/other", machine: "", argv: ["claude"], task: "hello" }]]);
  });

  test("a space of another machine does not match", () => {
    const { v, cx } = open({ mode: "chat", folder: "/w/drift-api", machine: "vps" }, { spaces: [{ ...DRIFT, machine: null }] });
    v.create(cx);
    expect(host.runs[0][0]).toBe("space.new");
  });

  test("the plain dialog still makes a space for the same folder", () => {
    const { v, cx } = open({ folder: "/w/drift-api", machine: "" });
    v.create(cx);
    expect(host.runs[0][0]).toBe("space.new");
  });

  test("no agent installed: Create stays disabled and says why", () => {
    const { v, cx } = open({ mode: "chat", folder: "/w/drift-api", machine: "" }, { agents: [] });
    const tree = view(v, cx);
    expect(idsOf(tree, "ns-tile-")).toEqual([]);
    expect(texts(tree).join(" ")).toContain("No agent is installed");
  });
});
