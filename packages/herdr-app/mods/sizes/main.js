// cmd-= / cmd-- (keys.json): terminal text bigger or smaller. cmd-shift-= / cmd-shift--: the app
// (panels, sidebar, tabs) bigger or smaller with the terminal text kept as it is. cmd-0: both back
// to 100% zoom, terminal text as it shows now. Edits settings.json, which the app applies live.
import { View, div } from "gpui-kit";
import { appHome, exec, nextCommand, notify, readTextFile, writeTextFile } from "herdr";
import { appStep, describe, terminalStep } from "./sizes.js";

const STEPS = {
  "terminal-bigger": (p) => terminalStep(p, 1),
  "terminal-smaller": (p) => terminalStep(p, -1),
  "app-bigger": (p) => appStep(p, 1),
  "app-smaller": (p) => appStep(p, -1),
  // Back to zoom 100%, the terminal text as big as it shows now.
  "app-reset": (p) => ((p.zoom ?? 1) === 1 ? p : { ...p, zoom: 1, font_size: describe(p).terminal }),
};

async function apply(name) {
  const step = STEPS[name];
  if (!step) return console.warn(`sizes: unknown command "${name}"`);
  const file = `${appHome()}/settings.json`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const raw = await readTextFile(file);
    const person = raw ? JSON.parse(raw) : {};
    const next = step(person);
    if (next === person) return;
    try {
      await writeTextFile(file, JSON.stringify(next, null, 2) + "\n", raw);
      // settings.json is a link into dotfiles: the app watches its folder, so touch the link to apply now.
      await exec("touch", ["-h", file]);
      const d = describe(next);
      notify({ title: `App ${d.app}% · terminal ${d.terminal}px`, level: "info", timeout: 1500 });
      return;
    } catch (e) {
      if (attempt === 2) notify({ title: "sizes: settings.json not saved", body: String(e?.message ?? e), level: "error" });
    }
  }
}

// No UI: a zero-size block in the layout keeps one copy shown so it gets key commands.
export default class Sizes extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        try {
          await apply(name);
        } catch (e) {
          console.warn(`sizes ${name}: ${e?.message ?? e}`);
        }
      }
    });
  }

  render() {
    return div();
  }
}
