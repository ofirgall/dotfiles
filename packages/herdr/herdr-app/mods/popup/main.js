// ctrl-b e/E/n/N, c, ctrl-e, ctrl-shift-e (keys.json): a command in a floating terminal that
// closes when it exits, as the TUI's popup keys.
import { View, div } from "gpui-kit";
import { focused, home, appHome, hc, exec, openOverlay, nextCommand, notify, window } from "herdr";
import { COMMANDS, BACKGROUND, runArgs, backgroundArgs } from "./commands.js";

// zsh on macOS and Linux, pwsh on Windows (no zsh there).
const platform = () => window()?.platform;

// The app reloads saved settings, keys, layouts and mods itself; this regenerates them.
async function background(name) {
  const b = BACKGROUND[name];
  const [program, args] = backgroundArgs(name, { platform: platform() });
  const r = await exec(program, args, { timeout: 120000 });
  const tail = (r.code === 0 ? r.stdout : r.stderr || r.stdout).trim().split("\n").slice(-3).join("\n");
  notify({ title: b.title, body: tail || (r.code === 0 ? "done" : `exit ${r.code}`), level: r.code === 0 ? "success" : "error" });
}

async function open(name) {
  if (BACKGROUND[name]) return background(name);
  const f = focused();
  const args = runArgs(name, { cwd: f?.cwd ?? home(), appHome: appHome(), terminal: f?.shown ?? f?.terminal, platform: platform() });
  if (!args) return console.warn(`popup: nothing to run for "${name}"`);
  const r = await hc(args);
  const address = r.code === 0 ? JSON.parse(r.stdout)?.address : null;
  if (!address) return notify({ title: "popup", body: (r.stderr || r.stdout).trim() || `could not start ${name}`, level: "error" });
  const c = COMMANDS[name];
  // A layout overlay closes itself when its terminal ends; modal, so a stray click can't strand it.
  openOverlay({ kind: "dialog", modal: true, width: c.size, height: c.height ?? c.size, layout: { type: "block", content: { terminal: address } } });
}

// No UI: a zero-size block in the layout keeps one copy shown so it gets key commands.
export default class Popup extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        try {
          await open(name);
        } catch (e) {
          console.warn(`popup ${name}: ${e?.message ?? e}`);
        }
      }
    });
  }

  render() {
    return div();
  }
}
