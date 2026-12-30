import { readFileSync } from 'node:fs'
import { Store, home } from '../lib/store.mjs'
const c = JSON.parse(readFileSync(process.argv[2] || 'config.json', 'utf8'))
const [id, ...others] = c.allowed_user_ids
if (!Number.isSafeInteger(id) || id <= 0 || id === 123456789 || others.length)
  throw Error('Choose one real owner ID, without the sample value.')
const db = new Store(home, { maintenance: true })
if (db.get('owner')) throw Error('Already paired')
db.transaction(() => {
  db.set('owner', id)
  if (Number.isInteger(c.history_limit)) db.set('depth', Math.min(30, Math.max(c.history_limit, 0)))
})
console.log('One owner imported. Verify in the panel before use.')
