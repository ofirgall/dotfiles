// ctrl-b m (keys.json): notify when the focused terminal's current zsh command finishes,
// as herdr-notify did in the TUI. No UI: a zero-size block keeps one copy shown for keys.
// A watched terminal carries the label herdr.watch=1 (agent-model/notify.js: the sidebar, the tab bar and
// the phone read it); the old shared("notify.watched") list is moved into labels once at start.
import { View, div } from "gpui-kit";
import { focused, terminals, panes, spaces, home, exec, hc, notify, nextCommand, shared, setShared, run } from "herdr";
import { SHARED_KEY, poll } from "./model.js";
import { DONE, CMD, WATCH_LABEL, isWatched, stateDir, sentinel, titleFor, body } from "./agent-model/notify.js";

// The terminals carrying herdr.watch (this computer's and others').
const watched = () => terminals().filter((t) => isWatched(t.labels)).map((t) => t.address);

// The legacy shared list, written as labels once; what it held is gone from the shared value afterwards.
async function migrateWatched(cx) {
  const old = Array.isArray(shared(SHARED_KEY)) ? shared(SHARED_KEY) : [];
  if (!old.length) return;
  // The terminal list may still be loading at start: without it every old watch would look dead.
  for (let i = 0; i < 20 && !terminals().length; i++) await cx.sleep(500);
  const live = new Set(terminals().map((t) => t.address));
  for (const a of old) if (live.has(a)) await hc(["label", a, `${WATCH_LABEL}=1`]).catch(() => {});
  setShared(SHARED_KEY, []);
}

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
    await hc(["label", t, `${WATCH_LABEL}=`]);
    await exec("rm", ["-f", file]);
    return notify({ title: "Notify", body: `Stopped watching ${t}.`, timeout: 2000 });
  }
  const r = await exec("sh", ["-c", 'mkdir -p "$1" && : > "$2"', "sh", stateDir(home()), file]);
  if (r.code !== 0) return notify({ title: "Notify", body: r.stderr.trim() || "could not watch", level: "error" });
  await hc(["label", t, `${WATCH_LABEL}=1`]);
  notify({ title: "Notify", body: `Watching ${t}: you'll be told when its command finishes.`, timeout: 2000 });
}

export default class Notify extends View {
  init(_props, cx) {
    this.missing = {};
    this.held = new Map(); // terminal -> until when its finished command counts as reported (its labels clear asynchronously)
    cx.spawn((cx) => migrateWatched(cx).catch((e) => console.warn(`notify: moving the watch list: ${e?.message ?? e}`)));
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
    const now = Date.now();
    const done = step.done.filter((d) => !(this.held.get(d.terminal) > now));
    // A terminal that ended keeps its label: clean up once, then leave it.
    const gone = step.gone.filter((a) => !(this.held.get(a) > now));
    if (!done.length && !gone.length) return;
    for (const a of gone) {
      this.held.set(a, now + 3600000);
      const file = sentinel(home(), a);
      if (file) exec("rm", ["-f", file]).catch(() => {});
      hc(["label", a, `${WATCH_LABEL}=`]).catch(() => {});
    }
    for (const d of done) {
      this.held.set(d.terminal, now + 5000);
      const title = titleFor(d.terminal, panes(), spaces());
      const text = body(d.cmd, d.status);
      notify({
        title,
        body: text,
        level: d.status === "0" ? "success" : "error",
        action: { name: "pane.focus", args: { terminal: d.terminal } },
      });
      osNotify(title, text);
      hc(["label", d.terminal, `${DONE}=`, `${CMD}=`, `${WATCH_LABEL}=`]).catch(() => {});
    }
  }

  render() {
    return div();
  }
}
