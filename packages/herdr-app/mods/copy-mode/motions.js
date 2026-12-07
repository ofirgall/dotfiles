// Pure copy-mode logic over a terminal buffer: { total, row(r) -> { chars, wrapped } | null }.
// `chars` has one entry per screen column: the cell's text ("" for an empty cell), or null for the
// right half of a wide character. Positions are { row, col } as in terminal.select.

/** One row from terminalRows into per-column chars (wide spacers are omitted there, so put them back). */
export function rowChars(row) {
  const chars = [];
  for (const c of row?.cells ?? []) {
    chars.push(c.text ?? "");
    if (c.wide) chars.push(null);
  }
  return { chars, wrapped: Boolean(row?.wrapped) };
}

/** Reads rows through a cache of 128-row chunks (terminalRows' limit). */
export function cachedBuffer(read, total) {
  const chunks = new Map();
  return {
    total,
    row(r) {
      if (r < 0 || r >= total) return null;
      const start = r - (r % 128);
      if (!chunks.has(start)) {
        const got = read(start, Math.min(128, total - start));
        chunks.set(start, (got?.rows ?? []).map(rowChars));
      }
      return chunks.get(start)[r - start] ?? { chars: [], wrapped: false };
    },
  };
}

const WORD = /[\p{L}\p{N}_]/u;
const blank = (ch) => ch == null || ch === "" || /^\s$/u.test(ch);

/** 0 blank, 1 word, 2 punctuation; `big` (W/B/E) folds word and punctuation together. */
export function charClass(ch, big = false) {
  if (blank(ch)) return 0;
  if (big) return 1;
  return WORD.test(ch) ? 1 : 2;
}

const width = (buf, r) => buf.row(r)?.chars.length ?? 0;

/** Clamps a position into the buffer, off a wide character's right half. */
export function clamp(buf, pos) {
  const row = Math.max(0, Math.min(buf.total - 1, pos.row));
  const chars = buf.row(row)?.chars ?? [];
  let col = Math.max(0, Math.min(Math.max(chars.length - 1, 0), pos.col));
  while (col > 0 && chars[col] === null) col--;
  return { row, col };
}

// Steps one cell forward or back, skipping wide spacers. Crossing a hard line break (a row that
// doesn't wrap) yields a virtual blank first, so words never run across lines.
function step(buf, p, dir) {
  if (p.eol) return dir > 0 ? { row: p.row + 1, col: 0 } : lastCol(buf, p.row);
  let { row, col } = p;
  for (;;) {
    col += dir;
    const w = width(buf, row);
    if (col >= w) {
      if (row + 1 >= buf.total) return null;
      if (!buf.row(row)?.wrapped) return { row, col: w, eol: true };
      row++; col = 0;
    } else if (col < 0) {
      if (row === 0) return null;
      row--;
      if (!buf.row(row)?.wrapped) return { row, col: width(buf, row), eol: true };
      col = width(buf, row) - 1;
    }
    if (col >= 0 && buf.row(row)?.chars[col] !== null) return { row, col };
  }
}

function lastCol(buf, row) {
  const chars = buf.row(row)?.chars ?? [];
  let col = chars.length - 1;
  while (col > 0 && chars[col] === null) col--;
  return { row, col: Math.max(col, 0) };
}

const cls = (buf, p, big) => (p.eol ? 0 : charClass(buf.row(p.row)?.chars[p.col], big));
const plain = (p) => ({ row: p.row, col: p.col });

/** w / W: start of the next word. Stays put at the end of the buffer. */
export function wordForward(buf, pos, big = false) {
  let p = pos;
  const start = cls(buf, p, big);
  let n;
  if (start !== 0) {
    while ((n = step(buf, p, 1)) && cls(buf, n, big) === start) p = n;
    if (!n) return plain(pos);
    p = n;
  }
  while (cls(buf, p, big) === 0) {
    if (!(n = step(buf, p, 1))) return plain(pos);
    p = n;
  }
  return plain(p);
}

/** e / E: end of the current or next word. */
export function wordEnd(buf, pos, big = false) {
  let p = step(buf, pos, 1);
  if (!p) return plain(pos);
  let n;
  while (cls(buf, p, big) === 0) {
    if (!(n = step(buf, p, 1))) return plain(pos);
    p = n;
  }
  const c = cls(buf, p, big);
  while ((n = step(buf, p, 1)) && cls(buf, n, big) === c) p = n;
  return plain(p);
}

/** b / B: start of the current or previous word. */
export function wordBack(buf, pos, big = false) {
  let p = step(buf, pos, -1);
  if (!p) return plain(pos);
  let n;
  while (cls(buf, p, big) === 0) {
    if (!(n = step(buf, p, -1))) return plain(pos);
    p = n;
  }
  const c = cls(buf, p, big);
  while ((n = step(buf, p, -1)) && cls(buf, n, big) === c) p = n;
  return plain(p);
}

/** 0 */
export const lineStart = (pos) => ({ row: pos.row, col: 0 });

