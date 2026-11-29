// alt-` / alt-= / alt-- (last tab in the space) and ctrl-` (last space), as the TUI's
// herdr-last-tab and last workspace.
import { View, div } from "gpui-kit";
import { focused, spaces, run, nextCommand } from "herdr";
import { empty, record, lastTab, lastSpace } from "./model.js";

// No UI: a zero-size block in the layout keeps one copy shown so it gets key commands.
export default class History extends View {
  init(_props, cx) {
    this.h = empty();
    record(this.h, focused());
    cx.timer.every(150, () => record(this.h, focused()));
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        try {
          const f = focused();
          record(this.h, f);
          if (name === "last-tab") {
            const id = lastTab(this.h, f, (t) => spaces().some((s) => s.tabs?.some((x) => x.id === t)));
            if (id) run("tab.select", { id });
          } else if (name === "last-space") {
            const id = lastSpace(this.h, f, (s) => spaces().some((x) => x.id === s));
            if (id) run("space.select", { id });
          } else console.warn(`history: unknown command "${name}"`);
        } catch (e) {
          console.warn(`history ${name}: ${e?.message ?? e}`);
        }
      }
    });
  }

  render() {
    return div();
  }
}
