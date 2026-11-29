#!/usr/bin/env python3
"""Preview status glyphs for herdr subagent and shell rows in this terminal.

Every candidate animates at its own interval inside a mock spaces-sidebar row,
so you see it in your real font and colors before putting it in the config.

keys:
  j/k, arrows     move
  +/-             change the selected animation's interval (10 ms steps)
  t               switch the mock rows: agent -> subagent -> shell
  enter           quit and print the TOML for the selection
  q, esc          quit

usage: preview-spinners.py [FILTER] [--agent|--shell]
  FILTER keeps candidates whose group or name contains it (e.g. "sand").
"""

import os
import select
import shutil
import sys
import termios
import time
import tty
import unicodedata

# (group, name, frames, interval_ms). Static glyphs have one frame.
NERD_SLICES = [chr(0xF0A9E + i) for i in range(8)]  # nf-md-circle_slice_1..8
# Grains falling into a pile, dot by dot, then the same pile draining.
SAND = list("⠁⠂⠄⡀⡈⡐⡠⣀⣁⣂⣄⣌⣔⣤⣥⣦⣮⣶⣷⣿")
SAND_DRAIN = list("⣾⣶⣴⣤⣠⣀⢀")  # top row first: dots 1,4,2,5,3,6,7
# The four center dots of a braille cell: 2 and 3 (left column), 5 and 6
# (right column).
def braille(*dots):
    bits = {1: 0x01, 2: 0x02, 3: 0x04, 4: 0x08, 5: 0x10, 6: 0x20, 7: 0x40, 8: 0x80}
    return chr(0x2800 + sum(bits[d] for d in dots))


def build_up(order):
    """Frames adding one dot at a time in `order`."""
    return [braille(*order[: i + 1]) for i in range(len(order))]


def drain(order):
    """Frames removing dots from a full set, in `order`."""
    return [braille(*order[i + 1:]) for i in range(len(order) - 1)]


