#!/usr/bin/env bash
# Tests the fork label of hooks/herdr-transcript.sh: a first fork start, a resume of it, a /clear.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
hook="$here/../herdr-transcript.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/bin"
cat > "$tmp/bin/hc" <<STUB
#!/bin/sh
printf '%s\n' "\$*" >> "$tmp/hc.log"
STUB
chmod +x "$tmp/bin/hc"

export XDG_STATE_HOME="$tmp/state" HC_TERMINAL_ID=t1 HC_BIN="$tmp/bin/hc" PATH="$tmp/bin:$PATH"
tsv="$XDG_STATE_HOME/herdr-app/claude-forks.tsv"
fails=0

payload() { printf '{"hook_event_name":"SessionStart","source":"%s","session_id":"%s","transcript_path":"/t/%s.jsonl","cwd":"/work"}' "$1" "$2" "$2"; }
last() { tail -n 1 "$tmp/hc.log"; }
check() { # name, condition result
  if [ "$2" = ok ]; then echo "ok   $1"; else echo "FAIL $1 (hc: $(last))"; fails=$((fails + 1)); fi
}
has() { case "$(last)" in *"$1"*) echo ok ;; *) echo no ;; esac; }

# (a) first fork start: row written, label set
payload startup child1 | HERDR_FORKED_FROM=parent1 HERDR_FORK_SESSION=child1 HERDR_FORKED_FROM_TRANSCRIPT=/t/parent1.jsonl sh "$hook"
row=$(cat "$tsv")
[ "$(printf '%s' "$row" | cut -f1,2,4,5)" = "$(printf 'child1\tparent1\t/t/child1.jsonl\t/t/parent1.jsonl')" ] && r=ok || r=no
check "first start writes the lineage row" "$r"
check "first start sets claude.forked_from=parent1" "$(has 'claude.forked_from=parent1')"

# (b) resume of that session, no fork env: label from the tsv
payload resume child1 | sh "$hook"
check "resume sets claude.forked_from=parent1 from the tsv" "$(has 'claude.forked_from=parent1')"
[ "$(wc -l < "$tsv" | tr -d ' ')" = 1 ] && r=ok || r=no
check "resume adds no second row" "$r"

# (c) /clear: another session id (env inherited) sends an empty value
payload clear other1 | HERDR_FORKED_FROM=parent1 HERDR_FORK_SESSION=child1 sh "$hook"
case "$(last)" in *"claude.forked_from= "*|*"claude.forked_from=") r=ok ;; *) r=no ;; esac
check "clear sends empty claude.forked_from=" "$r"

# other events leave the label alone
printf '{"hook_event_name":"UserPromptSubmit","session_id":"child1","transcript_path":"/t/child1.jsonl","cwd":"/work"}' | sh "$hook"
case "$(last)" in *claude.forked_from*) r=no ;; *) r=ok ;; esac
check "non-SessionStart events don't touch the label" "$r"

[ "$fails" = 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
