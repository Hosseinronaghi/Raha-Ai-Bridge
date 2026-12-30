#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
u="$HOME/.config/systemd/user"
test "$(readlink -f "$HOME/.local/share/raha")" = "$PWD"
git rev-parse --is-inside-work-tree
cat > "$u/raha-update.service" <<'UNIT'
[Unit]
Description=Fast-forward Raha from its public main branch

[Service]
Type=oneshot
WorkingDirectory=%h/.local/share/raha
ExecStart=/bin/sh tools/update.sh --apply
UNIT
cat > "$u/raha-update.timer" <<'UNIT'
[Unit]
Description=Check Raha updates daily

[Timer]
OnCalendar=daily
RandomizedDelaySec=3600
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now raha-update.timer