CENTER_UP = build_up([3, 2, 6, 5])          # left column bottom-up, then right
CENTER_DOWN = build_up([2, 3, 5, 6])        # left column top-down, then right
CENTER_CW = build_up([2, 5, 6, 3])          # clockwise from top-left
CANDIDATES = [
    ("yours", "agent working", list("⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"), 80),
    ("yours", "subagent arc", list("◜◠◝◞◡◟"), 120),
    ("yours", "shell braille", list("⣾⣽⣻⢿⡿⣟⣯⣷"), 100),
    ("braille", "dots", list("⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"), 80),
    ("braille", "dots dense", list("⣾⣽⣻⢿⡿⣟⣯⣷"), 100),
    ("braille", "dots zigzag", list("⠋⠙⠚⠞⠖⠦⠴⠲⠳⠓"), 80),
    ("braille", "dots pendulum", list("⠄⠆⠇⠋⠙⠸⠰⠠⠰⠸⠙⠋⠇⠆"), 80),
    ("braille", "orbiting dot", list("⠁⠂⠄⡀⢀⠠⠐⠈"), 100),
    ("braille", "orbit reverse", list("⠁⠈⠐⠠⢀⡀⠄⠂"), 100),
    ("braille", "two-dot snake", list("⠉⠘⠰⢠⣀⡄⠆⠃"), 100),
    ("braille", "three-dot snake", list("⠙⠸⢰⣠⣄⡆⠇⠋"), 100),
    ("braille", "bounce", list("⠁⠂⠄⠂"), 150),
    ("braille", "fill", list("⣀⣄⣤⣦⣶⣷⣿⣷⣶⣦⣤⣄"), 90),
    ("braille", "column grow", list("⠁⠃⠇⡇⡏⡟⡿⣿⡿⡟⡏⡇⠇⠃"), 80),
    ("sand", "sand (one way)", SAND, 80),
    ("sand", "sand two-way", SAND + SAND[-2:0:-1], 80),
    ("sand", "sand two-way hold", SAND + ["⣿"] * 4 + SAND[-2:0:-1] + ["⠁"] * 3, 80),
    ("sand", "sand two-way fast", SAND + SAND[-2:0:-1], 50),
    ("sand", "sand drain top-down", SAND + SAND_DRAIN, 80),
    ("sand", "sand drain hold", SAND + ["⣿"] * 4 + SAND_DRAIN + ["⠀"] * 2, 80),
    ("center", "center column fill up", CENTER_UP + CENTER_UP[-2:0:-1], 120),
    ("center", "center column fill up hold", CENTER_UP + [CENTER_UP[-1]] * 2 + CENTER_UP[-2:0:-1] + [CENTER_UP[0]], 120),
    ("center", "center column fill down", CENTER_DOWN + CENTER_DOWN[-2:0:-1], 120),
    ("center", "center column fill/drain", CENTER_UP + drain([3, 2, 6, 5]), 120),
    ("center", "center fill clockwise", CENTER_CW + drain([2, 5, 6, 3]), 120),
    ("center", "center fill clockwise hold", CENTER_CW + [CENTER_CW[-1]] * 2 + drain([2, 5, 6, 3]) + [braille()] , 120),
    ("center", "center columns swap", [braille(2, 3), braille(2, 3, 5, 6), braille(5, 6), braille()], 200),
    ("center", "center dot orbit", [braille(d) for d in (2, 5, 6, 3)], 150),
    ("center", "center pair orbit", [braille(2, 5), braille(5, 6), braille(6, 3), braille(3, 2)], 150),
    ("circles", "arc", list("◜◠◝◞◡◟"), 120),
    ("circles", "quarters", list("◴◷◶◵"), 150),
    ("circles", "halves", list("◐◓◑◒"), 150),
    ("circles", "pulse", list("·•●•"), 200),
    ("circles", "circle eye", list("◡⊙◠"), 200),
    ("circles", "bullseye", list("◉◎"), 300),
    ("circles", "ring", list("◍◌"), 300),
    ("circles", "dot ring", list("⦾⦿"), 300),
    ("shapes", "square corners", list("◰◳◲◱"), 150),
    ("shapes", "triangles", list("◢◣◤◥"), 120),
    ("shapes", "box bounce", list("▖▘▝▗"), 120),
    ("shapes", "box halves", list("▌▀▐▄"), 120),
    ("shapes", "star", list("✶✸✹✺✹✷"), 90),
    ("shapes", "trigram", list("☱☲☴"), 150),
    ("shapes", "toggle box", list("□■"), 300),
    ("shapes", "toggle small", list("▫▪"), 300),
    ("shapes", "toggle bar", list("▮▯"), 300),
    ("shapes", "letters", list("dqpb"), 120),
    ("lines", "classic", list("|/-\\"), 120),
    ("lines", "pipe", list("┤┘┴└├┌┬┐"), 100),
    ("lines", "arrows", list("←↖↑↗→↘↓↙"), 100),
    ("lines", "layers", list("-=≡="), 150),
    ("blocks", "level meter", list("▁▂▃▄▅▆▇█▇▆▅▄▃▂"), 80),
    ("blocks", "grow vertical", list("▁▃▄▅▆▇▆▅▄▃"), 100),
    ("blocks", "grow horizontal", list("▏▎▍▌▋▊▉▊▋▌▍▎"), 90),
    ("blocks", "noise", list("▓▒░▒"), 120),
    ("cursor", "blink bar", ["▌", " "], 500),
    ("cursor", "blink block", ["█", " "], 500),
    ("cursor", "blink underscore", ["_", " "], 500),
    ("cursor", "blink thin", ["▏", " "], 500),
    ("nerd font", "circle slices", NERD_SLICES, 100),
    ("nerd font", "slices fill/empty", NERD_SLICES + NERD_SLICES[-2:0:-1], 80),
] + [
    ("static", name, [glyph], 0)
    for name, glyph in [
        ("check", "✓"), ("heavy check", "✔"), ("ballot x", "✗"), ("heavy x", "✘"),
        ("times", "×"), ("slashed circle", "⊘"), ("circled x", "⊗"),
        ("circled minus", "⊖"), ("bang", "!"), ("double bang", "‼"),
        ("question", "?"), ("bullet", "•"), ("dot", "●"), ("ring", "○"),
        ("diamond", "◆"), ("diamond open", "◇"), ("square", "■"),
        ("square open", "□"), ("small square", "▪"), ("star", "★"),
        ("star open", "☆"), ("fisheye", "◉"), ("bullseye", "◎"),
        ("nf check", ""), ("nf times", ""), ("nf ban", ""),
        ("nf warning", ""), ("nf check circle", ""),
        ("nf times circle", ""),
    ]
]

