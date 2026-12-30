import { Store, home } from '../lib/store.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
const [cmd, file, ack] = process.argv.slice(2),
  pass = process.env.RAHA_BACKUP_PASSWORD
if (
  !file ||
  !pass ||
  pass.length < 12 ||
  !['save', 'restore'].includes(cmd) ||
  (cmd === 'restore' && ack !== '--replace-history')
) {
  console.error(
    'Set RAHA_BACKUP_PASSWORD (12+ characters). Stop Raha first. Run: node tools/backup.mjs save backup.raha | restore backup.raha --replace-history',
  )
  process.exit(1)
}
const db = new Store(home, { maintenance: true })
try {
  if (cmd === 'save') writeFileSync(file, db.backup(pass), { flag: 'wx', mode: 0o600 })
  else db.restore(pass, readFileSync(file, 'utf8'))
  console.log('OK')
} catch {
  console.error('Check the path, password and backup file. Existing backups are never overwritten.')
  process.exitCode = 1
}
