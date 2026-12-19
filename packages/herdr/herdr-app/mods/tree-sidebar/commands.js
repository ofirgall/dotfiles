// Mod commands (keys.json "tree-sidebar.<name>") turned into actions. Pure.
import { agentKey, spaceKey } from "./tree.js";
import { groupOf } from "./agent-model/space-meta.js";
import { stepChats } from "./agent-model/conversations.js";
import { agentNumbers, currentEntry, entries, moveAction, spaceForJump, step, visibleAgents } from "./numbering.js";

const SIMPLE = new Set([
  "next-agent", "prev-agent", "next-entry", "prev-entry", "move-up", "move-down",
  "move-space-up", "move-space-down", "next-tab", "prev-tab",
  "toggle-skip", "toggle-minimize", "toggle-subagents", "toggle-history",
  "new-group", "move-space-to-group", "toggle-group-collapse", "toggle-group-minimize",
]);

/** "space-3" -> { type: "space", n: 3 }, "next-entry" -> { type: "next-entry" }, else null. */
export function parseCommand(str) {
  if (typeof str !== "string") return null;
  const s = str.trim();
  let m = /^space-([0-9])$/.exec(s);
  if (m) return { type: "space", n: Number(m[1]) };
  m = /^agent-([0-9])$/.exec(s);
  if (m) return { type: "agent", n: Number(m[1]) || 10 }; // agent-0 is the tenth, drawn as 0
  return SIMPLE.has(s) ? { type: s } : null;
}

const STEP_KEYS = new Set(["next-agent", "prev-agent", "next-entry", "prev-entry"]);

const select = (e) => (e.kind === "space"
  ? [{ run: ["space.select", { id: e.id }] }, { reveal: spaceKey(e.id) }]
  : [{ run: ["agent.focus", { terminal: e.address }] }, { reveal: agentKey(e.address) }]);

/**
 * planCommand(cmd, model) -> Action[]
 * model = { tree, strip?: the published card strip (tree-sidebar.card-strip; with chats: next-tab / prev-tab step it), chats?: { order, focused } (Chats mode: the four next/previous keys step these running chat rows), skip: Set|array of space ids, focused?: { agent, space }, jumpTree?: the tree with
 *          group nodes, as drawn, that space numbers are counted over (default: tree), meta?: the
 *          space-meta doc (the group commands read the focused space's group from it) }
 * Action = { run: [name, args] } | { peekGroup: groupId } | { newGroup: machine|null } | { moveSpaceToGroup: spaceId }
 *        | { toggleGroupCollapse: groupId } | { toggleGroupMinimize: groupId } | { toggleSkip: spaceId } | { toggleMinimize: spaceId } | { toggleSubagents: address }
 *        | { toggleHistory: address } | { reveal: rowKey }
 */
export function planCommand(cmd, model) {
  if (!cmd || !model) return [];
  // Chats mode (`model.chats` = { order: running chat rows in list order, focused: the focused terminal | null }): the four
  // next/previous keys step the chats, wrapping; the spaces tree is not on screen.
  if (model.chats && STEP_KEYS.has(cmd.type)) {
    const row = stepChats(model.chats.order, model.chats.focused, cmd.type.startsWith("next") ? 1 : -1, (r, t) => r.terminal === t);
    return row ? [{ run: ["agent.focus", { terminal: row.terminal }] }, { reveal: `chat:${row.id}` }] : [];
  }
  // The tab keys: in Chats mode with a card strip holding the focused chat, step its chats (wrapping); else the space's tabs.
  if (cmd.type === "next-tab" || cmd.type === "prev-tab") {
    const dir = cmd.type === "next-tab" ? 1 : -1;
    const strip = model.chats && model.strip;
    // The strip is for the terminal focused when it was published: a stale one falls back to the tabs.
    if (strip && Array.isArray(strip.chats) && strip.focus != null && strip.terminal === model.chats.focused && strip.chats.some((c) => c.id === strip.focus)) {
      const row = stepChats(strip.chats, strip.focus, dir, (c, id) => c.id === id);
      if (row) return [{ run: ["agent.focus", { terminal: row.terminal }] }, { reveal: `chat:${row.id}` }];
    }
    return [{ run: [dir > 0 ? "tab.next" : "tab.prev"] }];
  }
  if (!Array.isArray(model.tree)) return [];
  const { tree, skip, focused } = model;
  const list = entries(tree);
  const current = currentEntry(tree, focused);
  const focusedAgent = current && current.kind === "agent" ? current.address : null;
  switch (cmd.type) {
    case "space": {
      // A collapsed group holds a slot too: jumping there peeks into the group.
      const id = spaceForJump(model.jumpTree ?? tree, skip, cmd.n);
      if (id && typeof id === "object") return [{ peekGroup: id.id }];
      return id ? select({ kind: "space", id }) : [];
    }
    case "agent": {
      const address = [...agentNumbers(tree, skip)].find(([, n]) => n === cmd.n)?.[0];
      const a = address && visibleAgents(tree).find((x) => x.address === address);
      return a ? select({ kind: "agent", address: a.address, space: a.space }) : [];
    }
    case "next-agent":
    case "prev-agent": {
      const e = step(list, current, cmd.type === "next-agent" ? 1 : -1, { agentsOnly: true, focusedAgent });
      return e ? select(e) : [];
    }
    case "next-entry":
    case "prev-entry": {
      const e = step(list, current, cmd.type === "next-entry" ? 1 : -1, { focusedAgent });
      return e ? select(e) : [];
    }
    case "move-up":
    case "move-down": {
      const m = moveAction(tree, current, cmd.type === "move-down" ? 1 : -1);
      return m ? [{ run: m.run }, ...(m.rest || []).map((run) => ({ run }))] : [];
    }
    case "move-space-up":
    case "move-space-down": {
      // The focused space, even when one of its agents is focused.
      const id = current ? (current.kind === "space" ? current.id : current.space) : null;
      const m = id && moveAction(tree, { kind: "space", id }, cmd.type === "move-space-down" ? 1 : -1);
      return m ? [{ run: m.run }, ...(m.rest || []).map((run) => ({ run }))] : [];
    }
    case "toggle-skip": {
      const id = current ? (current.kind === "space" ? current.id : current.space) : tree.find((s) => s.active)?.id;
      return id ? [{ toggleSkip: id }] : [];
    }
    case "toggle-minimize": {
      const id = current ? (current.kind === "space" ? current.id : current.space) : tree.find((s) => s.active)?.id;
      return id ? [{ toggleMinimize: id }] : [];
    }
    case "new-group":
    case "move-space-to-group":
    case "toggle-group-collapse":
    case "toggle-group-minimize": {
      // The focused space (when an agent is focused, its space), else the active one.
      const id = current ? (current.kind === "space" ? current.id : current.space) : tree.find((s) => s.active)?.id;
      const node = id && tree.find((s) => s.id === id);
      if (!node) return [];
      if (cmd.type === "new-group") return [{ newGroup: node.machine ?? null }];
      if (cmd.type === "move-space-to-group") return [{ moveSpaceToGroup: id }];
      // Ungrouped has no collapse or minimize state: nothing to toggle.
      const gid = groupOf(model.meta, tree, id);
      if (!gid) return [];
      return [cmd.type === "toggle-group-collapse" ? { toggleGroupCollapse: gid } : { toggleGroupMinimize: gid }];
    }
    case "toggle-subagents":
      return focusedAgent ? [{ toggleSubagents: focusedAgent }] : [];
    case "toggle-history":
      return focusedAgent ? [{ toggleHistory: focusedAgent }] : [];
    default:
      return [];
  }
}
