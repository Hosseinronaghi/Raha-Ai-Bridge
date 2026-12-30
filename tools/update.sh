#!/bin/sh
# Intended for the owner's own Git checkout. Never discard changes or run as root.
set -eu
cd "$(dirname "$0")/.."
[ "$(id -u)" != 0 ] || { echo 'Run as a normal user'; exit 1; }
[ "$(git branch --show-current)" = main ]
[ -z "$(git status --porcelain)" ] || { echo 'Working tree has changes'; exit 1; }
url='https://github.com/Hosseinronaghi/Raha-Ai-Bridge.git'
git fetch --no-tags "$url" refs/heads/main
old=$(git rev-parse HEAD)
target=$(git rev-parse FETCH_HEAD)
[ "$old" != "$target" ] || exit 0
git merge-base --is-ancestor "$old" "$target"
git diff --stat "$old" "$target"
[ "$#" -gt 0 ] && [ "$1" = "--apply" ] || exit 0
git merge --ff-only "$target"
npm ci --ignore-scripts --omit=dev --no-audit --no-fund
if command -v systemctl >/dev/null && systemctl --user is-active --quiet telegram-bridge.service; then
  systemctl --user restart telegram-bridge.service
fi
