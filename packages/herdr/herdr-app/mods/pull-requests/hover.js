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

export function makeHover({ sleep, openMs = 300, switchMs = 120, closeMs = 80, detailMs = 150, detailCloseMs = 350, blocked = () => false }) {
  const over = { row: null, card: null, side: null };
  const on = { spot: null, panel: null };
  let timer = 0;
  let dtimer = 0;
  const h = {
    shown: null, // the open card's key
    armed: false, // a frame after opening: the card's width/opacity transitions run
    detail: null, // the open card's side popup
    detailArmed: false, // a frame after the side popup opens: its entrance runs

    // The pointer entered or left `key`'s trigger ("row") or its open card ("card").
    over(key, part, hovered, cx) {
      if (hovered) over[part] = key;
      else if (over[part] === key) over[part] = null;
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

    // A press: close now and cancel any pending open or close.
    close() {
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
