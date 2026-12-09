#!/usr/bin/env bash
# Claude Code status line.
#
# Context is shown against the real auto-compact point, resolved the way
# Claude Code (2.1.x) does it:
#   window    = min(model window, autoCompactWindow)   (env > settings > model window)
#   effective = window - min(maxOutputTokens, 20000)   (20000 for current models)
#   threshold = effective - 13000
#               or min(effective * CLAUDE_AUTOCOMPACT_PCT_OVERRIDE / 100, effective - 13000)
# Server-side experiments that change the default window can't be seen from here.
payload=$(cat)

# Prefer a jq that doesn't go through asdf shims: those fail in directories
# whose .tool-versions doesn't pin jq.
JQ=""
for cand in /usr/bin/jq /opt/homebrew/bin/jq /usr/local/bin/jq jq; do
  if "$cand" --version >/dev/null 2>&1; then JQ=$cand; break; fi
done
if [ -z "$JQ" ]; then
  printf 'statusline: jq not found'
  exit 0
fi

get() { "$JQ" -r "($1) // empty" <<<"$payload" 2>/dev/null; }

model=$(get '.model.display_name'); model=${model:-unknown}
model_id=$(get '.model.id')
ctx_size=$(get '.context_window.context_window_size')
used_tokens=$(get '.context_window.total_input_tokens')
pct_raw=$(get '.context_window.used_percentage')
thinking=$(get '.thinking.enabled')
effort=$(get '.effort.level')
fast=$(get '.fast_mode')
cost=$(get '.cost.total_cost_usd'); cost=${cost:-0}
session_id=$(get '.session_id')
session_raw=$(get '.rate_limits.five_hour.used_percentage')
weekly_raw=$(get '.rate_limits.seven_day.used_percentage')
session_reset=$(get '.rate_limits.five_hour.resets_at')
weekly_reset=$(get '.rate_limits.seven_day.resets_at')
session_limit=$(get '.rate_limits.five_hour.used_percentage | floor')
weekly_limit=$(get '.rate_limits.seven_day.used_percentage | floor')
current_dir=$(get '.workspace.current_dir')
[ -z "$current_dir" ] && current_dir=$(get '.cwd')
project_dir=$(get '.workspace.project_dir')
[ -z "$project_dir" ] && project_dir=$current_dir

[[ "$ctx_size" =~ ^[0-9]+$ ]] || ctx_size=0
if ! [[ "$used_tokens" =~ ^[0-9]+$ ]]; then
  # Older payloads: derive tokens from the percentage.
  used_tokens=$(awk -v p="${pct_raw:-0}" -v c="$ctx_size" 'BEGIN { printf "%d", p * c / 100 }')
fi

# --- Resolve autoCompactWindow / autoCompactEnabled from every settings layer.
config_dir="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
settings_files=("$config_dir/settings.json")
if [ -n "$project_dir" ]; then
  settings_files+=("$project_dir/.claude/settings.json" "$project_dir/.claude/settings.local.json")
fi
settings_files+=("/Library/Application Support/ClaudeCode/managed-settings.json")

