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

/** / and ?: the next match of `query` from `pos` (excluded), wrapping around. Smartcase. */
export function search(buf, pos, query, dir = 1) {
  if (!query || buf.total === 0) return null;
  const fold = query === query.toLowerCase();
  const q = fold ? query.toLowerCase() : query;
  for (let i = 0; i <= buf.total; i++) {
    const r = (((pos.row + dir * i) % buf.total) + buf.total) % buf.total;
    const { text, cols } = rowText(buf, r);
    const hay = fold ? text.toLowerCase() : text;
    const hits = [];
    for (let at = hay.indexOf(q); at >= 0; at = hay.indexOf(q, at + 1)) hits.push(cols[at]);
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