/** ^: first non-blank, or the line start. */
export function firstNonBlank(buf, pos) {
  const chars = buf.row(pos.row)?.chars ?? [];
  const col = chars.findIndex((ch) => !blank(ch));
  return { row: pos.row, col: Math.max(col, 0) };
}

/** $: last non-blank, or the line start. */
export function lineEnd(buf, pos) {
  const chars = buf.row(pos.row)?.chars ?? [];
  let col = chars.length - 1;
  while (col > 0 && blank(chars[col])) col--;
  return { row: pos.row, col: Math.max(col, 0) };
}

/** A row's text with a map from string index to column. */
export function rowText(buf, r) {
  const chars = buf.row(r)?.chars ?? [];
  let text = "";
  const cols = [];
  chars.forEach((ch, col) => {
    if (ch === null) return;
    const s = ch === "" ? " " : ch;
    for (let i = 0; i < s.length; i++) cols.push(col);
    text += s;
  });
  return { text, cols };
}

/** / and ?: the next match of `query` from `pos` (excluded), wrapping around. Smartcase, unless
 * `exact`; `whole` (* and #) wants the match bounded by non-word characters. */
export function search(buf, pos, query, dir = 1, { whole = false, exact = false } = {}) {
  if (!query || buf.total === 0) return null;
  const fold = !exact && query === query.toLowerCase();
  const q = fold ? query.toLowerCase() : query;
  for (let i = 0; i <= buf.total; i++) {
    const r = (((pos.row + dir * i) % buf.total) + buf.total) % buf.total;
    const { text, cols } = rowText(buf, r);
    const hay = fold ? text.toLowerCase() : text;
    const hits = [];
    for (let at = hay.indexOf(q); at >= 0; at = hay.indexOf(q, at + 1)) {
      if (whole && (WORD.test(text[at - 1] ?? "") || WORD.test(text[at + q.length] ?? ""))) continue;
      hits.push(cols[at]);
    }
    if (dir < 0) hits.reverse();
    const pick = hits.find((col) => {
      if (i > 0 && i < buf.total) return true;
      if (i === 0) return dir > 0 ? col > pos.col : col < pos.col;
      return dir > 0 ? col <= pos.col : col >= pos.col; // wrapped back to the start row
    });
    if (pick !== undefined) return { row: r, col: pick };
  }
  return null;
}

/** One cell forward or back across rows, never stopping on a line break. */
export function nextCell(buf, p, dir) {
  let n = step(buf, p, dir);
  while (n && n.eol) n = step(buf, n, dir);
  return n && plain(n);
}

const charAt = (buf, p) => buf.row(p.row)?.chars[p.col];
export const before = (a, b) => a.row < b.row || (a.row === b.row && a.col < b.col);

/** ge / gE: end of the previous word. */
export function wordEndBack(buf, pos, big = false) {
  let p = pos;
  const start = cls(buf, p, big);
  let n;
  if (start !== 0) {
    while ((n = step(buf, p, -1)) && cls(buf, n, big) === start) p = n;
    if (!n) return plain(pos);
    p = n;
  }
  while (cls(buf, p, big) === 0) {
    if (!(n = step(buf, p, -1))) return plain(pos);
    p = n;
  }
  return plain(p);
}

/** f F t T: the n'th `ch` on the cursor's row; t and T stop a cell short. `skip` (a ; or , repeat
 * of t/T) passes over a hit right next to the cursor, so the repeat moves. Null when not found. */
export function findChar(buf, pos, kind, ch, n = 1, skip = false) {
  const chars = buf.row(pos.row)?.chars ?? [];
  const dir = kind === "f" || kind === "t" ? 1 : -1;
  const till = kind === "t" || kind === "T";
  const start = pos.col + (till && skip ? dir : 0);
  let found = -1;
  for (let c = start + dir, left = n; c >= 0 && c < chars.length; c += dir) {
    const here = chars[c] === "" ? " " : chars[c];
    if (here === ch && --left === 0) { found = c; break; }
  }
  if (found < 0) return null;
  if (!till) return { row: pos.row, col: found };
  let col = found - dir;
  if (dir > 0) while (col > 0 && chars[col] === null) col--;
  else while (chars[col] === null) col++;
  return { row: pos.row, col };
}

/** A row with nothing but blanks on it. */
export const blankRow = (buf, r) => (buf.row(r)?.chars ?? []).every(blank);

/** { and }: the blank row past the next run of text, or the buffer's edge. */
export function paragraph(buf, pos, dir) {
  const last = buf.total - 1;
  const ok = (r) => r >= 0 && r <= last;
  let r = pos.row;
  while (ok(r + dir) && blankRow(buf, r + dir)) r += dir;
  while (ok(r + dir) && !blankRow(buf, r + dir)) r += dir;
  if (r + dir < 0) return { row: 0, col: 0 };
  if (r + dir > last) return lineEnd(buf, { row: last, col: 0 });
  return { row: r + dir, col: 0 };
}

const OPEN = { "(": ")", "[": "]", "{": "}", "<": ">" };
const CLOSE = { ")": "(", "]": "[", "}": "{", ">": "<" };
const SCAN = 200000; // cells a bracket search looks through

