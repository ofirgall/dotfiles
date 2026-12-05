set -euo pipefail
# Dopamine music player: build our fork from its working clone and install the app.
# The clone is where we customize Dopamine, so it is never reset: it is pulled only when clean and on master.
APP=/Applications/Dopamine.app
SRC="$HOME/workspace/personal/dopamine"
STATE="$HOME/.local/state/dopamine"

if [[ ! -d "$SRC/.git" ]]; then
    mkdir -p "$(dirname "$SRC")"
    git clone git@github.com:ofirgall/dopamine.git "$SRC"
    git -C "$SRC" remote add upstream https://github.com/digimezzo/dopamine.git
fi

cd "$SRC"
if [[ -z "$(git status --porcelain)" && "$(git branch --show-current)" == master ]]; then
    git pull --ff-only
else
    echo "dopamine: $SRC has local changes or is not on master; building it as is"
fi

COMMIT=$(git rev-parse --short=7 HEAD)
[[ -n "$(git status --porcelain)" ]] && COMMIT="$COMMIT-dirty"

# better-sqlite3 (a native module) supports Node 20-25 only and does not compile on brew's newer
# node, and .npmrc has engine-strict=true. Build with Node 24 LTS from fnm, installed on first use.
eval "$(fnm env --shell bash)"
fnm use --install-if-missing 24
echo "dopamine: building with node $(node --version)"

# npm ci is slow (native modules, electron): only when node_modules is missing or older than the lockfile.
if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
    npm ci
fi

# --dir: build the .app only, the dmg is not needed for a local install.
npm run build:prod
npx electron-builder build --mac --dir --config electron-builder.config.js

case "$(uname -m)" in
    arm64) OUT=release/mac-arm64 ;;
    *) OUT=release/mac ;;
esac

rm -rf "$APP"
ditto "$OUT/Dopamine.app" "$APP"

mkdir -p "$STATE"
echo "$COMMIT" > "$STATE/built-commit"
echo "Dopamine (fork) $COMMIT installed"
