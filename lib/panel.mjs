import { Notice } from './accounts.mjs'
import { providers, configure } from './providers.mjs'
import { repoPattern, rooms, current } from './conversations.mjs'
import { attachment, scratch } from './muse.mjs'
import { upload } from './media.mjs'
function integer(v, max, min = 0) {
  if (!Number.isInteger(v) || v > max || v < min) throw new Notice('مقدار عددی مجاز نیست.')
  return v
}
export function settings(db) {
  return {
    services: Object.entries(providers).map(([id, p]) => ({
      id,
      label: p.label,
      key: !!p.key,
      configured: !!db.get('provider:' + id),
    })),
    peer: db.get('peer', ''),
    projects: db.get('projects', []),
    guests: db.get('guests', []),
    persona: db.get('persona', ''),
    notes: db.get('notes', ''),
    daily: db.get('daily', 0),
    days: db.get('days', 7),
    depth: db.get('depth', 6),
    speech: db.get('speech', false),
    listen: db.get('listen', false),
    rtl: db.get('rtl', true),
    room: current(db),
    rooms: rooms(db),
    events: db.rows('SELECT at,kind,engine,units FROM events ORDER BY id DESC LIMIT 8'),
    usage: db.rows(
      "SELECT engine,count(*) AS n,sum(units) AS units FROM events WHERE kind='response' GROUP BY engine",
    ),
  }
}
export async function manage(db, b, d) {
  if (db.queued() || b.busy) throw new Notice('صبر کن تا صف خالی شود.')
  if (['provider', 'remove', 'peer'].includes(d.cmd)) {
    const engine = d.cmd === 'peer' ? 'peer' : d.engine
    if (d.cmd === 'peer') {
      const name = d.username.trim()
      if (
        !/^@[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(name) ||
        name.slice(1).toLowerCase() === b.bot.username?.toLowerCase()
      )
        throw new Notice('نام کاربری ربات دیگری وارد کن.')
      db.set('peer', name)
    } else if (d.cmd === 'provider') configure(db, engine, d)
    else if (providers[engine]?.key) db.set('provider:' + engine, null)
    else throw new Notice('سرویس معتبر نیست.')
    if (b.choice.engine === engine) {
      db.forget()
      db.set('notes', '')
      db.set('persona', '')
      db.set('choice', {})
      db.set('options', [])
    }
    return
  }
  if (d.cmd === 'attachment') {
    if (!b.owner || !b.bot.token) throw new Notice('ربات متصل نیست.')
    const f = attachment(scratch(db.dir), { file_path: d.name, type: d.type })
    await upload(b.bot.token, b.owner, f, new AbortController().signal)
    return
  }
  if (d.cmd !== 'settings') throw new Notice('درخواست نامعتبر است.')
  const guests = d.guests
    .split(/[\s,،]+/)
    .filter(Boolean)
    .map(Number)
  const projects = d.projects.split(/\s+/).filter(Boolean)
  if (guests.length > 10 || guests.some((id) => !Number.isSafeInteger(id) || id <= 0 || id === b.owner))
    throw new Notice('شناسه‌های عددی مهمان باید معتبر و حداکثر ۱۰ مورد باشند.')
  if (projects.length > 20 || projects.some((p) => !repoPattern.test(p)))
    throw new Notice('هر مخزن عمومی را به شکل owner/repo در یک سطر بنویس.')
  db.transaction(() => {
    if (!d.depth || d.depth < db.get('depth', 6)) db.forget()
    for (const old of db.get('guests', [])) if (!guests.includes(old)) db.forget('guest:' + old)
    for (const [k, v] of Object.entries({
      guests,
      projects,
      persona: d.persona.slice(0, 1200),
      notes: d.notes.slice(0, 3000),
      days: integer(d.days, 365, 1),
      depth: integer(d.depth, 30),
      daily: integer(d.daily, 10000),
      listen: !!d.listen,
      speech: !!d.speech,
      rtl: !!d.rtl,
    }))
      db.set(k, v)
    db.prune()
  })
}
