import { buildStatus } from './grokbuild.mjs'
import { digits } from './conversations.mjs'
import { hermesStatus, validGrok } from './hermes.mjs'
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
      accounts: db.accounts(id),
      slot: db.slot(id),
      checked: db.get('p:' + db.slot(id) + ':checked'),
      lastSuccess: db.get('p:' + db.slot(id) + ':lastSuccess'),
      names: db.get('provider:' + id)?.names || [],
      url: id === 'custom' ? db.get('provider:custom')?.base : undefined,
      configured: !!db.get('provider:' + id),
    })),
    hermes: hermesStatus(db),
    grokbuild: buildStatus(db),
    profile: db.slot(),
    archives: db.get('archives', []),
    voiceSpeed: db.get('voiceSpeed', 155),
    speechModel: db.get('speechModel', 'small'),
    voiceWords: db.get('voiceWords', ''),
    guestDaily: db.get('guestDaily', 20),
    guestLimits: db.get('guestLimits', {}),
    serviceLimits: db.get('serviceLimits', {}),
    theme: db.get('theme', 'system'),
    stream: db.get('stream', true),
    temporary: db.get('temporary', false),
    ocrLang: db.get('ocrLang', 'both'),
    roomStyle: db.get('characters', {})['room:' + current(db)] || '',
    allowImages: db.get('allowImages', false),
    imageModel: db.get('imageModel:' + db.slot(), ''),
    verified: db.get('checked'),
    expired: db.one("SELECT count(*) AS n FROM jobs WHERE state='expired'").n,
    breakdown: db.breakdown(),
    actorUsage: db.rows("SELECT actor,engine,n,units FROM ledger WHERE day=date('now')"),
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
      if (db.get('peer') && db.get('peer') !== name) throw new Notice('برای ربات متفاوت یک حساب تازه بساز.')
      db.set('peer', name)
    } else if (d.cmd === 'provider' && engine === 'hermes') {
      const names = d.manual
        .split(/[,،]/)
        .map((x) => x.trim())
        .filter(Boolean)
      if (names.length > 20 || !names.every(validGrok)) throw new Notice('مدل متنی گراک وارد کن.')
      db.set('provider:hermes', { names })
    } else if (d.cmd === 'provider') configure(db, engine, d)
    else if (providers[engine]?.key) db.set('provider:' + engine, null)
    else throw new Notice('سرویس معتبر نیست.')
    db.deactivate(engine)
    return
  }
  if (d.cmd === 'attachment') {
    if (!b.owner || !b.bot.token) throw new Notice('ربات متصل نیست.')
    const f = attachment(scratch(db.dir), { file_path: d.name, type: d.type })
    await upload(b.bot.token, b.owner, f, new AbortController().signal)
    return
  }
  if (d.cmd !== 'settings') throw new Notice('درخواست نامعتبر است.')
  if (d.profile !== db.slot() || d.room !== current(db))
    throw new Notice('حساب یا گفتگو تغییر کرده است. صفحه را تازه کن.')
  const guests = digits(d.guests)
    .split(/[\s,،]+/)
    .filter(Boolean)
    .map(Number)
  const projects = d.projects.split(/\s+/).filter(Boolean)
  if (guests.length > 10 || guests.some((id) => !Number.isSafeInteger(id) || id <= 0 || id === b.owner))
    throw new Notice('شناسه‌های عددی مهمان باید معتبر و حداکثر ۱۰ مورد باشند.')
  if (projects.length > 20 || projects.some((p) => !repoPattern.test(p)))
    throw new Notice('هر مخزن عمومی را به شکل owner/repo در یک سطر بنویس.')
  db.transaction(() => {
    const impact = db.impact(integer(d.depth, 30), integer(d.days, 365, 1))
    if (impact.count && d.approvedCount !== impact.count)
      throw new Notice('تعداد پیام‌های قابل حذف تغییر کرد. دوباره تأیید کن.')
    if (!d.depth || d.depth < db.get('depth', 6)) db.trim(integer(d.depth, 30))
    const map = {}
    for (const [id, n] of Object.entries(d.guestLimits || {})) {
      if (!guests.includes(Number(id))) throw new Notice('سقف مهمان فقط برای شناسهٔ مجاز پذیرفته می‌شود.')
      map[id] = integer(n, 10000)
    }
    const characters = db.get('characters', {})
    characters['room:' + current(db)] = (d.roomStyle || '').slice(0, 1200)
    const limits = db.get('serviceLimits', {})
    if (b.choice.engine) limits[b.choice.engine] = integer(d.serviceDaily, 10000)
    if (['custom', 'grok'].includes(b.choice.engine) && d.allowImages) {
      if (!/^[a-z0-9._:/-]{1,120}$/i.test(d.imageModel)) throw new Notice('شناسهٔ مدل تصویر وارد کن.')
      db.set('imageModel:' + db.slot(), d.imageModel)
    }
    for (const old of db.get('guests', [])) if (!guests.includes(old)) db.removeGuest(old)
    for (const [k, v] of Object.entries({
      guests,
      characters,
      guestDaily: integer(d.guestDaily, 10000),
      guestLimits: map,
      serviceLimits: limits,
      stream: !!d.stream,
      theme: ['dark', 'light', 'system'].includes(d.theme) ? d.theme : 'system',
      allowImages: !!d.allowImages && ['custom', 'grok'].includes(b.choice.engine),
      ocrLang: ['fas', 'eng', 'both'].includes(d.ocrLang) ? d.ocrLang : 'both',
      speechModel: ['base', 'small', 'medium', 'large-v3-turbo'].includes(d.speechModel)
        ? d.speechModel
        : 'small',
      voiceWords: (d.voiceWords || '').slice(0, 350),
      voiceSpeed: integer(d.voiceSpeed, 260, 85),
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
