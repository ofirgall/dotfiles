// new-tab.here[:<tab>] (cmd-t, the tab menu's "New tab"): tab.new beside `tab` (default: the
// focused one), opened in the worktree its agent works in when that isn't the worktree of the
// folder plain tab.new would inherit (Claude's EnterWorktree leaves its process behind).
// Its own mod, not the sidebar's: mod commands reach shown copies only, so a hidden sidebar
// (cmd-b) would take cmd-t with it.
import { View, div } from "gpui-kit";
import { agents, exec, focused, hc, nextCommand, panes, run, spaces } from "herdr";
import { newTabFolder, newTabPlan, programFolder } from "./plan.js";

async function newTab(tabId) {
  const f = focused();
  const tab = tabId ?? f?.tab ?? null;
  const space = spaces().find((s) => (s.tabs ?? []).some((t) => t.id === tab)) ?? null;
  const args = space ? { space: space.id } : {};
  const plan = newTabPlan({ tab, pane: tab === f?.tab ? f?.pane : null, agents: agents(), panes: panes() });
  if (!plan) { run("tab.new", args); return; }
  let folder = null;
  try {
    const on = space?.machine ?? null;
    const top = async (cwd) => {
      if (!cwd) return null;
      const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on, timeout: 3000 });
      return r.code === 0 ? r.stdout.trim() || null : null;
    };
    const r = await hc(["get", plan.address, "--json"]);
    const own = r.code === 0 ? programFolder(JSON.parse(r.stdout)) : "";
    const [agentTop, paneTop] = await Promise.all([top(own), top(plan.cwd)]);
    folder = newTabFolder(agentTop, paneTop);
  } catch (e) { console.warn(`new-tab: ${e?.message ?? e}`); }
  run("tab.new", folder ? { ...args, folder } : args);
}

// No UI: a zero-size block in the layout keeps one copy shown so it gets commands.
export default class NewTab extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        if (name !== "here" && !name.startsWith("here:")) { console.warn(`new-tab: unknown command "${name}"`); continue; }
        // Not awaited: a slow git or a remote machine must not hold up the next cmd-t.
        newTab(name.slice("here:".length) || null).catch((e) => console.warn(`new-tab ${name}: ${e?.message ?? e}`));
      }
    });
  }

  render() {
    return div();
  }
}
