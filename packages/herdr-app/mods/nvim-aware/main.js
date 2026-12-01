import { View, div } from "gpui-kit";
import { focused, terminals, panes, run, nextCommand } from "herdr";
import { plan } from "./actions.js";
import { sidekickPlan } from "./sidekick.js";

// No UI: a zero-size block in the layout keeps one copy shown so it gets key commands.
export default class NvimAware extends View {
  init(_props, cx) {
    // Agent zoom taken off for a Sidekick prompt edit, by host terminal.
    const restore = new Map();
    cx.spawn(async (cx) => {
      for (;;) {
        const name = await nextCommand();
        let steps = null;
        try {
          steps = sidekickPlan(name, focused(), terminals(), panes(), restore);
          for (const [command, args] of steps ?? []) run(command, args);
        } catch (e) {
          console.log(`nvim-aware ${name}: ${e?.message ?? e}`);
        }
        if (steps) continue;
        const step = plan(name, focused(), terminals());
        try {
          if (step?.send) run("terminal.send_key", { keys: step.send, terminal: step.terminal });
          else if (step?.run) run(step.run[0], step.run[1]);
          else console.log(`nvim-aware: unknown command "${name}"`);
        } catch (e) {
          console.log(`nvim-aware ${name}: ${e?.message ?? e}`);
        }
      }
    });
  }

  render() {
    return div();
  }
}
