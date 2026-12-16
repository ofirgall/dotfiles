import { describe, expect, test } from "bun:test";
import { makeHover, keyDismiss } from "../hover.js";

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

  describe("side popup", () => {
    const opened = async () => {
      const r = rig();
      r.hover.over("a", "row", true, r.cx);
      await r.advance(316);
      r.hover.over("a", "card", true, r.cx);
      r.hover.over("a", "row", false, r.cx);
      return r;
    };

    test("rest on a spot opens it, armed a frame later even when the pointer enters it then", async () => {
      const { hover, cx, advance } = await opened();
      hover.overDetail("a", "checks", "spot", true, cx);
      await advance(150);
      expect(hover.detail).toBe("checks");
      expect(hover.detailArmed).toBe(false);
      hover.overDetail("a", "checks", "spot", false, cx);
      hover.overDetail("a", "checks", "panel", true, cx);
      await advance(16);
      expect(hover.detailArmed).toBe(true);
    });

    test("crossing another spot on the way to the popup neither closes nor swaps it", async () => {
      const { hover, cx, advance } = await opened();
      hover.overDetail("a", "threads:bob", "spot", true, cx);
      await advance(170);
      hover.overDetail("a", "threads:bob", "spot", false, cx);
      await advance(20);
      hover.overDetail("a", "threads:bot", "spot", true, cx);
      await advance(70);
      hover.overDetail("a", "threads:bot", "spot", false, cx);
      await advance(90);
      expect(hover.detail).toBe("threads:bob");
      hover.overDetail("a", "threads:bob", "panel", true, cx);
      await advance(1000);
      expect(hover.detail).toBe("threads:bob");
      expect(hover.detailArmed).toBe(true);
    });

    test("crossing from the card onto the popup keeps both", async () => {
      const { hover, cx, advance } = await opened();
      hover.overDetail("a", "checks", "spot", true, cx);
      await advance(170);
      hover.overDetail("a", "checks", "spot", false, cx);
      hover.over("a", "card", false, cx);
      await advance(40);
      hover.overDetail("a", "checks", "panel", true, cx);
      await advance(500);
      expect(hover.shown).toBe("a");
      expect(hover.detail).toBe("checks");
      hover.overDetail("a", "checks", "panel", false, cx);
      await advance(500);
      expect(hover.shown).toBeNull();
      expect(hover.detail).toBeNull();
    });
  });
});

describe("dismissal", () => {
  const open = async (hover, cx, advance, key = "a") => { hover.over(key, "row", true, cx); await advance(300); };

  test("a repeated entered after close() stays closed; leaving and returning opens", async () => {
    const { hover, cx, advance } = rig();
    await open(hover, cx, advance);
    hover.close();
    hover.close(); // press, then its click: the dismissed row survives
    hover.over("a", "row", true, cx);
    await advance(1000);
    expect(hover.shown).toBeNull();
    hover.over("a", "row", false, cx);
    hover.over("a", "row", true, cx);
    await advance(300);
    expect(hover.shown).toBe("a");
  });

  test("a press inside the card: the next row opens its own card, not the closed one", async () => {
    const { hover, cx, advance } = rig();
    await open(hover, cx, advance);
    hover.over("a", "row", false, cx);
    hover.over("a", "card", true, cx);
    hover.close();
    hover.over("a", "card", false, cx);
    hover.over("b", "row", true, cx);
    await advance(300);
    expect(hover.shown).toBe("b");
  });

  test("nested rows (a PR token in its space's row) are dismissed together, whichever re-enters first", async () => {
    for (const order of [["space", "pr"], ["pr", "space"]]) {
      const { hover, cx, advance } = rig();
      hover.over("space", "row", true, cx);
      await open(hover, cx, advance, "pr");
      expect(hover.shown).toBe("pr");
      hover.close();
      for (const key of order) hover.over(key, "row", true, cx);
      await advance(1000);
      expect(hover.shown).toBeNull();
      // Off the token and back on it, still inside the space's row: the token's card opens.
      hover.over("pr", "row", false, cx);
      hover.over("pr", "row", true, cx);
      await advance(300);
      expect(hover.shown).toBe("pr");
    }
  });

  test("another row opens its card while the first stays dismissed until left", async () => {
    const { hover, cx, advance } = rig();
    await open(hover, cx, advance);
    hover.close();
    await open(hover, cx, advance, "b");
    expect(hover.shown).toBe("b");
  });

  test("close() before the card opens keeps it closed", async () => {
    const { hover, cx, advance } = rig();
    hover.over("a", "row", true, cx);
    await advance(100);
    hover.close();
    await advance(1000);
    expect(hover.shown).toBeNull();
    hover.over("a", "row", true, cx);
    await advance(1000);
    expect(hover.shown).toBeNull();
  });
});

describe("keyDismiss", () => {
  // A host whose nextKey() resolves all outstanding waits on press().
  function host(opts = {}) {
    let waits = [];
    let calls = 0;
    const nextKey = () => { calls++; return new Promise((res, rej) => waits.push({ res, rej })); };
    const { hover, cx, advance } = rig({ onEnter: (cx) => keys.arm(cx) });
    const keys = keyDismiss({ nextKey: opts.absent ? undefined : nextKey, close: () => hover.close(), open: () => Boolean(hover.shown) });
    const press = async () => { const w = waits; waits = []; w.forEach((x) => x.res(null)); await advance(0); };
    return { hover, cx, advance, press, calls: () => calls, reject: async () => { waits.forEach((x) => x.rej(new Error("cancelled"))); waits = []; await advance(0); } };
  }

  test("a key closes the open card, redrawing once; a burst is one close and one wait", async () => {
    const h = host();
    h.hover.over("a", "row", true, h.cx);
    h.hover.over("a", "row", false, h.cx);
    h.hover.over("a", "row", true, h.cx);
    h.hover.over("b", "row", true, h.cx);
    expect(h.calls()).toBe(1);
    await h.advance(300);
    expect(h.hover.shown).toBe("b");
    const n = h.cx.notified;
    for (let i = 0; i < 10; i++) await h.press();
    expect(h.hover.shown).toBeNull();
    expect(h.cx.notified).toBe(n + 1);
    expect(h.calls()).toBe(1);
    // the dismissed row's re-entry does not arm again, and stays closed
    h.hover.over("b", "row", true, h.cx);
    await h.advance(1000);
    expect(h.calls()).toBe(1);
    expect(h.hover.shown).toBeNull();
  });

  test("a key cancels a card that is only pending, with no redraw", async () => {
    const h = host();
    h.hover.over("a", "row", true, h.cx);
    await h.advance(100);
    const n = h.cx.notified;
    await h.press();
    await h.advance(1000);
    expect(h.hover.shown).toBeNull();
    expect(h.cx.notified).toBe(n);
  });

  test("entering a row after a key arms a new wait", async () => {
    const h = host();
    h.hover.over("a", "row", true, h.cx);
    await h.press();
    h.hover.over("b", "row", true, h.cx);
    expect(h.calls()).toBe(2);
  });

  test("a rejected wait neither throws nor sticks", async () => {
    const h = host();
    h.hover.over("a", "row", true, h.cx);
    await h.reject();
    h.hover.over("b", "row", true, h.cx);
    expect(h.calls()).toBe(2);
  });

  test("an app without the call is a no-op", async () => {
    const h = host({ absent: true });
    h.hover.over("a", "row", true, h.cx);
    await h.advance(300);
    expect(h.hover.shown).toBe("a");
  });
});
