#!/bin/sh
# Installed by herdr-app (herdr-app integration install claude); reinstalling overwrites this file.
# Tells the Herdr core how to resume this Claude session, so its pane comes back in it
# after a reboot, logout or crash. Silent and exit 0 in every case: it never fails Claude.
# No OSC7577_TOKEN check here: Codex cleans hooks' environment, and hc then finds
# the token in the agent's; outside Herdr hc does nothing.
exec >/dev/null 2>&1
input=$(cat) || exit 0

# hc is not always on PATH (Finder-started apps, dev cores).
hc=$(command -v hc)
for c in "${HC_BIN:-}" "$HOME/.local/bin/hc"; do
  [ -n "$hc" ] && break
  [ -n "$c" ] && [ -x "$c" ] && hc=$c
done
[ -n "$hc" ] || exit 0

session=""; cwd=""
if command -v jq >/dev/null 2>&1; then
  session=$(printf '%s' "$input" | jq -r '.session_id // empty')
  cwd=$(printf '%s' "$input" | jq -r '.cwd // empty')
elif command -v python3 >/dev/null 2>&1; then
  session=$(printf '%s' "$input" | python3 -I -c 'import sys,json;print(json.load(sys.stdin).get("session_id") or "")')
  cwd=$(printf '%s' "$input" | python3 -I -c 'import sys,json;print(json.load(sys.stdin).get("cwd") or "")')
fi
case "$session" in ""|-*) exit 0 ;; esac

run() {
  if command -v timeout >/dev/null 2>&1; then timeout 5 "$@"; else "$@"; fi
}

# The report names the nearest Claude process above this hook as the owner.
set -- resume report --session "claude:$session" --owner claude --owner node
case "$cwd" in /*) set -- "$@" --cwd "$cwd" ;; esac
# The session id only means something in the config folder it lives in: keep that
# folder for the resumed Claude, which starts with the core's environment, not this one.
set -- "$@" --
case "${CLAUDE_CONFIG_DIR:-}" in /*) set -- "$@" env "CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR" ;; esac
run "$hc" "$@" claude --resume "$session" && exit 0
# A core that predates --session rejects the flag: report again without it, so resume
# keeps working (the four words dropped are: resume report --session <agent:id>).
shift 4
run "$hc" resume report "$@" claude --resume "$session"
exit 0
