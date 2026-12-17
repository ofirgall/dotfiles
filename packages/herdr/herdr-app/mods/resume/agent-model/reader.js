// Incremental transcript reads through exec. Dependencies injected.
// Offsets are bytes; exec output is decoded text, so lengths are counted here.

/** UTF-8 byte length of a JS string (lone surrogates count as U+FFFD, 3 bytes). */
export function utf8Length(str) {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      const d = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (d >= 0xdc00 && d <= 0xdfff) {
        n += 4;
        i++;
      } else n += 3;
    } else n += 3;
  }
  return n;
}

/** `[cmd, args]` printing the file size, then up to maxBytes from byte `offset` (0-based). */
export function chunkCommand(path, offset, maxBytes) {
  return [
    "sh",
    ["-c", 'wc -c < "$1"; tail -c +"$2" "$1" | head -c "$3"', "sh", path, String(offset + 1), String(maxBytes)],
  ];
}

/** `[cmd, args]` printing a file's birth time in epoch seconds, or null where `stat` has no such flag. */
export function birthCommand(platform, path) {
  const fmt = platform === "darwin" || platform === "macos" ? "-f %B" : platform === "linux" ? "-c %W" : null;
  if (fmt === null) return null;
  return ["sh", ["-c", `stat ${fmt} "$1" 2>/dev/null; exit 0`, "sh", path]];
}

/** Epoch ms from birthCommand output, or null when unknown (0 or -1: the filesystem keeps none). */
export function parseBirth(stdout) {
  const n = parseInt(String(stdout || "").trim(), 10);
  return Number.isFinite(n) && n > 0 ? n * 1000 : null;
}

/** Parses chunkCommand output: `{ size, lines, consumed }` (consumed = bytes up to the last newline). */
export function takeLines(stdout) {
  const text = String(stdout || "");
  const nl = text.indexOf("\n");
  const size = parseInt(nl < 0 ? text : text.slice(0, nl), 10);
  if (nl < 0 || !(size >= 0)) return { size: Number.isFinite(size) && size >= 0 ? size : -1, lines: [], consumed: 0 };
  const rest = text.slice(nl + 1);
  const last = rest.lastIndexOf("\n");
  if (last < 0) return { size, lines: [], consumed: 0, partial: utf8Length(rest) };
  const whole = rest.slice(0, last + 1);
  const lines = whole.split("\n");
  lines.pop();
  return { size, lines: lines.filter((l) => l.length > 0), consumed: utf8Length(whole) };
}

/** The text of `text` from byte offset `offset` on (offset is at a line start). */
function sliceFromByte(text, offset) {
  if (offset <= 0) return text;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    if (bytes >= offset) return text.slice(i);
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return "";
}

const MAX_CHUNKS = 64;

/**
 * read(path, state, sink?) -> { lines, state, reset }. state = { offset, size }.
 * reset is true when the file shrank (rewritten): the caller must drop what it
 * parsed so far; lines then hold the whole file.
 *
 * With a sink ({ reset(), lines(arr) }) each chunk goes to it as it is read and
 * the result's lines stay empty: a first read of a big transcript then never
 * holds more than one chunk. Mods share one script heap with a hard ceiling, and
 * a whole tens-of-MB backlog as lines, joined and re-split runs it out of memory.
 */
export function makeReader({ exec, readFile, platform, chunkBytes = 4194304, windowsCapBytes = 33554432, onNotice }) {
  let noticed = false;
  const windows = platform === "win32" || platform === "windows";

  async function readWindows(path, state, sink) {
    let text;
    try {
      text = await readFile(path, "utf8");
    } catch (_) {
      return { lines: [], state, reset: false };
    }
    const size = utf8Length(text);
    if (size > windowsCapBytes) {
      if (!noticed && onNotice) onNotice("transcript larger than " + windowsCapBytes + " bytes: activity skipped on Windows");
      noticed = true;
      return { lines: [], state: { offset: state.offset, size }, reset: false };
    }
    const reset = size < state.offset;
    const from = reset ? 0 : state.offset;
    const t = takeLines(size + "\n" + sliceFromByte(text, from));
    text = null;
    if (sink) {
      if (reset) sink.reset();
      sink.lines(t.lines);
      return { lines: [], state: { offset: from + t.consumed, size }, reset };
    }
    return { lines: t.lines, state: { offset: from + t.consumed, size }, reset };
  }

  async function read(path, state, sink) {
    const st = state || { offset: 0, size: 0 };
    if (windows) return readWindows(path, st, sink);
    let offset = st.offset;
    let size = st.size;
    let reset = false;
    const lines = [];
    for (let i = 0; i < MAX_CHUNKS; i++) {
      const [cmd, args] = chunkCommand(path, offset, chunkBytes);
      let res;
      try {
        res = await exec(cmd, args, { timeout: 30000 });
      } catch (_) {
        break;
      }
      if (!res || res.code !== 0) break;
      const t = takeLines(res.stdout);
      if (t.size < 0) break;
      size = t.size;
      if (size < offset) {
        // Rewritten: start over from the top.
        reset = true;
        lines.length = 0;
        if (sink) sink.reset();
        offset = 0;
        continue;
      }
      if (sink) sink.lines(t.lines);
      else for (const l of t.lines) lines.push(l);
      offset += t.consumed;
      if (t.consumed === 0) {
        // A single line longer than a whole chunk can never complete: skip it.
        if (t.partial !== undefined && t.partial >= chunkBytes) {
          offset += t.partial;
          continue;
        }
        break;
      }
      if (offset >= size) break;
    }
    return { lines, state: { offset, size }, reset };
  }

  return { read };
}
