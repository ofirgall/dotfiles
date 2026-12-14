import { describe, expect, test } from "bun:test";
import { makeHover } from "../hover.js";

// A fake clock: sleep(ms) resolves when advance() passes its due time.
function rig(opts = {}) {
  let now = 0;
  const waits = [];
  const sleep = (ms) => new Promise((res) => waits.push({ at: now + ms, res }));
  const cx = { notified: 0, spawn(fn) { fn(cx); }, notify() { cx.notified++; } };
  const advance = async (ms) => {
    now += ms;
    for (const w of waits.filter((w) => w.at <= now)) { waits.splice(waits.indexOf(w), 1); w.res(); }
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { hover: makeHover({ sleep, ...opts }), cx, advance };
}

describe("makeHover", () => {
  test("rest opens after openMs, armed a frame later", async () => {
    const { hover, cx, advance } = rig();
    hover.over("a", "row", true, cx);
    await advance(299);
    expect(hover.shown).toBeNull();
    await advance(1);
    expect(hover.shown).toBe("a");
    expect(hover.armed).toBe(false);
    await advance(16);
    expect(hover.armed).toBe(true);
    expect(cx.notified).toBeGreaterThan(0);
  });

  test("a quick pass does not open", async () => {
    const { hover, cx, advance } = rig();
    hover.over("a", "row", true, cx);
    await advance(100);
    hover.over("a", "row", false, cx);
    await advance(1000);
    expect(hover.shown).toBeNull();
  });

  test("crossing onto the card keeps it open; leaving both closes", async () => {
    const { hover, cx, advance } = rig();
    hover.over("a", "row", true, cx);
    await advance(300);
    hover.over("a", "row", false, cx);
    await advance(40);
    hover.over("a", "card", true, cx);
    await advance(500);
    expect(hover.shown).toBe("a");
    hover.over("a", "card", false, cx);
    await advance(79);
    expect(hover.shown).toBe("a");
    await advance(1);
    expect(hover.shown).toBeNull();
  });

  test("switching uses switchMs", async () => {
    const { hover, cx, advance } = rig();
    hover.over("a", "row", true, cx);
    await advance(300);
    hover.over("a", "row", false, cx);
    hover.over("b", "row", true, cx);
    await advance(119);
    expect(hover.shown).toBe("a");
    await advance(1);
    expect(hover.shown).toBe("b");
  });

  test("a stale timer is ignored", async () => {
    const { hover, cx, advance } = rig();
    hover.over("a", "row", true, cx);
    await advance(200);
    hover.over("a", "row", false, cx);
    hover.over("b", "row", true, cx);
    await advance(100); // a's timer is due, but b's token replaced it
    expect(hover.shown).toBeNull();
    await advance(200);
    expect(hover.shown).toBe("b");
  });

  test("close() cancels pending timers and closes now", async () => {
    const { hover, cx, advance } = rig();
    hover.over("a", "row", true, cx);
    hover.close();
    await advance(1000);
    expect(hover.shown).toBeNull();
    hover.over("a", "row", true, cx);
    await advance(300);
    hover.close();
    expect(hover.shown).toBeNull();
    expect(hover.armed).toBe(false);
  });

  test("blocked() keeps it from opening", async () => {
    let drag = true;
    const { hover, cx, advance } = rig({ blocked: () => drag });
    hover.over("a", "row", true, cx);
    await advance(500);
    expect(hover.shown).toBeNull();
    drag = false;
    hover.over("a", "row", true, cx);
    await advance(300);
    expect(hover.shown).toBe("a");
  });
});