// From a bracket at `from`, its partner: forward from an open one, back from a close one.
function scanPair(buf, from, open, close, dir) {
  const [inc, dec] = dir > 0 ? [open, close] : [close, open];
  let depth = 0;
  let p = from;
  for (let i = 0; p && i < SCAN; i++) {
    const ch = charAt(buf, p);
    if (ch === inc) depth++;
    else if (ch === dec && --depth === 0) return plain(p);
    p = nextCell(buf, p, dir);
  }
  return null;
}

/** %: the partner of the first bracket at or after the cursor on its row. */
export function matchPair(buf, pos) {
  const chars = buf.row(pos.row)?.chars ?? [];
  for (let col = pos.col; col < chars.length; col++) {
    const ch = chars[col];
    if (ch === "<" || ch === ">") continue; // as in vim's default matchpairs
    const p = { row: pos.row, col };
    if (OPEN[ch]) return scanPair(buf, p, ch, OPEN[ch], 1);
    if (CLOSE[ch]) return scanPair(buf, p, CLOSE[ch], ch, -1);
  }
  return null;
}

// The brackets around `pos` (or on it): [open, close] positions.
function enclosing(buf, pos, open, close) {
  const ch = charAt(buf, pos);
  if (ch === close) {
    const s = scanPair(buf, pos, open, close, -1);
    return s && [s, plain(pos)];
  }
  let start = ch === open ? plain(pos) : null;
  for (let p = start ? null : nextCell(buf, pos, -1), depth = 0, i = 0; p && i < SCAN; p = nextCell(buf, p, -1), i++) {
    const c = charAt(buf, p);
    if (c === close) depth++;
    else if (c === open && depth-- === 0) { start = p; break; }
  }
  if (!start) return null;
  const end = scanPair(buf, start, open, close, 1);
  return end && [start, end];
}

// Steps from `p` while `keep` holds for the next cell, staying on the line.
function extend(buf, p, dir, keep) {
  let n;
  while ((n = step(buf, p, dir)) && !n.eol && keep(n)) p = plain(n);
  return p;
}

function wordObject(buf, pos, around, big) {
  const c = cls(buf, pos, big);
  const same = (n) => cls(buf, n, big) === c;
  let start = extend(buf, pos, -1, same);
  let end = extend(buf, pos, 1, same);
  if (around) {
    if (c === 0) {
      const next = step(buf, end, 1);
      if (next && !next.eol) { const k = cls(buf, next, big); end = extend(buf, next, 1, (n) => cls(buf, n, big) === k); }
    } else {
      const wider = extend(buf, end, 1, (n) => cls(buf, n, big) === 0);
      if (!posEq(wider, end)) end = wider;
      else start = extend(buf, start, -1, (n) => cls(buf, n, big) === 0);
    }
  }
  return { start, end };
}

const posEq = (a, b) => a.row === b.row && a.col === b.col;

function quoteObject(buf, pos, q, around) {
  const chars = buf.row(pos.row)?.chars ?? [];
  const at = [];
  chars.forEach((ch, i) => { if (ch === q && chars[i - 1] !== "\\") at.push(i); });
  let pair = null;
  for (let i = 0; i + 1 < at.length; i += 2) {
    if (at[i] <= pos.col && pos.col <= at[i + 1]) { pair = [at[i], at[i + 1]]; break; }
  }
  if (!pair) for (let i = 0; i + 1 < at.length; i += 2) if (at[i] > pos.col) { pair = [at[i], at[i + 1]]; break; }
  if (!pair) return null;
  const [a, b] = around ? pair : [pair[0] + 1, pair[1] - 1];
  if (b < a) return null;
  return { start: { row: pos.row, col: a }, end: { row: pos.row, col: b } };
}

const OBJECT_PAIRS = { "(": "()", ")": "()", b: "()", "[": "[]", "]": "[]", "{": "{}", "}": "{}", B: "{}", "<": "<>", ">": "<>" };

/** Text objects after i or a: w W, quotes " ' `, brackets ( ) b [ ] { } B < >. { start, end } or null. */
export function textObject(buf, pos, kind, obj) {
  const around = kind === "a";
  if (obj === "w" || obj === "W") return wordObject(buf, pos, around, obj === "W");
  if (obj === '"' || obj === "'" || obj === "`") return quoteObject(buf, pos, obj, around);
  const pair = OBJECT_PAIRS[obj];
  if (!pair) return null;
  const found = enclosing(buf, pos, pair[0], pair[1]);
  if (!found) return null;
  if (around) return { start: found[0], end: found[1] };
  const start = nextCell(buf, found[0], 1);
  const end = nextCell(buf, found[1], -1);
  if (!start || !end || before(end, start)) return null;
  return { start, end };
}

/** The text between two positions, both included; rows that don't wrap end with a newline. */
export function textBetween(buf, a, b) {
  let out = "";
  for (let p = a; p; ) {
    const ch = charAt(buf, p);
    if (ch !== null) out += ch === "" ? " " : ch;
    if (posEq(p, b)) break;
    const n = step(buf, p, 1);
    if (n?.eol) { out += "\n"; p = nextCell(buf, n, 1); } else p = n && plain(n);
  }
  return out;
}