# ofirkai dark_blue, as in [theme.custom]
COLORS = {
    "bg": "#0e141b", "sel": "#272942", "tree": "#5c6fae", "dim": "#8f908a",
    "head": "#58a8e1", "warn": "#f8921a",
    "agent_glyph": "#fa7900", "agent_text": "#a35000",
    "subagent_glyph": "#e6db74", "subagent_text": "#968e4b",
    "shell_glyph": "#58cbe1", "shell_text": "#398492",
}


def fg(name):
    h = COLORS[name].lstrip("#")
    return "\x1b[38;2;{};{};{}m".format(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def bg(name):
    h = COLORS[name].lstrip("#")
    return "\x1b[48;2;{};{};{}m".format(int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


# Columns each glyph takes in this terminal, measured at startup with cursor
# position reports. herdr fits every glyph to one column, so anything else is
# flagged. Empty when the terminal does not answer.
MEASURED = {}


def measure_widths(fd, glyphs):
    """Draw each glyph at column 1 and ask the terminal where the cursor ended up."""
    for glyph in glyphs:
        sys.stdout.write("\x1b[1;1H" + glyph + "\x1b[6n")
        sys.stdout.flush()
        resp = b""
        deadline = time.monotonic() + 0.3
        while not resp.endswith(b"R"):
            ready, _, _ = select.select([fd], [], [], max(0.0, deadline - time.monotonic()))
            if not ready:
                MEASURED.clear()
                return
            resp += os.read(fd, 32)
        try:
            MEASURED[glyph] = int(resp.rsplit(b";", 1)[1][:-1]) - 1
        except (IndexError, ValueError):
            MEASURED.clear()
            return


def glyph_cols(glyph):
    if glyph in MEASURED:
        return MEASURED[glyph]
    # Fallback without a measurement: only East Asian wide/fullwidth is sure to be 2.
    return sum(2 if unicodedata.east_asian_width(ch) in "WF" else 1
               for ch in glyph if not unicodedata.combining(ch))


def width_note(frames):
    wide = sorted({glyph_cols(f) for f in frames if glyph_cols(f) != 1})
    if not wide:
        return ""
    return "{} cols here, shifts the row text".format("/".join(map(str, wide)))


# table -> (config table, animated state key, static states)
TABLES = {
    "agent": ("ui.status_icons", "working", "done / blocked / idle"),
    "subagent": ("ui.sidebar.subagents.status_icons", "running", "done / interrupted"),
    "shell": ("ui.sidebar.shells.status_icons", "running", "done / failed / killed / interrupted"),
}
CYCLE = {"agent": "subagent", "subagent": "shell", "shell": "agent"}


def toml_for(cand, interval, table):
    group, _name, frames, _ = cand
    path, running, states = TABLES[table]
    if len(frames) == 1:
        return "[{}]\n{} = {}   # or any of: {}".format(path, "done", '"' + frames[0] + '"', states)
    quoted = ", ".join('"' + f.replace("\\", "\\\\") + '"' for f in frames)
    return "[{}]\n{} = [{}]\nanimation_interval_ms = {}".format(path, running, quoted, interval)


def render(state, now):
    cols, rows = shutil.get_terminal_size((100, 30))
    table = state["table"]
    glyph_color = fg(table + "_glyph")
    text_color = fg(table + "_text")
    prefix = "$ " if table == "shell" else ""
    label = {"shell": "npm run dev", "subagent": "explore auth flow", "agent": "claude  herdr"}[table]
    out = ["\x1b[H", bg("bg")]
    measured = "widths measured" if MEASURED else "widths guessed (terminal did not answer)"
    out.append("{}{} herdr row glyph preview \x1b[0m{}{}  mock rows: {}  ·  {}  ·  j/k move  +/- interval  t subagent/shell  enter print TOML  q quit\x1b[K\n".format(
        bg("bg"), fg("head"), bg("bg"), fg("dim"), table, measured))
    body_rows = rows - 7
    # Each candidate takes its row plus the separator line under it.
    visible = max(1, body_rows // 2)
    sel = state["sel"]
    top = min(max(0, sel - visible // 2), max(0, len(CANDIDATES) - visible))
    state["top"] = top
    end = min(len(CANDIDATES), top + visible)
    last_group = None
    for i in range(top, end):
        group, name, frames, _ = CANDIDATES[i]
        interval = state["intervals"][i]
        frame = frames[int((now - state["t0"]) * 1000 // interval) % len(frames)] if interval else frames[0]
        row_bg = bg("sel") if i == sel else bg("bg")
        marker = "▶" if i == sel else " "
        grp = group if group != last_group else ""
        last_group = group
        note = width_note(frames)
        timing = "1m 04s" if len(frames) > 1 else "12m ago"
        speed = "{:>4}ms".format(interval) if len(frames) > 1 else "static"
        strip = "".join(frames)
        line = (
            "{bg}{dim}{grp:<10}{marker} {name:<18}{tree}├╌ {gc}{frame}{bg} {tc}{prefix}{label:<18}{dim}{timing:>8}  {speed}  {strip}{warn}"
        ).format(
            bg=row_bg, dim=fg("dim"), grp=grp, marker=marker, name=name, tree=fg("tree"),
            gc=glyph_color, frame=frame, tc=text_color, prefix=prefix, label=label,
            timing=timing, speed=speed, strip=strip,
            warn=("  " + fg("warn") + "⚠ " + note) if note else "",
        )
        out.append(line + "\x1b[K\x1b[0m\n" + bg("bg"))
        # Dotted rule between animations of one group, solid where the group changes.
        next_group = CANDIDATES[i + 1][0] if i + 1 < len(CANDIDATES) else None
        rule = "─" if next_group != group else "┄"
        out.append("{}{}{}\x1b[K\n".format(bg("bg"), fg("tree"), rule * cols))
    for _ in range(body_rows - 2 * (end - top)):
        out.append("\x1b[K\n")
    snippet = toml_for(CANDIDATES[sel], state["intervals"][sel], table)
    out.append("{}{}── selected ──\x1b[K\n".format(bg("bg"), fg("dim")))
    for line in (snippet.split("\n") + ["", ""])[:3]:
        out.append("{}{}{}\x1b[K\n".format(bg("bg"), fg("head"), line))
    out.append("\x1b[0m\x1b[J")
    sys.stdout.write("".join(out))
    sys.stdout.flush()


def read_key(fd):
    data = os.read(fd, 8)
    return data.decode(errors="ignore")


def main():
    if not sys.stdin.isatty():
        print(__doc__)
        return 1
    args = sys.argv[1:]
    table = "agent" if "--agent" in args else "shell" if "--shell" in args else "subagent"
    words = [a.lower() for a in args if not a.startswith("--")]
    if words:
        kept = [c for c in CANDIDATES if all(w in (c[0] + " " + c[1]).lower() for w in words)]
        if not kept:
            print("no candidate matches " + " ".join(words))
            return 1
        CANDIDATES[:] = kept
    state = {
        "sel": 0, "top": 0, "table": table, "t0": time.monotonic(),
        "intervals": [c[3] for c in CANDIDATES],
    }
    fd = sys.stdin.fileno()
    saved = termios.tcgetattr(fd)
    result = None
    # alt screen, hide cursor, no autowrap so long frame strips clip instead of wrapping
    sys.stdout.write("\x1b[?1049h\x1b[?25l\x1b[?7l")
    try:
        tty.setcbreak(fd)
        measure_widths(fd, sorted({f for c in CANDIDATES for f in c[2]}))
        sys.stdout.write("\x1b[2J")
        while True:
            render(state, time.monotonic())
            ready, _, _ = select.select([fd], [], [], 0.016)
            if not ready:
                continue
            key = read_key(fd)
            if key in ("q", "\x1b"):
                break
            if key in ("j", "\x1b[B"):
                state["sel"] = min(len(CANDIDATES) - 1, state["sel"] + 1)
            elif key in ("k", "\x1b[A"):
                state["sel"] = max(0, state["sel"] - 1)
            elif key in ("+", "="):
                if CANDIDATES[state["sel"]][3]:
                    state["intervals"][state["sel"]] += 10
            elif key in ("-", "_"):
                if CANDIDATES[state["sel"]][3]:
                    # herdr raises intervals below 16 ms to 16 ms
                    state["intervals"][state["sel"]] = max(16, state["intervals"][state["sel"]] - 10)
            elif key == "t":
                state["table"] = CYCLE[state["table"]]
            elif key in ("\r", "\n"):
                result = toml_for(CANDIDATES[state["sel"]], state["intervals"][state["sel"]], state["table"])
                break
    except KeyboardInterrupt:
        pass
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, saved)
        sys.stdout.write("\x1b[0m\x1b[?7h\x1b[?25h\x1b[?1049l")
        sys.stdout.flush()
    if result:
        print(result)
    return 0


if __name__ == "__main__":
    sys.exit(main())
