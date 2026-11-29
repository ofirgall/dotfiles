import { View, div } from "gpui-kit";
import { focused, terminals, run, nextCommand } from "herdr";
import { plan } from "./actions.js";

// No UI: a zero-size block in the layout keeps one copy shown so it gets key commands.
export default class NvimAware extends View {
  init(_props, cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const name = await nextCommand();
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
