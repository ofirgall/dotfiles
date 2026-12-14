// The open state of a hover card: rest on a trigger to open its card, cross onto the card to keep
// it, leave both to close it. Keys are opaque strings (one per card). Copied byte-identically into
// pull-requests/ (pull-requests/test/pr-card-sync.test.js keeps the copies equal).
//
// It lives in the view, not in a HoverCard: base's HoverCard lost its state on a press inside it.
// `sleep(ms, cx)` waits; `blocked()` (optional) suppresses opening, for a drag in progress.

export function makeHover({ sleep, openMs = 300, switchMs = 120, closeMs = 80, blocked = () => false }) {
  const over = { row: null, card: null };
  let timer = 0;
  const h = {
    shown: null, // the open card's key
    armed: false, // a frame after opening: the card's width/opacity transitions run

    // The pointer entered or left `key`'s trigger ("row") or its open card ("card").
    over(key, part, hovered, cx) {
      if (hovered) over[part] = key;
      else if (over[part] === key) over[part] = null;
      const want = over.card ?? over.row;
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
          h.arm(want, cx);
        });
      } else if (!want && h.shown) {
        later(closeMs, () => { h.shown = null; });
      }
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
      timer++;
    },
  };
  return h;
}