model_key=${model_id%%\[*}
ac_raw=""
ac_enabled="true"
for f in "${settings_files[@]}"; do
  [ -f "$f" ] || continue
  # Later files have higher precedence; within a file, per-model beats top-level.
  v=$("$JQ" -r --arg full "$model_id" --arg key "$model_key" '
      (.modelSettings[$full].autoCompactWindow // .modelSettings[$key].autoCompactWindow
       // .autoCompactWindow) // empty' "$f" 2>/dev/null)
  [ -n "$v" ] && ac_raw=$v
  e=$("$JQ" -r 'if has("autoCompactEnabled") then .autoCompactEnabled else empty end' "$f" 2>/dev/null)
  [ -n "$e" ] && ac_enabled=$e
done
[ -n "${CLAUDE_CODE_AUTO_COMPACT_WINDOW:-}" ] && ac_raw=$CLAUDE_CODE_AUTO_COMPACT_WINDOW

# Parse "auto", 200000, "200k", "1m", or a bare 200 meaning 200k.
parse_tokens() {
  local s
  s=$(tr '[:upper:]' '[:lower:]' <<<"$1" | tr -d ' _,')
  case "$s" in
    ""|auto|default|reset|unset) return 1 ;;
  esac
  awk -v s="$s" 'BEGIN {
    if (s ~ /^[0-9]+(\.[0-9]+)?k$/) n = substr(s, 1, length(s) - 1) * 1000
    else if (s ~ /^[0-9]+(\.[0-9]+)?m$/) n = substr(s, 1, length(s) - 1) * 1000000
    else if (s ~ /^[0-9]+$/) { n = s + 0; if (n <= 1000) n *= 1000 }
    else exit 1
    if (n < 100000) n = 100000
    if (n > 1000000) n = 1000000
    printf "%d", n
  }'
}

window=$ctx_size
if ac_tokens=$(parse_tokens "$ac_raw"); then
  if [ "$window" -eq 0 ] || [ "$ac_tokens" -lt "$window" ]; then
    window=$ac_tokens
  fi
fi

effective=$((window - 20000))
threshold=$((effective - 13000))
pct_override=${CLAUDE_AUTOCOMPACT_PCT_OVERRIDE:-}
if [[ "$pct_override" =~ ^[0-9]+(\.[0-9]+)?$ ]]; then
  threshold=$(awk -v e="$effective" -v p="$pct_override" -v t="$threshold" \
    'BEGIN { if (p > 0 && p <= 100) { x = int(e * p / 100); if (x < t) t = x }; printf "%d", t }')
fi

# The bar fills toward the auto-compact point: 100% is where Claude Code
# compacts. With auto-compact off it fills toward the model window.
if [ "$ac_enabled" = "false" ] || [ "$threshold" -le 0 ]; then
  limit=$ctx_size
  ac_tag=" AC:off"
else
  limit=$threshold
  ac_tag=""
fi

if [ "$limit" -gt 0 ]; then
  pct=$((used_tokens * 100 / limit))
else
  pct=0
fi
[ "$pct" -gt 100 ] && pct=100

# 10-cell bar with eighth-block resolution. In a true-color terminal each
# cell gets its own stop of a green -> yellow -> orange -> red gradient
# (stops from github.com/kcchien/claude-code-statusline, MIT), and the
# percentage takes the color of the cell the fill has reached.
truecolor=0
case "${COLORTERM:-}" in truecolor|24bit) truecolor=1 ;; esac
ctx_bar=$(awk -v p="$pct" -v tc="$truecolor" 'BEGIN {
  w = 10; split("▏ ▎ ▍ ▌ ▋ ▊ ▉", part, " ")
  split("46;204;113 116;195;89 186;186;64 241;196;15 239;161;24 236;126;34 233;101;44 231;76;60 211;66;50 192;57;43", grad, " ")
  f = p * w / 100; full = int(f); r = int((f - full) * 8)
  s = ""
  for (i = 0; i < full; i++) s = s (tc ? "\033[38;2;" grad[i + 1] "m" : "") "█"
  cells = full
  if (r > 0 && full < w) { s = s (tc ? "\033[38;2;" grad[full + 1] "m" : "") part[r]; cells++ }
  e = ""; for (i = cells; i < w; i++) e = e "░"
  printf "%s%s%s", s, (tc ? "\033[38;2;95;95;95m" : "\033[90m"), e
}')
if [ "$truecolor" = 1 ]; then
  stops=(46\;204\;113 116\;195\;89 186\;186\;64 241\;196\;15 239\;161\;24 236\;126\;34 233\;101\;44 231\;76\;60 211\;66\;50 192\;57\;43)
  i=$(( (pct + 9) / 10 - 1 )); [ "$i" -lt 0 ] && i=0
  pct_color="\033[38;2;${stops[$i]}m"
fi


account_file="$config_dir/.claude.json"
[ -z "${CLAUDE_CONFIG_DIR:-}" ] && account_file="$HOME/.claude.json"
user=$("$JQ" -r '.oauthAccount.emailAddress // empty' "$account_file" 2>/dev/null)
[ -z "$user" ] && user="$USER"

label="$model"
[ "$thinking" = "true" ] && label="$label Thinking"
[ "$fast" = "true" ] && label="$label Fast"
[ -n "$effort" ] && label="$label $(tr '[:lower:]' '[:upper:]' <<< "${effort:0:1}")${effort:1}"

# The auto-compact window (autoCompactWindow, or the model window when unset
# or auto-compact is off), after the effort level: 300K, 1M.
win_tokens=$window
[ "$ac_enabled" = "false" ] && win_tokens=$ctx_size
if [ "$win_tokens" -ge 1000000 ] && [ $((win_tokens % 1000000)) -eq 0 ]; then
  label="$label $((win_tokens / 1000000))M"
elif [ "$win_tokens" -gt 0 ]; then
  label="$label $((win_tokens / 1000))K"
fi

if [ "$pct" -ge 80 ]; then
  ctx_color="\033[31m"
elif [ "$pct" -ge 60 ]; then
  ctx_color="\033[33m"
