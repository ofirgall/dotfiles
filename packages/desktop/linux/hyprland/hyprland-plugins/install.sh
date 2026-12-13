set -euo pipefail
# The waybar-vd clone over https (hypr-dots/install_plugins.sh minus the hyprpm lines, which are the
# hyprland-virtual-desktops and hyprland-monocle packages now).
dir="$HOME/.local/share/waybar-vd"
if [ -d "$dir/.git" ]; then git -C "$dir" pull --ff-only; else git clone https://github.com/ofirgall/waybar-vd.git "$dir"; fi
(cd "$dir" && ./build.sh)
