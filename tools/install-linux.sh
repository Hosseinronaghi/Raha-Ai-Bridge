#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node -e 'if (+process.versions.node.split(".")[0]<24)process.exit(1)'
umask 077
npm ci --ignore-scripts --omit=dev --no-audit --no-fund
unit="$HOME/.config/systemd/user"
app="$HOME/.local/share/raha"
mkdir -p "$unit" "$HOME/.local/share" "$HOME/.config/raha"
if [ -e "$app" ] && [ "$(readlink -f "$app")" != "$PWD" ]; then
  echo "Another installation owns $app. Move it or update that installation."
  exit 1
fi
if [ ! -e "$app" ]; then ln -s "$PWD" "$app"; fi
cp telegram-bridge.service "$unit/"
printf 'PATH="%s"\n' "$PATH" > "$HOME/.config/raha/node-path"
sed -i '/^EnvironmentFile=/i EnvironmentFile=%h/.config/raha/node-path' "$unit/telegram-bridge.service"
systemctl --user daemon-reload
systemctl --user enable telegram-bridge.service
systemctl --user restart telegram-bridge.service
echo "Private panel address: see ~/.raha-ai-bridge/panel.url.txt on this machine."
