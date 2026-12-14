#!/bin/sh
# Publishes the Claude transcript path (and session start time) as hc labels so
# the herdr-app mods can find it, and Claude's own folder as claude.cwd: EnterWorktree
# moves Claude without a chdir, so the process's folder (hc get's foreground cwd) stays
# behind and tree-sidebar's worktree spaces read this instead. Never fails Claude.
[ -n "${HC_TERMINAL_ID:-}" ] || exit 0
exec 2>/dev/null
input=$(cat) || exit 0
# Terminals don't always have hc on PATH (dev cores, Finder-started apps). HC_SESSION
# and HC_TERMINAL_SOCKET in the env route any build to the right core.
hc=$(command -v hc 2>/dev/null)
for c in "${HC_BIN:-}" "$HOME/.local/bin/hc" "$HOME/workspace/personal/herdr-core/.local/dev-bin/hc"; do
  [ -n "$hc" ] && break
  [ -n "$c" ] && [ -x "$c" ] && hc=$c
done
[ -n "$hc" ] || exit 0

path=""; source=""; event=""; session=""; cwd=""
if command -v jq >/dev/null 2>&1; then
  path=$(printf '%s' "$input" | jq -r '.transcript_path // empty')
  source=$(printf '%s' "$input" | jq -r '.source // empty')
  event=$(printf '%s' "$input" | jq -r '.hook_event_name // empty')
  session=$(printf '%s' "$input" | jq -r '.session_id // empty')
  cwd=$(printf '%s' "$input" | jq -r '.cwd // empty')
elif command -v python3 >/dev/null 2>&1; then
  path=$(printf '%s' "$input" | python3 -I -c 'import sys,json;print(json.load(sys.stdin).get("transcript_path") or "")')
  source=$(printf '%s' "$input" | python3 -I -c 'import sys,json;print(json.load(sys.stdin).get("source") or "")')
  event=$(printf '%s' "$input" | python3 -I -c 'import sys,json;print(json.load(sys.stdin).get("hook_event_name") or "")')
  cwd=$(printf '%s' "$input" | python3 -I -c 'import sys,json;print(json.load(sys.stdin).get("cwd") or "")')
else
  path=$(printf '%s' "$input" | sed -n 's/.*"transcript_path"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
  source=$(printf '%s' "$input" | sed -n 's/.*"source"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
fi
[ -n "$path" ] || exit 0

# How the session runs, for the resume mod (ctrl-b r) to reopen it the same way: as a KoalaVim
# sidekick (kv sets SIDEKICK_NVIM) or bare. The first launch decides: a later resume
# elsewhere does not change it.
if [ "$event" = SessionStart ] && [ -n "$session" ]; then
  state="${XDG_STATE_HOME:-$HOME/.local/state}/herdr-app"
  mkdir -p "$state" && touch "$state/claude-sessions.tsv"
  if ! grep -q "^$session	" "$state/claude-sessions.tsv"; then
    mode=bare; [ -n "${SIDEKICK_NVIM:-}" ] && mode=sidekick
    printf '%s\t%s\n' "$session" "$mode" >> "$state/claude-sessions.tsv"
  fi
fi

run() {
  if command -v timeout >/dev/null 2>&1; then timeout 5 "$@"; else "$@"; fi
}

# A subagent's payload speaks for the subagent; the session's folder comes from the other events.
set -- "claude.transcript=$path"
[ -n "$cwd" ] && [ "$event" != SubagentStart ] && set -- "$@" "claude.cwd=$cwd"
case "$source" in
  startup|resume|clear) set -- "$@" "claude.started=$(date +%s)000" ;;
esac
run "$hc" label "$HC_TERMINAL_ID" "$@" >/dev/null
exit 0
