# Installation, operations and verification

## Quick start

Use Node.js 24 LTS, run **npm ci --ignore-scripts** and then **node app.mjs** in the source directory, or run the standalone Windows x64 executable. Use a private OS account. Keep the host online and awake. The dashboard binds only to 127.0.0.1:18764. Use the private link from the console or the panel.url.txt file in the data directory. Do not share it or publish the dashboard through a proxy.

1. Under اتصال‌ها choose ChatGPT, then Continue with ChatGPT. Use the official OpenAI account screen. Review plan use, select a workspace, then return to the dashboard. Click دریافت مدل‌ها to load available models , select one, click آزمایش پاسخ to send a short test and then فعال‌کردن مدل. This consumes quota. Check [usage settings](https://chatgpt.com/settings/usage). The app does not import ChatGPT chats or use an OpenAI API key. Plan permission and model availability are account-dependent. A plan request uses the public Responses API with OAuth. No provider fallback is automatic.
2. Use [BotFather](https://t.me/BotFather) to make a dedicated bot. Paste its Telegram token only into the local password field. Connect it, then generate a five-minute single-use link. Open it yourself and press Start. The first account to redeem it becomes the owner. Verify the ID before sending sensitive messages. Only one poller may use a bot. Do not share the account or endpoint. Revoke exposed tokens at their issuer.
3. Send /ping to test Telegram, then ask an actual question. Use /status for counts. Only the owner can access the personal subscription. Local guests can send private text to Ollama or LM Studio. Check whether your local model routes to cloud services. Telegram still processes messages. No group messages.
4. The dashboard additionally supports separate credentials for Grok, Claude, Gemini and OpenRouter. For a trusted OpenAI-compatible server use its HTTPS base URL, including the API version. Enter comma-separated model IDs if catalog listing is unavailable. Never reuse a credential at a different host. History and notes are isolated by profile. Use a new profile for each identity or custom destination. Replacing a credential in the same profile preserves history. The Telegram peer option requires both bots to enable Bot-to-Bot communication. Only one direct text reply referencing the sent message is accepted within 90 seconds. No agent tools are triggered from that reply.

The local app cannot guarantee provider uptime, model capabilities or costs. Never send credentials as chat content. Use public GitHub repositories only. GitHub lookup is read-only. Telegram file support depends on engine. The personal plan route accepts text and supported images/PDF. Files are kept in memory for normal inference. Audio metadata comes from Telegram. Muse can accept arbitrary supported Telegram media. It needs a separately configured worker to interpret them. No raw model output can run a local shell.

## Grok and ChatGPT personal plans

Choose Grok Build and install the [official CLI](https://docs.grok.com/build/overview) on the same PC. Restart Raha. If needed, point RAHA_GROK_BIN to the absolute native executable path. Use the dashboard login for its private GROK_HOME. Check the plan and disable additional paid usage at https://grok.com/dashboard before allowing a test. Model suggestions are local. Verify actual access with a test, then activate. The CLI may persist sessions. Plain text goes through stdin with tool restrictions. Do not add plugins or custom config. No fallback to a paid key is attempted. Provider-side billing cannot be controlled by Raha. Keep profiles separate. Unlinking a bot clears local accounts, archives, history and selections. Log out of external tools first. To rotate the same bot token, just connect the new token.

For the optional Hermes route install the [Hermes CLI](https://hermesagent.com/docs/getting-started/installation) in the same OS as the bridge. On Windows use a native hermes.exe. Set RAHA_HERMES_BIN to its trusted absolute path if needed. Open the Grok subscription entry, click the sign-in button and finish xai-oauth in Hermes. Each profile uses its own HERMES_HOME under the private data folder. Use only the designated identity in each profile. The bridge does not read browser cookies, import another session, start a gateway or require a second Telegram bot. The CLI is a separate application that may retain local data. Use a current version supporting safe-mode, bot_room, --query-file - and stream-json. Keep this profile free of added plugins and paid fallback providers. Only text is supported through this route.

The Grok model suggestions are candidates. Check your actual access with the test button. Check 401 by signing in again, 403 by checking eligibility and 429 by checking quota. Verify both subscriptions end to end with an owner-only Persian message from Telegram. Account permissions, usage and limits remain with the provider. Local counters show successful responses and reported tokens. Remaining allowances appear only when reported. Explicit API key providers and user-confirmed image requests can cost extra.

Use /menu for profiles, rooms, models, search and conversation style. /temp disables local chat history for the session. /files collects up to five attachments before /send and a question. DOCX, XLSX and PPTX extraction returns text. For offline Persian and English OCR send a caption /ocr with a readable PNG or JPEG. Keep node_modules with the Windows executable. The optional speech installer and dashboard must select the same Whisper model.

## Storage and migration

The default data directory is ~/.raha-ai-bridge on Unix or %LOCALAPPDATA%\.raha-ai-bridge on Windows. RAHA_HOME can point to a dedicated absolute directory. SQLite persists settings, history, queue and usage. Sensitive fields use AES-256-GCM. Windows protects the local wrapping key with current-user DPAPI. On Unix the key is a mode-restricted file next to the database. OS account compromise or a full Unix directory copy exposes the contents. Request IDs, state, counters, times, actor IDs and room names are metadata. The optional Muse worker sees plaintext in its private queue. Keep the data directory and backups outside the repository.

Stop the old program before updating. Back up the original data directory privately. Upgrades from 1.0.0 bind existing history to the previous active service and isolate future profiles. Restore a matching encrypted export only after verifying the current profile, owner and bot. Older or mismatched exports can be opened as separate archives from the dashboard. Use the panel to check GitHub Releases or tools/Update-Windows.ps1 to verify the asset digest and extract an update to a new folder. Recreate any automatic startup shortcut after moving. Upgrades from 0.1.0 keep the existing host, credentials, settings and ownership, converting stored records in a transaction. Keep the same OS user and data path. Do not downgrade the migrated database. Drain the old Python daemon before switching. The old config is never auto-loaded. Optionally import a single trusted ID with **node tools/import-legacy.mjs /absolute/config.json** while stopped. Old plaintext history and files stay with the original installation.

Use a dedicated data directory per installation. A queued job can resume after restart. A job interrupted after it started is marked interrupted and requires manual resubmission. A timeout after a send cannot prove non-delivery. Raha deliberately avoids replaying a complete response after an uncertain send. Check delivery in Telegram before retrying. There is no exactly-once delivery guarantee.

## Linux and Docker

From a Git clone on a Linux desktop run **sh tools/install-linux.sh** as the intended user. It installs a systemd user unit with a symlink to the source. Optional systemd EnvironmentFile settings go in ~/.config/raha/environment with mode 0600. Inspect **systemctl --user status telegram-bridge.service**. Use the private link in the data directory from a browser on the same computer. A systemd user service normally follows your login session.

The included Compose file is for Linux host networking. It needs an unused loopback port 18764. Docker provides the base text and HTTP provider modes. External Python voice, Vault and Muse workers require a separate setup. Use the native installation for these. The persistent volume holds credentials. Do not remove it on upgrade.

    docker compose up -d --build
    docker compose exec raha cat /data/panel.url.txt
    docker compose down

Linux Git updates are opt-in. First run **sh tools/update.sh** to review the diff summary. Run **sh tools/update.sh --apply** to fast-forward a clean main checkout. Automatic mode runs daily and trusts any future code on the public main branch. Enable only if you control and trust that branch, after installing the systemd service.

    sh tools/enable-updates.sh
    systemctl --user list-timers raha-update.timer

To stop automatic updates run **systemctl --user disable --now raha-update.timer**. Other installations update by replacing application files while stopped, preserving RAHA_HOME. Windows tray mode uses Start-Tray.cmd. To start at sign-in run **powershell.exe -NoProfile -File .\tools\Tray.ps1 -Startup**. Use -RemoveStartup to undo. No Windows execution-policy changes are needed by the regular executable.

## Optional worker, media and speech

Set TELEGRAM_BOT_TOKEN in the service environment to use a token without saving it in SQLite. For a compatible Muse installation set RAHA_VAULT=1 to use the dynamic Telegram surrogate via Python instead. BRIDGE_CREDENTIAL defaults to custom.telegram-bridge. The environment token takes precedence. Remove the environment settings to disconnect permanently. Vault requires the Muse runtime and its egress substitution. Do not run the old Python poller simultaneously.

Use an absolute RAHA_MUSE_DIR for both sides if overriding the default RAHA_HOME/muse. Run hooks/telegram-bridge-wake.sh from the scheduler every five seconds in Muse mode. The Hatch branch requires its supplied runtime and jq. Otherwise consume the JSON of **python3 bridge.py --claim** and invoke a worker for nonempty claimed IDs only. **python3 bridge.py --pending** does not claim jobs. Follow [the contract](worker-prompt.md). For proactive owner-only messages write a JSON file via rename in queue/outbound with chat_id, text and optional attachments. Failed files are parked for manual inspection. Put attachments in outbox. Never use a shared or publicly writable directory. Cancelled or abandoned jobs can leave late worker files. Check the outbox periodically.

For Persian speech use voice/Install.cmd or the commands below with Python 3.11 or 3.12. The installer downloads dependencies and a multilingual model. Set RAHA_WHISPER to a supported local model directory or model size before installing and running to override small. RAHA_PYTHON may identify an existing interpreter. Incoming Telegram OGG voice is limited to five minutes. The CPU transcription path uses cached weights and omits the ONNX voice activity filter. Speech synthesis uses eSpeak NG and MP3 encoding. Synthetic speech and recognition can make mistakes. Only the first 1,800 characters are spoken. Both features are optional.

    python3 -m venv .voice
    .voice/bin/python -m pip install -r voice/requirements.txt
    .voice/bin/python -I voice/local.py install

## Backup, tests and packaging

While stopped set RAHA_BACKUP_PASSWORD to a strong unique passphrase of at least 12 characters in your shell, without recording it in shell history. Save to a new private path. Portable backups contain owner history and selected preferences. They exclude provider keys, active sessions, guest history and bot pairing. Restoring overwrites local chat history and selected preferences. Only restore your own trusted backups. Review saved notes and the selected provider before sending the next question. Clear the environment variable afterward.

    node tools/backup.mjs save /private/path/archive.raha
    node tools/backup.mjs restore /private/path/archive.raha --replace-history

Run tests in a clean checkout with the app stopped. Test data uses memory or fresh temporary directories. The panel test requires port 18764 and the Python claim tests require Unix flock.

    node --test
    python3 tests/test_bridge.py

To build the single executable with a matching Node 24 runtime on Windows or Linux use the following development-only commands. The executable embeds the local dashboard. Distribute the third-party notices, voice and tools directories alongside it. Sign your own Windows builds before broad distribution.

    npm ci --ignore-scripts
    node tools/build.cjs


For the Windows kit run **python tools/package.py path/to/node/LICENSE** with the matching Node distribution license. The script packages the tracked source, standalone binary, production dependencies and notices, verifies the ZIP and emits a SHA-256 checksum. Windows builds are unsigned unless signed separately. For the upgrade test run **node tools/check-upgrade.mjs path/to/1.0.0/store.mjs**. For standalone OCR use **python tools/check-ocr.py dist/Raha.exe**. Never run an unfamiliar module as the legacy fixture.
