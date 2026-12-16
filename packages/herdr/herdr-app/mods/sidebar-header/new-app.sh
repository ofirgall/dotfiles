#!/bin/sh
# Opens another Herdr app on the same herdr-core, so the same terminals show in one more window.
# One app home runs one app, so each extra app gets the first free home ~/.config/herdr-app-N
# (N = 2, 3, ...), whose dots-managed files (settings, keys, layout, theme, mods) link the main
# home's, and which starts from a copy of the main home's view on first use.
# On macOS each home runs from its own bundle, ~/Applications/Herdr N.app (id dev.herdr.app.N, the
# home in its LSEnvironment), so Raycast, Cmd-Tab and AeroSpace see it as its own app and it can be
# launched by name. The bundle is an APFS clone of Herdr.app, redone when Herdr.app is rebuilt.
set -eu
main="$HOME/.config/herdr-app"
app="${HERDR_APP_BUNDLE:-$HOME/Applications/Herdr.app}"
bin="$app/Contents/MacOS/Herdr"

# A home is taken while an app answers on its socket.
running() { HERDR_APP_HOME="$1" "$bin" status >/dev/null 2>&1; }

# The main app isn't open: that is the new window (AeroSpace's cmd-enter runs this script).
running "$main" || exec open -a "$app"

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

# The home's own bundle: named and identified by the home's suffix (herdr-app-2 -> "Herdr 2").
suffix="${home##*/herdr-app-}"
own="$(dirname "$app")/Herdr $suffix.app"
if [ ! -x "$own/Contents/MacOS/Herdr" ] || [ "$bin" -nt "$own/Contents/MacOS/Herdr" ]; then
	rm -rf "$own"
	cp -cR "$app" "$own" 2>/dev/null || cp -R "$app" "$own"
	plist="$own/Contents/Info.plist"
	pb() { /usr/libexec/PlistBuddy -c "$1" "$plist"; }
	pb "Set :CFBundleIdentifier dev.herdr.app.$(printf %s "$suffix" | tr -c 'A-Za-z0-9.\n' -)"
	pb "Set :CFBundleName Herdr $suffix"
	pb "Set :CFBundleDisplayName Herdr $suffix"
	pb "Add :LSEnvironment dict" 2>/dev/null || true
	pb "Delete :LSEnvironment:HERDR_APP_HOME" 2>/dev/null || true
	pb "Add :LSEnvironment:HERDR_APP_HOME string $home"
	codesign --force --deep -s - "$own" >/dev/null 2>&1
	/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$own"
fi
exec open -n -a "$own" --env "HERDR_APP_HOME=$home"