else
  ctx_color="\033[32m"
fi

# Worktree: shown only when the git worktree Claude is working in is not the
# directory `claude` was originally run from (worktree.original_cwd, else the
# session's project dir).
wt_seg=""
wt_base=$(get '.worktree.original_cwd')
[ -z "$wt_base" ] && wt_base=$project_dir
worktree=$(get '.worktree.path')
if [ -z "$worktree" ] && [ -n "$current_dir" ]; then
  worktree=$(git -C "$current_dir" rev-parse --show-toplevel 2>/dev/null)
fi
if [ -n "$worktree" ] && [ -n "$wt_base" ]; then
  wt_real=$(cd "$worktree" 2>/dev/null && pwd -P)
  base_real=$(cd "$wt_base" 2>/dev/null && pwd -P)
  if [ -n "$wt_real" ] && [ "$wt_real" != "${base_real:-$wt_base}" ]; then
    wt_branch=$(get '.worktree.branch')
    [ -z "$wt_branch" ] && wt_branch=$(git -C "$worktree" branch --show-current 2>/dev/null)
    wt_seg=" \033[90m|\033[0m \033[34m󰐅 ${wt_real##*/}"
    [ -n "$wt_branch" ] && [ "$wt_branch" != "${wt_real##*/}" ] && wt_seg="$wt_seg\033[90m:$wt_branch"
    wt_seg="$wt_seg\033[0m"
  fi
fi

# Gradients for the limits, one hue each (S cyan, W blue), in wide
# brightness steps so label, percentage and share stand apart.
if [ "$truecolor" = 1 ]; then
  s_c1="\033[38;2;0;235;255m" s_c2="\033[38;2;0;170;200m" s_c3="\033[38;2;0;110;135m"
  w_c1="\033[38;2;95;170;255m" w_c2="\033[38;2;45;110;225m" w_c3="\033[38;2;35;70;160m"
else
  s_c1="\033[38;5;51m" s_c2="\033[38;5;37m" s_c3="\033[38;5;23m"
  w_c1="\033[38;5;75m" w_c2="\033[38;5;26m" w_c3="\033[38;5;18m"
fi

