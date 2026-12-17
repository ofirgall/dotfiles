#!/bin/bash
# Opens a sandbox Herdr app running this checkout's herdr-app files (mods, keys, layouts, themes,
# settings): for trying a branch or a worktree without `dots apply` and without touching the real
# app. It runs its own herdr-core session, home and state under /var/tmp/hd-<checkout>,
# so spaces, docs (herdr.space-meta) and space order there are its own.
# Files are COPIED from this checkout (copies hot-reload, links don't): run it again to pick up
# edits; a running sandbox gets the fresh copies live. Each file the main home links is copied
# from this checkout when the checkout has it, else from where the link points (rendered files).
# Drive it with the same env: `make herdr-app ARGS="status"` (or shot <png>, check mods/<name>, do ...).
set -euo pipefail

src="$(cd "$(dirname "$0")" && pwd)"
checkout="$(git -C "$src" rev-parse --show-toplevel)"
# Short: the core's socket path (under the state dir, with the session) must fit in 103 bytes.
name="hd-$(basename "$checkout" | cut -c1-6)"
root="/var/tmp/$name"
main="$HOME/.config/herdr-app"
deployed="$HOME/.local/state/dots/active/packages/herdr/herdr-app"
bin="${HERDR_APP_BUNDLE:-$HOME/Applications/Herdr.app}/Contents/MacOS/Herdr"

unset HC_SOCKET HC_TERMINAL_ID
export HC_SESSION="$name" HERDR_APP_HOME="$root/home" XDG_STATE_HOME="$root/state" HERDR_APP_NO_SOUND=1

# `dev-app.sh <args>`: a herdr-app command against the sandbox (status, shot, check, do ...).
if [ $# -gt 0 ]; then exec "$bin" "$@"; fi

home="$HERDR_APP_HOME"
mkdir -p "$home/mods" "$home/layouts" "$home/themes" "$XDG_STATE_HOME"
copy() { rm -rf "$2"; cp -RL "$1" "$2"; }
for dir in . mods layouts themes; do
	for f in "$main/$dir"/*; do
		[ -L "$f" ] || continue
		target="$(readlink "$f")"
		case "$target" in
		"$deployed"/*) [ -e "$src/${target#"$deployed"/}" ] && target="$src/${target#"$deployed"/}" ;;
		esac
		[ -e "$target" ] && copy "$target" "$home/$dir/$(basename "$f")"
	done
done
# Mods only this checkout has.
for m in "$src"/mods/*/; do
	m="${m%/}"
	[ -e "$home/mods/$(basename "$m")" ] || copy "$m" "$home/mods/$(basename "$m")"
done
# The layout in use and seen notes, on first use only (view.json holds the real app's spaces).
for f in shared.json seen.json; do
	[ -e "$home/$f" ] || [ ! -e "$main/$f" ] || cp "$main/$f" "$home/$f"
done

if "$bin" status >/dev/null 2>&1; then
	echo "Sandbox already running ($HC_SESSION): files refreshed from $src"
	exit 0
fi
echo "Sandbox $HC_SESSION: home $home, files from $src"
nohup "$bin" >"$root/app.out" 2>&1 &
disown
