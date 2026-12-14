// Mod commands (keys.json "tree-sidebar.<name>") turned into actions. Pure.
import { agentKey, spaceKey } from "./tree.js";
import { agentNumbers, currentEntry, entries, moveAction, spaceForJump, step, visibleAgents } from "./numbering.js";

const SIMPLE = new Set([
  "next-agent", "prev-agent", "next-entry", "prev-entry", "move-up", "move-down",
  "move-space-up", "move-space-down",
  "toggle-skip", "toggle-minimize", "toggle-subagents", "toggle-history",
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

const select = (e) => (e.kind === "space"
  ? [{ run: ["space.select", { id: e.id }] }, { reveal: spaceKey(e.id) }]
  : [{ run: ["agent.focus", { terminal: e.address }] }, { reveal: agentKey(e.address) }]);

/**
 * planCommand(cmd, model) -> Action[]
 * model = { tree, skip: Set|array of space ids, focused?: { agent, space } }
 * Action = { run: [name, args] } | { toggleSkip: spaceId } | { toggleMinimize: spaceId } | { toggleSubagents: address }
 *        | { toggleHistory: address } | { reveal: rowKey }
 */
export function planCommand(cmd, model) {
  if (!cmd || !model || !Array.isArray(model.tree)) return [];
  const { tree, skip, focused } = model;
  const list = entries(tree);
  const current = currentEntry(tree, focused);
  const focusedAgent = current && current.kind === "agent" ? current.address : null;
  switch (cmd.type) {
    case "space": {
      const id = spaceForJump(tree, skip, cmd.n);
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
    case "toggle-subagents":
      return focusedAgent ? [{ toggleSubagents: focusedAgent }] : [];
    case "toggle-history":
      return focusedAgent ? [{ toggleHistory: focusedAgent }] : [];
    default:
      return [];
  }
}
