#!/bin/sh
# Opens another Herdr app on the same herdr-core, so the same terminals show in one more window.
# One app home runs one app, so each extra app gets the first free home ~/.config/herdr-app-N
# (N = 2, 3, ...), whose dots-managed files (settings, keys, layout, theme, mods) link the main
# home's, and which starts from a copy of the main home's view on first use.
set -eu
main="$HOME/.config/herdr-app"
app="${HERDR_APP_BUNDLE:-$HOME/Applications/Herdr.app}"
bin="$app/Contents/MacOS/Herdr"

# A home is taken while an app answers on its socket.
running() { HERDR_APP_HOME="$1" "$bin" status >/dev/null 2>&1; }

n=2
while running "$main-$n"; do n=$((n + 1)); done
home="$main-$n"

mkdir -p "$home/mods" "$home/layouts" "$home/themes"
for dir in . mods layouts themes; do
	for f in "$main/$dir"/*; do
		[ -L "$f" ] || continue
		ln -sfn "$(readlink "$f")" "$home/$dir/$(basename "$f")"
	done
done
# The layout in use, space colors, the focused tabs, seen notes: a starting point, then its own.
for f in shared.json view.json seen.json; do
	[ -e "$home/$f" ] || [ ! -e "$main/$f" ] || cp "$main/$f" "$home/$f"
done
exec open -n -a "$app" --env "HERDR_APP_HOME=$home"