# --- What this session took of the 5h and weekly limits.
# The server reports the limits in whole percents, and they are account-wide,
# so they can't be read per session directly. Instead the ledger learns a rate
# per limit: limit points per dollar, pooled over past windows plus the current
# one (rate = sum of % used / sum of $ spent by every session sharing this
# config dir). A session's share is its exact spend in the current window
# times that rate. Usage outside these sessions (claude.ai, another config dir
# on the same account) is set aside once past windows give a rate to compare
# against; usage too small to stand out from rounding still counts as ours.
usage_seg=""
if [ -n "$session_id" ] && [ -n "$session_raw" ] && [ -n "$weekly_raw" ]; then
  ledger="$config_dir/statusline-usage.json"
  lock="$ledger.lock"
  got_lock=""
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if mkdir "$lock" 2>/dev/null; then got_lock=1; break; fi
    # A lock older than 10s was left by a killed run.
    lock_t=$(stat -f %m "$lock" 2>/dev/null || stat -c %Y "$lock" 2>/dev/null)
    [ -n "$lock_t" ] && [ $(( $(date +%s) - lock_t )) -gt 10 ] && rmdir "$lock" 2>/dev/null
    sleep 0.05
  done
  if [ -n "$got_lock" ]; then
    tmp="$ledger.$$"
    { [ -s "$ledger" ] && cat "$ledger" || echo '{}'; } | "$JQ" \
      --arg sid "$session_id" --argjson now "$(date +%s)" \
      --argjson cost "$cost" --argjson S "$session_raw" --argjson W "$weekly_raw" \
      --arg sr_raw "$session_reset" --arg wr_raw "$weekly_reset" '
      # resets_at: epoch seconds, or an ISO time.
      def epoch: (tonumber? // (sub("\\.[0-9]+"; "") | fromdateiso8601?) // 0);
      def spent($k): [.sessions[] | .[$k] // 0] | add // 0;
      # Move limit $k ("s" or "w", spend field $c) to the reading $p / $r.
      # Every session reports the numbers from its own latest response, so an
      # idle session repeats stale ones: readings only move a window forward.
      def step($k; $c; $p; $r; $keep):
        .[$k] as $win
        | if $win == null then
            # First reading: count only what is used from here on.
            .[$k] = {reset: $r, start: $p, last: $p, out: 0, hist: []}
          elif $r > 0 and $r > ($win.reset // 0) + 60 then
            # New window: bank the old one (minus outside use).
            spent($c) as $sp
            | .[$k].hist = ($win.hist + (if $sp > 0 then [{d: ($win.last - $win.start - ($win.out // 0)), c: $sp}] else [] end))[-$keep:]
            | .[$k] += {reset: $r, start: 0, last: $p, out: 0}
            | .sessions |= map_values(.[$c] = 0)
          elif $r > 0 and $r < ($win.reset // 0) - 60 then .
          else .[$k].last = ([$win.last, $p] | max) end;
      # Rate learned from past windows only, so this window cannot vouch for itself.
      def hist_rate($k):
        ([.[$k].hist[].d] | add // 0) as $d | ([.[$k].hist[].c] | add // 0) as $c
        | if $c >= 5 and $d > 0 then $d / $c else null end;
      # Outside use: whatever this window rose beyond what our spend explains,
      # less a slack for whole-percent rounding and rate drift. Recomputed each
      # reading, not ratcheted, so a session that has not reported its spend
      # yet only inflates it until it does.
      def outside($k; $c):
        hist_rate($k) as $hr
        | if $hr == null then .[$k].out = 0
          else (($hr * spent($c))) as $exp
            | .[$k].out = ([0, (.[$k].last - .[$k].start) - $exp - 1.5 - 0.25 * $exp] | max)
          end;
      def rate($k; $c):
        .[$k] as $win
        | (([$win.hist[].d] | add // 0) + ($win.last - $win.start - ($win.out // 0))) as $d
        | (([$win.hist[].c] | add // 0) + spent($c)) as $sp
        | if $sp >= 0.5 and $d > 0 then {r: ($d / $sp), d: $d} else null end;
      (if type == "object" and (.s | type) == "object" then . else {} end)
      | .sessions //= {}
      | (.sessions[$sid] // {cost: $cost, cs: 0, cw: 0}) as $me
      | (if $cost < $me.cost then $cost else $cost - $me.cost end) as $dc
      | step("s"; "cs"; $S; ($sr_raw | epoch); 30)
      | step("w"; "cw"; $W; ($wr_raw | epoch); 8)
      | .sessions[$sid] = (($me + (.sessions[$sid] // {})) | .cost = $cost | .seen = $now
                           | .cs += $dc | .cw += $dc)
      | .sessions |= with_entries(select(.value.seen > $now - 8 * 86400))
      | outside("s"; "cs") | outside("w"; "cw")
      | .rate = {s: rate("s"; "cs"), w: rate("w"; "cw")}' >"$tmp" 2>/dev/null \
      && [ -s "$tmp" ] && mv "$tmp" "$ledger"
    rm -f "$tmp"
    rmdir "$lock" 2>/dev/null
  fi
  # The share, or "?" until the rate has data.
  read -r took_s took_w < <("$JQ" -r --arg sid "$session_id" '
      .sessions[$sid] as $me
      | def one($k; $c): if .rate[$k] then "\($me[$c] * .rate[$k].r)" else "?" end;
      "\(one("s"; "cs")) \(one("w"; "cw"))"' "$ledger" 2>/dev/null)
  fmt_took() {
    awk -v v="$1" 'BEGIN {
      if (v == "?" || v == "") { printf "?"; exit }
      if (v < 10) printf "%.1f", v; else printf "%d", v
    }'
  }
  # S:<5h limit>%(<this session's share>) | W:... Each takes a three-step
  # gradient: label, the account's percentage, then this session's share.
  if [ -n "$took_s" ]; then
    usage_seg="${s_c1}S:${s_c2}${session_limit:-0}%%${s_c3}($(fmt_took "$took_s")) \033[90m|\033[0m ${w_c1}W:${w_c2}${weekly_limit:-0}%%${w_c3}($(fmt_took "$took_w"))\033[0m"
  fi
fi
if [ -z "$usage_seg" ]; then
  # No subscription limits (API key) or no ledger: fall back to dollars.
  usage_seg="\033[33m\$$(printf '%.2f' "$cost" 2>/dev/null || echo "$cost")\033[0m"
  [ -n "$session_raw" ] && usage_seg="${s_c1}S:${s_c2}${session_limit:-0}%% \033[90m|\033[0m ${w_c1}W:${w_c2}${weekly_limit:-0}%% $usage_seg"
fi

printf "\033[36m%s\033[0m  ${ctx_color}%s ${pct_color:-$ctx_color}%s%%\033[90m%s \033[90m|\033[0m ${usage_seg} \033[90m|\033[0m \033[35m%s\033[0m%b" \
  "$label" "$ctx_bar" "$pct" "$ac_tag" "$user" "$wt_seg"
