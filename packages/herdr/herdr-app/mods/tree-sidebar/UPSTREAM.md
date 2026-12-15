# Upstream

Copied from herdr-app 0.1.18 (commit 4eec498).

Files copied:
- defaults/mods/spaces/main.js -> main.js
- defaults/mods/spaces/mod.json -> mod.json (title changed to "Tree Sidebar")
- defaults/mods/agents/main.js -> agents-upstream.js (reference only, not imported)
- easymotion.js (new): jump-hint keycaps and `easymotion.targets.sidebar` publishing; main.js, render/cards.js and render/rows.js draw a keycap in place of the jump/agent number and dim non-matching rows while `shared("easymotion")` is set.
