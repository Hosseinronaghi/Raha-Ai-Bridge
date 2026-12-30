# Raha-Ai-Bridge

Connect your [Muse](https://muse.ai) agent to Telegram through your own
bot. You message the bot; a small stdlib-only Python daemon queues the
message as a file; a hook wakes an agent worker only when work exists
(idle cost: zero agent tokens); the worker writes a reply file; the daemon
delivers it — with typing indicator, media both ways, conversation
history, and Persian/RTL support.

## Features

- **Allowlist-only, private chats only** — strangers are ignored silently;
  outbound delivery to non-allowlisted chats is parked, never sent.
- **Conversation history** — the last exchanges ride along with each
  request, so the worker answers in context. `/new` resets it.
- **Media both ways** — photo/voice/audio/video/document/sticker in,
  photo/voice/video/document out (attachments only from `outbox/`,
  symlinks cannot escape, config/log files hard-denied).
- **Reliable queue** — atomic writes (tmp+fsync+rename, 0600), persisted
  offset + update_id dedupe (no double answers after a crash), claim
  leases with stale-claim recovery, cancel tombstones, delivery retries
  with backoff, poison replies parked in `queue/failed/`, single-instance
  flock, graceful SIGTERM.
- **Token never on disk** — fetched per call as a short-lived Muse
  credential surrogate from the Secure Vault (`custom.telegram-bridge`);
  egress swaps in the real bot token. `TELEGRAM_BOT_TOKEN` env var works
  as a fallback for non-Muse setups.
- **Persian/RTL** — RTL lines get an RLM prefix so they render
  right-aligned; long messages split automatically.
- Commands: `/start /help /ping /status /new /cancel` — answered locally
  by the daemon, zero agent tokens.

## Quickstart

1. Create a **new** bot with [@BotFather](https://t.me/BotFather)
   (`/newbot`). It must be dedicated to the bridge — one poller per token.
2. Find your numeric Telegram user id (e.g. via @userinfobot).
3. Configure:

   ```bash
   cp config.example.json config.json   # put your numeric id in allowed_user_ids
   chmod 600 config.json
   ```

4. Give the bot token to Muse's Secure Vault as an API-key connection
   named `custom.telegram-bridge`, host `api.telegram.org`, placement
   `url_path_segment:/bot{}`. (Or export `TELEGRAM_BOT_TOKEN`.)
5. Run the daemon (systemd unit template included):

   ```bash
   python3 bridge.py
   ```

6. Register the wake hook with your agent scheduler every ~5 seconds —
   see `hooks/telegram-bridge-wake.sh` and `docs/worker-prompt.md` for the
   worker contract. The hook claims pending requests and wakes a worker
   only when a message is waiting.

## Worker contract

For each claimed request id the worker:

1. touches `queue/claims/<id>.claim` immediately and every ≤60s,
2. reads `queue/requests/<id>.json` (text, history, media path),
3. writes `queue/replies/<id>.json` atomically as `{"text": "..."}`,
   optionally with `"attachments": [{"type": "photo|voice|video|document",
   "file_path": "<name inside outbox/>"}]`.

The daemon delivers the reply and cleans up.

## Security

- Only `allowed_user_ids` can queue work, and only in private chats.
  Anyone allowlisted effectively has full access to your agent — keep the
  list to yourself.
- The bot token lives in the Secure Vault (surrogate) or the environment,
  never in the repo. Logs scrub token-shaped strings.
- Attachments are read only from `outbox/`.

## Tests

```bash
python3 tests/test_bridge.py   # offline, no network, no real token
```

## Layout

```
bridge.py                     daemon + claim/pending/getme CLI modes
config.example.json           copy to config.json, add your user id
hooks/telegram-bridge-wake.sh wake-hook script for the agent scheduler
docs/worker-prompt.md         instruction text for the woken worker
telegram-bridge.service       systemd unit template
tests/test_bridge.py          offline tests
queue/  outbox/               runtime dirs (gitignored contents)
```

MIT licensed.
