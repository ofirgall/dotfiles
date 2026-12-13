#!/usr/bin/env python3
"""
The extrakto picker for herdr-app, run by main.js in a popup terminal: extract tokens from
the given terminals' screens (`hc read`) and fuzzy-pick them with fzf.

Ported from extrakto-herdr's extrakto_herdr.py (TUI). Enter inserts into the trigger
terminal (the last one given) by writing {"action": "insert", "text"} to --result, which
main.js pastes once this popup is gone; tab copies; ctrl-o opens; ctrl-f cycles the filter.

usage: picker.py [--filter NAME] --result FILE <terminal>... (trigger last)
"""

import argparse
import json
import os
import platform
import re
import subprocess
import sys
from collections import OrderedDict

SCRIPT_DIR = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, SCRIPT_DIR)
from extrakto import Extrakto, get_lines  # noqa: E402

FILTER_ORDER = ["word", "all", "line", "path", "url", "quote", "s-quote"]


def extract_all(text, filter_name="all"):
    """Use extrakto library to extract tokens — matches tmux extrakto behavior."""
    if filter_name == "all":
        extrakto = Extrakto(alt=True, prefix_name=True)
        results = []
        for name in extrakto.all():
            results += extrakto[name].filter(text)
    elif filter_name == "line":
        results = get_lines(text)
    else:
        extrakto = Extrakto(alt=False, prefix_name=False)
        try:
            results = extrakto[filter_name].filter(text)
        except Exception:
            results = get_lines(text)
    if not results:
        return []
    results.reverse()
    return list(OrderedDict.fromkeys(results))


# A URL (or scp-style git remote) running to the end of a line, before any box border.
URL_TAIL = re.compile(r"(?:[a-z][a-z0-9+.-]*://|git@)\S+$", re.I)
# A continuation line: indentation or box borders (not a new ⎿ block), then URL characters, then the rest.
URL_CONT = re.compile(r"^([\s│┃|]*)([A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+)(.*)$")
BORDER = re.compile(r"[\s│┃]+$")
# How far from the right edge a line may stop and still count as wrapped there.
EDGE = 6


def unwrap(text, cols):
    """
    Joins URLs that a program broke across lines itself (hard wraps, as Claude Code and
    pagers draw them); `hc read` already joins the terminal's own soft wraps. A line is
    continued only when it ends in a URL at the pane's right edge (cols) and the next line
    starts, after indentation and box marks, with URL characters.
    """
    if not cols:
        return text
    lines = text.split("\n")
    i = 0
    edge = lambda line: len(line.rstrip()) >= cols - EDGE
    at_edge = edge(lines[0]) if lines else False
    while i < len(lines) - 1:
        base = BORDER.sub("", lines[i])
        m = URL_CONT.match(lines[i + 1]) if at_edge and URL_TAIL.search(base) else None
        if m and m.group(2):
            next_at_edge = edge(lines[i + 1])
            lines[i] = base + m.group(2)
            rest = m.group(3)
            if rest.strip():
                lines[i + 1] = m.group(1) + rest
            else:
                del lines[i + 1]
                at_edge = next_at_edge  # the URL may go on to a third line
                continue
        i += 1
        at_edge = edge(lines[i]) if i < len(lines) else False
    return "\n".join(lines)


def read_terminal(address):
    """A terminal's screen, as `hc read` prints it (HC_SESSION picks the core), with
    hard-wrapped URLs joined."""
    try:
        r = subprocess.run(["hc", "read", address], capture_output=True, text=True, encoding="utf-8", errors="replace")
        g = subprocess.run(["hc", "get", address, "--json"], capture_output=True, text=True)
    except FileNotFoundError:
        return ""
    if r.returncode != 0 or not r.stdout.strip():
        return ""
    try:
        cols = json.loads(g.stdout).get("cols") if g.returncode == 0 else None
    except ValueError:
        cols = None
    return unwrap(r.stdout, cols)


def copy_to_clipboard(text):
    if platform.system() == "Darwin":
        subprocess.run(["pbcopy"], input=text.encode(), check=True)
    elif os.environ.get("XDG_SESSION_TYPE") == "wayland":
        subprocess.run(["wl-copy"], input=text.encode(), check=True)
    else:
        subprocess.run(["xclip", "-i", "-selection", "clipboard"], input=text.encode(), check=True)


def open_selection(text):
    opener = "open" if platform.system() == "Darwin" else "xdg-open"
    for item in (line.strip() for line in text.splitlines()):
        if item:
            subprocess.Popen([opener, item], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)


def run_fzf(items, filter_name):
    header = f"enter=insert, tab=copy, ctrl-o=open, ctrl-f=filter [{filter_name}]"
    p = subprocess.Popen(
        ["fzf", "--multi", "--no-sort", f"--header={header}", "--expect=ctrl-c,esc,tab,ctrl-f,ctrl-o", "--tiebreak=index", "--no-info"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=None,
    )
    stdout, _ = p.communicate("\n".join(items).encode())
    if p.returncode == 130:
        return ("cancel", [])
    lines = stdout.decode().split("\n")
    if len(lines) < 2:
        return ("cancel", [])
    key, selection = lines[0], [line for line in lines[1:] if line]
    if key == "ctrl-f":
        idx = FILTER_ORDER.index(filter_name) if filter_name in FILTER_ORDER else 0
        return ("switch_filter", [FILTER_ORDER[(idx + 1) % len(FILTER_ORDER)]])
    if key == "tab":
        return ("copy", selection)
    if key == "ctrl-o":
        return ("open", selection)
    if key in ("ctrl-c", "esc"):
        return ("cancel", [])
    return ("insert", selection)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--filter", default="")
    ap.add_argument("--result", required=True)
    ap.add_argument("terminals", nargs="+")
    args = ap.parse_args()

    text = "\n".join(t for t in (read_terminal(a) for a in args.terminals) if t)
    if not text:
        print("No terminal content found", file=sys.stderr)
        input("press enter")
        sys.exit(1)

    current = args.filter if args.filter in FILTER_ORDER else "word"
    while True:
        items = extract_all(text, current) or ["NO MATCH - try a different filter"]
        action, selection = run_fzf(items, current)
        if action == "switch_filter":
            current = selection[0]
            continue
        joined = "\n".join(selection) if current in ("all", "line") else " ".join(selection)
        if action == "insert":
            with open(args.result, "w", encoding="utf-8") as f:
                json.dump({"action": "insert", "text": joined}, f)
        elif action == "copy":
            copy_to_clipboard(joined)
        elif action == "open":
            open_selection("\n".join(selection))
        break


if __name__ == "__main__":
    main()
