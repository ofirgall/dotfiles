// ctrl-b m (keys.json): notify when the focused terminal's current zsh command finishes,
// as herdr-notify did in the TUI. No UI: a zero-size block keeps one copy shown for keys.
// shared("notify.watched") lists the watched terminal addresses (for a sidebar mark).
import { View, div } from "gpui-kit";
import { focused, terminals, panes, spaces, home, exec, hc, notify, nextCommand, shared, setShared, run } from "herdr";
import { SHARED_KEY, poll } from "./model.js";
import { DONE, CMD, stateDir, sentinel, titleFor, body } from "./agent-model/notify.js";

const watched = () => (Array.isArray(shared(SHARED_KEY)) ? shared(SHARED_KEY) : []);

async function osNotify(title, text) {
  try {
    await exec("notify-macos", ["-u", "critical", title, text]);
  } catch {
    await exec("osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, text]).catch(() => {});
  }
}

async function toggle() {
  const t = focused()?.terminal;
  const file = sentinel(home(), t);
  if (!file) return notify({ title: "Notify", body: t ? "Only terminals on this computer can be watched." : "Focus a terminal to watch.", level: "warning" });
  const list = watched();
  if (list.includes(t)) {
    setShared(SHARED_KEY, list.filter((a) => a !== t));
    await exec("rm", ["-f", file]);
    return notify({ title: "Notify", body: `Stopped watching ${t}.`, timeout: 2000 });
  }
  const r = await exec("sh", ["-c", 'mkdir -p "$1" && : > "$2"', "sh", stateDir(home()), file]);
  if (r.code !== 0) return notify({ title: "Notify", body: r.stderr.trim() || "could not watch", level: "error" });
  setShared(SHARED_KEY, [...list, t]);
  notify({ title: "Notify", body: `Watching ${t}: you'll be told when its command finishes.`, timeout: 2000 });
}

export default class Notify extends View {
  init(_props, cx) {
    this.missing = {};
    cx.spawn(async () => {
      for (;;) {
        const name = await nextCommand();
        try {
          if (name === "toggle") await toggle();
          else console.warn(`notify: unknown command "${name}"`);
        } catch (e) {
          console.warn(`notify ${name}: ${e?.message ?? e}`);
        }
      }
    });
    cx.timer.every(1000, () => this.tick());
  }

  tick() {
    const list = watched();
    if (!list.length) return;
    const step = poll(list, terminals(), this.missing);
    this.missing = step.missing;
    if (!step.done.length && !step.gone.length) return;
    setShared(SHARED_KEY, step.watched);
    for (const a of step.gone) {
      const file = sentinel(home(), a);
      if (file) exec("rm", ["-f", file]).catch(() => {});
    }
    for (const d of step.done) {
      const title = titleFor(d.terminal, panes(), spaces());
      const text = body(d.cmd, d.status);
      notify({
        title,
        body: text,
        level: d.status === "0" ? "success" : "error",
        action: { name: "pane.focus", args: { terminal: d.terminal } },
      });
      osNotify(title, text);
      hc(["label", d.terminal, `${DONE}=`, `${CMD}=`]).catch(() => {});
    }
  }

  render() {
    return div();
  }
}
