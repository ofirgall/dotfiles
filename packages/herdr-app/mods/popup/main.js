// ctrl-b e/E/n/N (keys.json): ez in a floating terminal that closes when ez exits.
import { View, div } from "gpui-kit";
import { focused, home, appHome, hc, openOverlay, nextCommand, notify } from "herdr";
import { COMMANDS, runArgs } from "./commands.js";

async function open(name) {
  const args = runArgs(name, { cwd: focused()?.cwd ?? home(), appHome: appHome() });
  if (!args) return console.warn(`ez-popup: unknown command "${name}"`);
  const r = await hc(args);
  const address = r.code === 0 ? JSON.parse(r.stdout)?.address : null;
  if (!address) return notify({ title: "ez", body: (r.stderr || r.stdout).trim() || "could not start ez", level: "error" });
  const size = COMMANDS[name].size;
  // A layout overlay closes itself when its terminal ends; modal, so a stray click can't strand ez.
  openOverlay({ kind: "dialog", modal: true, width: size, height: size, layout: { type: "block", content: { terminal: address } } });
}

// No UI: a zero-size block in the layout keeps one copy shown so it gets key commands.
export default class EzPopup extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        try {
          await open(name);
        } catch (e) {
          console.warn(`ez-popup ${name}: ${e?.message ?? e}`);
        }
      }
    });
  }

  render() {
    return div();
  }
}
