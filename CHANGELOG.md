# Raha AI Bridge 1.2.0

- Desktop Grok Build sign-in with an isolated home per profile, CLI tool restrictions and plan confirmation. Hermes and API keys remain optional.
- Scoped retention and deletion estimates, ownership reset, safe backup fields, scoped ChatGPT reauthorization hints and independent attachment errors.
- Dequeue expiry, command receipts, expired batch handling, room IDs, no temporary quotes and complete-text retry guards.
- Bounded Muse queues, OCR cold start cancellation, shared test limits and separate activity counts.
- Signed Android package with five ChatGPT slots, opt-in single attachments, offline retry and desktop bot shortcut. Separate installation from alpha. Windows kit remains unsigned.

# Raha AI Bridge 1.1.0

- Personal plans. Added local Hermes xai-oauth for text-only Grok alongside ChatGPT plan access. Introduced multiple account profiles, explicit model probes, a capability display and provider-reported limits. Kept billing modes separate.
- Telegram. Added owner menus, model verification, room selection, temporary sessions, search, retry, progressive updates and code formatting. Persian and Arabic digits work for numeric choices. Matched early peer replies and isolated guest budgets.
- Data. Migrated 1.0.0 in place. Kept histories on key changes, isolated destinations, added encrypted profile backup with preview and quarantined older exports. Added expiration receipts. Quarantined duplicate Muse outputs and made proactive transfers cancellable.
- Files and speech. Added local bilingual OCR, Office text extraction, multi-file turns, explicit per-request image cost confirmation and local Persian speech controls.
- Desktop. Added light, dark and system themes, startup settings, update checks and download verification, reduced diagnostics, migration checks and Windows/Linux verification scripts. Windows binaries are unsigned.

Real subscription access and Telegram delivery must be verified by the owner. A successful local probe does not guarantee an account will retain access. Speech accuracy varies, particularly for proper names.

# Raha AI Bridge 1.0.0

The milestones below describe the work integrated into the 1.0.0 source release. They are not separate downloadable releases.

| Milestone | Integrated work |
| --- | --- |
| 0.2.0 | One Telegram poller, personal ChatGPT sign-in, late usage-limit handling, provider routing, legacy data migration and isolated tests. |
| 0.3.0 | Muse file queue, pinned recipients, claim locking, bounded downloads, attachment validation before delivery, private outbound and Telegram peer routing. |
| 0.4.0 | Optional Persian OGG transcription and MP3 voice replies. |
| 0.5.0 | Separate rooms, persona, persistent notes, encrypted local history and configurable retention. |
| 0.6.0 | Read-only GitHub projects, commits, open issues and Actions status, plus the external Muse worker contract. |
| 0.7.0 | RTL dashboard with local Vazirmatn font, owner pairing, local guest restrictions, usage and activity. |
| 0.8.0 | Windows x64 single-executable build, optional tray launcher and sign-in shortcut. |
| 0.9.0 | Docker, systemd, optional Git updates and authenticated portable backups. |
| 1.0.0 | Documentation in Persian and English, regression suite and packaging checks. |

## Important changes

The runtime is now Node.js 24+. The Python entrypoint is a launcher and a compatibility shim for the Muse scheduler. No second process polls Telegram. Use the migration instructions before upgrading. Keep existing credentials private. The 0.1.0 Node database is upgraded on first launch. This release does not include a hosted worker, subscription entitlements, keys or an automatic account connection.
