// The open state of a hover card: rest on a trigger to open its card, cross onto the card to keep
// it, leave both to close it. Keys are opaque strings (one per card). Copied byte-identically into
// pull-requests/ (pull-requests/test/pr-card-sync.test.js keeps the copies equal).
//
// It lives in the view, not in a HoverCard: base's HoverCard lost its state on a press inside it.
// `sleep(ms, cx)` waits; `blocked()` (optional) suppresses opening, for a drag in progress.
//
// An open card can show one side popup (`detail`, a name of the card's choosing): rest on a spot
// of the card ("spot") to open it (or switch to it), cross onto the popup ("panel") to keep it;
// it closes `detailCloseMs` after the pointer left both, time enough to cross the card. The popup lies
// outside the card, so being on it counts as being on the card ("side").
//
// close() (a press or key) dismisses the rows under the pointer: each stays closed until the pointer
// leaves it. Rows, as a PR's token lies inside its space's or agent's row. The host drops a hover exit made by a press or key while the pointer is still
// inside, so a second "entered" for the same row means nothing, and a pointer moved a little must
// not reopen the card. `onEnter(cx)` (optional) runs when the pointer enters a row that may open.

export function makeHover({ sleep, openMs = 300, switchMs = 120, closeMs = 80, detailMs = 150, detailCloseMs = 350, blocked = () => false, onEnter }) {
  const over = { row: null, card: null, side: null };
  const on = { spot: null, panel: null };
  let timer = 0;
  let dtimer = 0;
  const rows = new Set(); // every row the pointer is on (they nest; over.row is the last entered)
  const dismissed = new Set(); // those of them close() closed
  const h = {
    shown: null, // the open card's key
    armed: false, // a frame after opening: the card's width/opacity transitions run
    detail: null, // the open card's side popup
    detailArmed: false, // a frame after the side popup opens: its entrance runs

    // The pointer entered or left `key`'s trigger ("row") or its open card ("card").
    over(key, part, hovered, cx) {
      if (hovered) {
        if (part === "row") {
          rows.add(key);
          if (dismissed.has(key)) return;
        }
        over[part] = key;
        if (part === "row") onEnter?.(cx);
      } else {
        if (part === "row") { rows.delete(key); dismissed.delete(key); }
        if (over[part] === key) over[part] = null;
      }
      const want = over.side ?? over.card ?? over.row;
      const mine = ++timer;
      // `fn` gets the timer's own cx: the hover's is no longer valid by then.
      const later = (ms, fn) => cx.spawn(async (cx) => {
        await sleep(ms, cx);
        if (mine === timer) { fn(cx); cx.notify(); }
      });
      if (want && want !== h.shown && !blocked()) {
        later(h.shown ? switchMs : openMs, (cx) => {
          if (blocked()) return;
          h.shown = want;
          h.detail = null;
          h.arm(want, cx);
        });
      } else if (!want && h.shown) {
        later(closeMs, () => { h.shown = null; h.detail = null; });
      }
    },

    // The pointer entered or left a spot of `key`'s card that opens the side popup `name`
    // ("spot"), or that popup itself ("panel").
    overDetail(key, name, part, hovered, cx) {
      if (part === "panel") h.over(key, "side", hovered, cx);
      if (hovered) on[part] = name;
      else if (on[part] === name) on[part] = null;
      const want = h.shown === key ? on.panel ?? on.spot : null;
      if (want === h.detail) { dtimer++; return; }
      const mine = ++dtimer;
      cx.spawn(async (cx) => {
        // Generous on the way out and on a switch: the pointer crosses the card (and other spots)
        // to reach the popup, and must not close or swap it on the way.
        await sleep(want ? detailMs : detailCloseMs, cx);
        if (mine !== dtimer || h.shown !== key) return;
        h.detail = want;
        h.detailArmed = false;
        cx.notify();
        if (!want) return;
        // Armed by which popup is open, not by the timer: a hover that settles nothing (the
        // pointer entering the popup that just opened) must not cancel its entrance.
        await sleep(16, cx);
        if (h.shown === key && h.detail === want) { h.detailArmed = true; cx.notify(); }
      });
    },

    // The open card's entrance: drawn unarmed, then armed a frame later.
    arm(key, cx) {
      h.armed = false;
      cx.spawn(async (cx) => {
        await sleep(16, cx);
        if (h.shown === key) { h.armed = true; cx.notify(); }
      });
    },

    // A press or key: close now, cancel any pending open or close, and keep the rows under
    // the pointer closed until it leaves them.
    close() {
      for (const key of rows) dismissed.add(key);
      over.row = over.card = over.side = null;
      on.spot = on.panel = null;
      h.shown = null;
      h.armed = false;
      h.detail = null;
      h.detailArmed = false;
      timer++;
      dtimer++;
    },
  };
  return h;
}

// Close on the next key press (the host's one-shot `nextKey()`, a promise; absent on an older app).
// `arm(cx)` asks for it unless a wait is outstanding; `open()`: whether a card is shown; the
// redraw only follows a card that was. One per mod, shared by its controllers.
export function keyDismiss({ nextKey, close, open }) {
  let waiting = false;
  return {
    arm(cx) {
      if (waiting) return;
      let p;
      try { p = nextKey?.(); } catch { return; }
      if (typeof p?.then !== "function") return;
      waiting = true;
      try {
        cx.spawn(async (cx) => {
          try { await p; } catch { return; } finally { waiting = false; }
          const was = open();
          close();
          if (was) cx.notify();
        });
      } catch { waiting = false; }
    },
  };
}
