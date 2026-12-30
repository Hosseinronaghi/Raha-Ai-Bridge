#!/usr/bin/env bash
# Wake hook: poll every ~5s from the agent scheduler.
# Claims pending requests and wakes a worker only when a message waits.
# Adapt the silent/wake calls to your scheduler's hook protocol, and set
# BRIDGE_DIR to where you installed the bridge.
set -euo pipefail
source "$HATCH_HOOK_RUNTIME"
cd "${BRIDGE_DIR:-$HOME/workspace/telegram-bridge}"
if [ "${HATCH_HOOK_DRY_RUN:-0}" = "1" ]; then
  count=$(python3 bridge.py --pending | jq -r '.pending')
  silent "dry run: $count pending" "{\"pending\": $count}"
fi
claimed=$(python3 bridge.py --claim)
ids=$(echo "$claimed" | jq -c '.claimed')
if [ "$ids" = "[]" ]; then
  silent "queue empty" '{}'
fi
wake "Telegram bridge message(s) waiting" "{\"request_ids\": $ids}"
