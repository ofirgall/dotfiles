// cmd-= / cmd-- (keys.json): terminal text bigger or smaller. cmd-shift-= / cmd-shift--: the app
// (panels, sidebar, tabs) bigger or smaller with the terminal text kept as it is. cmd-0: both back
// to the defaults (settings.json's). cmd-shift-0: make what shows now the default.
// The steps last until Herdr quits (app.size): only the save writes settings.json.
import { View, div } from "gpui-kit";
import { nextCommand, notify, run, settings } from "herdr";
import { DEFAULT_FONT_SIZE, appStep, describe, terminalStep } from "./sizes.js";

const STEPS = {
  "terminal-bigger": (p) => terminalStep(p, 1),
  "terminal-smaller": (p) => terminalStep(p, -1),
  "app-bigger": (p) => appStep(p, 1),
  "app-smaller": (p) => appStep(p, -1),
};

// What the app runs with now: the zoom and the terminals' font size (px at zoom 1).
const current = () => {
  const s = settings() ?? {};
  return { zoom: typeof s.zoom === "number" ? s.zoom : 1, font_size: typeof s.font_size === "number" ? s.font_size : DEFAULT_FONT_SIZE };
};

function apply(name) {
  if (name === "app-reset") {
    run("app.zoom_reset");
    return notify({ title: "Sizes back to the default", level: "info", timeout: 1500 });
  }
  if (name === "save") {
    run("app.zoom_save");
    const d = describe(current());
    return notify({ title: `Default size: app ${d.app}% · terminal ${d.terminal}px`, level: "info", timeout: 2000 });
  }
  const step = STEPS[name];
  if (!step) return console.warn(`sizes: unknown command "${name}"`);
  const now = current(), next = step(now);
  if (next === now) return;
  run("app.size", { zoom: next.zoom, font_size: next.font_size });
  const d = describe(next);
  notify({ title: `App ${d.app}% · terminal ${d.terminal}px`, level: "info", timeout: 1500 });
}

// No UI: a zero-size block in the layout keeps one copy shown so it gets key commands.
export default class Sizes extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        try {
          apply(name);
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
