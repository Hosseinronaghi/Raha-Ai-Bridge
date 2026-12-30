#!/usr/bin/env bash
# Wake hook: poll every ~5s from the agent scheduler.
# Claims pending requests and wakes a worker only when a message waits.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
if [ "${HATCH_HOOK_DRY_RUN:-0}" = "1" ]; then
  exec python3 bridge.py --pending
fi
if [[ -z "${HATCH_HOOK_RUNTIME:-}" ]]; then
  exec python3 bridge.py --claim
fi
source "${HATCH_HOOK_RUNTIME:-}"
command -v jq >/dev/null
claimed=$(python3 bridge.py --claim)
ids=$(echo "$claimed" | jq -c '.claimed')
if [ "$ids" = "[]" ]; then
  silent "queue empty" '{}'
  exit 0
fi
wake "Follow docs/worker-prompt.md for the claimed Telegram messages" "{\"request_ids\": $ids}"
