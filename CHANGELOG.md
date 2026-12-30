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
