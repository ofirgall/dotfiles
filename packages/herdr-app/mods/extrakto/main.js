// Port of the TUI's extrakto-herdr plugin: pick a token (word, path, URL, quote, line) from the
// focused tab's terminals with fzf in a popup, then insert, copy or open it.
// Commands (keys.json): extrakto.open, extrakto.open-url, extrakto.open-path, extrakto.open-line;
// nvim-aware.extrakto runs extrakto.open outside Neovim.
import { View, div } from "gpui-kit";
import { focused, panes, terminals, home, appHome, hc, exec, run, openOverlay, closeOverlay, nextCommand, notify, readTextFile } from "herdr";
import { runArgs, targets, ended, insertion } from "./model.js";

const copy = (text) => exec("sh", ["-c", 'printf %s "$1" | pbcopy', "sh", text]);

// `hc keys` can't type shifted symbols, so an insert goes through the clipboard: paste it into
// the trigger terminal, then put the clipboard's text back.
async function insert(cx, trigger, text) {
  const old = await exec("pbpaste", []).catch(() => null);
  await copy(text);
  run("pane.focus", { terminal: trigger });
  run("terminal.paste", {});
  await cx.sleep(300);
  if (old?.code === 0) await copy(old.stdout);
}

// The open picker's terminal: a new command replaces it, so a picker left open (or one
// whose dialog went away) never blocks the next key.
let current = null;

async function open(cx, name) {
  if (current) {
    const { address, overlay } = current;
    current = null;
    await hc(["kill", address]).catch(() => {});
    try { closeOverlay(overlay); } catch {} // already closed with its terminal
  }
  const f = focused();
  const t = targets(f, panes());
  if (!t) return;
  const result = `/tmp/herdr-extrakto-${Date.now()}.json`;
  const args = runArgs(name, { script: `${appHome()}/mods/extrakto/picker.py`, read: t.read, result, cwd: f.cwd ?? home() });
  if (!args) return console.warn(`extrakto: unknown command "${name}"`);
  const r = await hc(args);
  const address = r.code === 0 ? JSON.parse(r.stdout)?.address : null;
  if (!address) return notify({ title: "extrakto", body: (r.stderr || r.stdout).trim() || "could not start the picker", level: "error" });
  // Closes itself when the picker ends; modal, so a stray click can't strand it.
  current = { address, overlay: null };
  current.overlay = openOverlay({ kind: "dialog", modal: true, width: 0.5, height: 0.5, layout: { type: "block", content: { terminal: address } } });
  while (!ended(await hc(["wait", address, "--json", "--timeout", "600"])));
  if (current?.address !== address) return; // replaced by a newer picker
  current = null;
  const text = insertion(await readTextFile(result));
  await exec("rm", ["-f", result]);
  if (text) {
    await cx.sleep(50); // let the dialog give the keyboard back first
    await insert(cx, t.trigger, text);
  }
}

// No UI: a zero-size block in the layout keeps one copy shown so it gets key commands.
export default class Extrakto extends View {
  init(_props, cx) {
    // Pickers left running when the mod reloaded have no dialog any more: end them.
    for (const t of terminals()) if (t.labels?.extrakto) hc(["kill", t.address]).catch(() => {});
    cx.spawn(async (cx) => {
      for (;;) {
        const name = await nextCommand();
        // Not awaited: the next key works while a picker is open.
        open(cx, name).catch((e) => console.warn(`extrakto ${name}: ${e?.message ?? e}`));
      }
    });
  }

  render() {
    return div();
  }
}
