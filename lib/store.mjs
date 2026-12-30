import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdirSync, chmodSync } from 'node:fs'

function protect(input, decode = false) {
  if (process.platform !== 'win32') return input
  const operation = decode ? 'Unprotect' : 'Protect'
  const script =
    'Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $r=[Security.Cryptography.ProtectedData]::' +
    operation +
    '($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($r))'
  const result = execFileSync(
    join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      input: decode ? input : Buffer.from(input).toString('base64'),
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true,
    },
  )
  return decode ? Buffer.from(result, 'base64').toString() : result
}
import { randomBytes, createCipheriv, createDecipheriv, scryptSync } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
export const home =
  process.env.RAHA_HOME ||
  join(process.platform === 'win32' ? process.env.LOCALAPPDATA : homedir(), '.raha-ai-bridge')
const legacy = (k) => ['auth', 'telegram'].includes(k)
const day = () => new Date().toISOString().slice(0, 10)
function encrypt(key, value, context) {
  const nonce = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(context))
  return (
    'v1:' +
    Buffer.concat([
      nonce,
      cipher.update(JSON.stringify(value), 'utf8'),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString('base64')
  )
}
function decrypt(key, value, context) {
  const b = Buffer.from(value.slice(3), 'base64')
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12))
  d.setAAD(Buffer.from(context))
  d.setAuthTag(b.subarray(-16))
  return JSON.parse(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString())
}
export class Store {
  constructor(dir, { maintenance = false } = {}) {
    this.dir = dir
    this.key = randomBytes(32)
    if (dir) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      if (process.platform !== 'win32') chmodSync(dir, 0o700)
      const file = join(dir, 'storage.key')
      if (!existsSync(file))
        writeFileSync(file, protect(this.key.toString('base64')), { mode: 0o600, flag: 'wx' })
      this.key = Buffer.from(protect(readFileSync(file, 'utf8'), true), 'base64')
    }
    this.db = new DatabaseSync(dir ? join(dir, 'raha.db') : ':memory:')
    this.db.exec(
      'PRAGMA secure_delete=ON; PRAGMA busy_timeout=3000; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT); CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, payload TEXT, state TEXT, created INTEGER); CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, question TEXT,answer TEXT,created INTEGER); CREATE TABLE IF NOT EXISTS usage(day TEXT PRIMARY KEY, requests INTEGER,tokens INTEGER); CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,at INTEGER,kind TEXT,engine TEXT,units INTEGER);',
    )
    this.transaction(() => {
      if (!this.one("SELECT name FROM pragma_table_info('history') WHERE name='scope'")) {
        this.db.exec(
          "ALTER TABLE history ADD COLUMN scope TEXT DEFAULT 'main'; ALTER TABLE jobs ADD COLUMN actor INTEGER",
        )
        this.legacy = true
        for (const { k, v } of this.rows('SELECT * FROM settings'))
          this.set(k, JSON.parse(legacy(k) ? protect(v, true) : v))
        this.legacy = false
        for (const r of this.rows('SELECT * FROM history'))
          this.run(
            'UPDATE history SET question=?,answer=? WHERE id=?',
            this.enc(r.question, 'q'),
            this.enc(r.answer, 'a'),
            r.id,
          )
        for (const r of this.rows('SELECT * FROM jobs WHERE payload IS NOT NULL')) {
          const m = JSON.parse(r.payload)
          this.run(
            'UPDATE jobs SET payload=?,actor=? WHERE id=?',
            this.enc(m, 'j' + r.id),
            m.owner ?? null,
            r.id,
          )
        }
      }
      if (!this.get('host')) this.set('host', 'urn:uuid:' + randomUUID())
      this.db.exec(
        'CREATE TABLE IF NOT EXISTS ledger(day TEXT, actor INTEGER, engine TEXT,n INTEGER,units INTEGER, PRIMARY KEY(day,actor,engine))',
      )
      if (!this.raw('v11')) {
        const engine = this.raw('choice', {}).engine || 'offline'
        this.run('UPDATE history SET scope=?||scope', this.slot() + '|')
        for (const k of ['room', 'rooms', 'notes', 'persona'])
          if (this.raw(k) != null) {
            this.set(k, this.raw(k))
            this.run('DELETE FROM settings WHERE k=?', k)
          }
        this.run(
          'INSERT OR IGNORE INTO ledger SELECT day,?,?,requests,tokens FROM usage',
          this.get('owner') || 0,
          engine,
        )
        if (this.raw('choice', {}).model) this.saveRoute()
        if (this.get('provider:custom')?.base)
          this.set('destination:' + this.slot('custom'), this.get('provider:custom').base)
        this.set('v11', true)
      }
      this.db.exec(
        'CREATE TABLE IF NOT EXISTS receipts(bot INTEGER,id INTEGER,at INTEGER,PRIMARY KEY(bot,id)); CREATE TABLE IF NOT EXISTS activity(day TEXT,slot TEXT,engine TEXT,kind TEXT,n INTEGER,tokens INTEGER,PRIMARY KEY(day,slot,engine,kind))',
      )
      if (!this.one("SELECT name FROM pragma_table_info('history') WHERE name='source'")) {
        this.db.exec("ALTER TABLE history ADD COLUMN source TEXT DEFAULT 'legacy'")
        for (const k of ['days', 'memory', 'depth']) {
          const v = this.raw(k)
          if (v != null) {
            for (const id of new Set([
              ...Object.values(this.raw('slots', {})),
              ...this.raw('accounts', []).map((x) => x.id),
              this.slot(),
            ]))
              this.set('p:' + id + ':' + k, v)
            this.run('DELETE FROM settings WHERE k=?', k)
          }
        }
      }
      if (!maintenance) this.run("UPDATE jobs SET state='interrupted',payload=NULL WHERE state='working'")
      this.prune()
    })
  }
  enc(v, k) {
    return encrypt(this.key, v, k)
  }
  dec(v, k) {
    return decrypt(this.key, v, k)
  }
  transaction(fn) {
    if (this.db.isTransaction) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  run(sql, ...a) {
    return this.db.prepare(sql).run(...a)
  }
  one(sql, ...a) {
    return this.db.prepare(sql).get(...a)
  }
  rows(sql, ...a) {
    return this.db.prepare(sql).all(...a)
  }
  raw(k, def = null) {
    const r = this.one('SELECT v FROM settings WHERE k=?', k)
    return r ? this.dec(r.v, 's:' + k) : def
  }
  slot(engine = this.raw('choice', {}).engine || 'offline') {
    let list = this.raw('slots', {})
    if (!Object.hasOwn(list, engine)) {
      list[engine] = randomUUID()
      this.set('slots', list)
    }
    return list[engine]
  }
  name(k) {
    if (this.legacy) return k
    if (
      [
        'days',
        'depth',
        'memory',
        'roomKeys',
        'room',
        'rooms',
        'notes',
        'persona',
        'temporary',
        'characters',
        'checked',
        'allowImages',
      ].includes(k)
    )
      return 'p:' + this.slot() + ':' + k
    return k
  }
  get(k, def = null) {
    return this.raw(this.name(k), def)
  }
  set(k, v) {
    k = this.name(k)
    if (v?.at && k.startsWith('p:') && k.endsWith(':checked')) this.set(k.slice(0, -7) + 'lastSuccess', v)

    this.run('INSERT OR REPLACE INTO settings VALUES(?,?)', k, this.enc(v, 's:' + k))
  }
  accounts(engine) {
    const items = this.raw('accounts', []).filter((x) => x.engine === engine)
    const id = this.slot(engine)
    if (!items.some((x) => x.id === id)) items.push({ id, engine, name: 'پیش‌فرض' })
    return items
  }
  switchAccount(engine, id, label = '') {
    if (this.queued()) throw Error('busy')
    return this.transaction(() => {
      let all = this.accounts(engine)
      const old = this.slot(engine)
      if (!id) {
        if (all.length >= 12 || !label.trim()) throw Error('name')
        id = randomUUID()
        all.push({ engine, id, name: label.trim().slice(0, 40) })
      }
      if (!all.some((a) => a.id === id)) throw Error('account')
      if (id === old) return
      this.set('accounts', [...this.raw('accounts', []).filter((x) => x.engine !== engine), ...all])
      const ks =
        engine === 'chatgpt'
          ? ['auth', 'paused', 'welcome']
          : engine === 'peer'
            ? ['peer']
            : ['provider:' + engine]
      for (const k of ks) {
        this.set('stash:' + old + ':' + k, this.get(k))
        this.set(k, this.raw('stash:' + id + ':' + k, k === 'auth' ? {} : k === 'peer' ? '' : null))
        this.run('DELETE FROM settings WHERE k=?', 'stash:' + id + ':' + k)
      }
      this.set('slots', { ...this.raw('slots'), [engine]: id })
      if (this.get('choice', {}).engine === engine) {
        this.set('choice', { engine })
        this.set('options', [])
      }
      return id
    })
  }
  saveRoute() {
    const { engine, model } = this.get('choice', {})
    if (!model) return
    const id = this.slot(engine)
    this.set('routes', [...this.raw('routes', []).filter((r) => r.id !== id), { id, engine, model }])
    this.set('catalog:' + id, this.get('options', []))
  }
  deactivate(engine) {
    const id = this.slot(engine)
    this.set(
      'routes',
      this.get('routes', []).filter((x) => x.id !== id),
    )
    this.set('p:' + id + ':checked', null)
    if (this.get('choice', {}).engine === engine) {
      this.set('choice', { engine })
      this.set('options', [])
    }
  }
  activate(engine, model, items) {
    this.transaction(() => {
      this.set('choice', { engine, model })
      this.set('options', items)
      this.saveRoute()
    })
  }
  add(id, message) {
    return this.run(
      "INSERT OR IGNORE INTO jobs VALUES(?,?,'queued',?,?)",
      id,
      this.enc({ ...message, slot: this.slot() }, 'j' + id),
      Date.now(),
      message.owner ?? null,
    ).changes
  }
  queued() {
    return this.one("SELECT count(*) AS n FROM jobs WHERE state IN ('queued','working')").n
  }
  claim(bot, id) {
    if (!Number.isSafeInteger(id)) return false
    return !!this.run('INSERT OR IGNORE INTO receipts VALUES(?,?,?)', bot || 0, id, Date.now()).changes
  }
  next() {
    return this.transaction(() => {
      this.prune()
      const r = this.one(
        "SELECT * FROM jobs WHERE state='queued' ORDER BY CASE WHEN actor=? THEN 0 ELSE 1 END, created,id LIMIT 1",
        this.get('owner'),
      )
      if (!r) return
      this.run("UPDATE jobs SET state='working' WHERE id=?", r.id)
      return { ...r, msg: this.dec(r.payload, 'j' + r.id) }
    })
  }
  done(id, state) {
    this.run('UPDATE jobs SET state=?,payload=NULL WHERE id=?', state, id)
  }
  cancel(actor = null) {
    this.run(
      "UPDATE jobs SET state='cancelled',payload=NULL WHERE state IN ('working','queued') AND (? IS NULL OR actor=?)",
      actor,
      actor,
    )
  }
  prune() {
    const expired = this.run(
      "UPDATE jobs SET state='expired',payload=NULL WHERE state='queued' AND created<?",
      Date.now() - 86400000,
    )
    this.run("DELETE FROM jobs WHERE state='expired' AND created<?", Date.now() - 90 * 86400000)
    if (expired.changes) this.event('expired', 'queue', expired.changes)
    this.run(
      "DELETE FROM jobs WHERE created<? AND state NOT IN ('working','queued','expired')",
      Date.now() - 30 * 86400000,
    )
    this.run("DELETE FROM ledger WHERE day<date('now','-30 days')")
    this.run("DELETE FROM activity WHERE day<date('now','-30 days')")
    this.run('DELETE FROM receipts WHERE at<?', Date.now() - 90 * 86400000)
    this.run(
      'DELETE FROM history WHERE scope LIKE ? AND created<?',
      this.slot() + '|%',
      Date.now() - this.get('days', 7) * 86400000,
    )
    this.run('DELETE FROM events WHERE at<?', Date.now() - 30 * 86400000)
  }
  remember(q, a, scope = 'main', source = 'text') {
    if (this.ephemeral(scope) || !this.get('memory', true) || !this.get('depth', 6)) return
    scope = this.slot() + '|' + scope
    this.run(
      'INSERT INTO history(question,answer,created,scope,source) VALUES(?,?,?,?,?)',
      this.enc(q.slice(0, 2500), 'q'),
      this.enc(a.slice(0, 4000), 'a'),
      Date.now(),
      scope,
      q.length > 2500 ? 'long' : source,
    )
    this.run(
      'DELETE FROM history WHERE scope=? AND id NOT IN (SELECT id FROM history WHERE scope=? ORDER BY id DESC LIMIT ?)',
      scope,
      scope,
      this.get('depth', 6),
    )
    this.prune()
  }
  history(scope = 'main') {
    this.prune()
    if (this.ephemeral(scope) || !this.get('memory', true)) return []
    scope = this.slot() + '|' + scope
    return this.rows(
      'SELECT * FROM history WHERE scope=? ORDER BY id DESC LIMIT ?',
      scope,
      this.get('depth', 6),
    )
      .reverse()
      .flatMap((r) => [
        { role: 'user', content: this.dec(r.question, 'q') },
        { role: 'assistant', content: this.dec(r.answer, 'a') },
      ])
  }
  ephemeral(scope) {
    return !scope.startsWith('guest:') && this.get('temporary', false)
  }
  search(text) {
    if (!this.get('memory', true) || this.get('temporary')) return []
    const q = text.trim().toLowerCase()
    if (!q) return []
    this.prune()
    const found = []
    for (const r of this.rows(
      'SELECT * FROM history WHERE scope LIKE ? AND scope NOT LIKE ? ORDER BY id DESC LIMIT 600',
      this.slot() + '|%',
      this.slot() + '|guest:%',
    )) {
      const value = this.dec(r.question, 'q') + ' · ' + this.dec(r.answer, 'a')
      const i = value.toLowerCase().indexOf(q)
      if (i < 0) continue
      const room = r.scope.slice(this.slot().length + 1)
      found.push({
        room: room === 'main' ? 'اصلی' : room.slice(5),
        text: value.slice(Math.max(0, i - 40), i + 135),
      })
      if (found.length === 12) break
    }
    return found
  }
  forget(scope) {
    if (scope) this.run('DELETE FROM history WHERE scope=?', this.slot() + '|' + scope)
    else this.run('DELETE FROM history WHERE scope LIKE ?', this.slot() + '|%')
  }
  forgetAll() {
    this.run('DELETE FROM history')
  }
  removeGuest(actor) {
    this.run('DELETE FROM history WHERE scope LIKE ?', '%|guest:' + actor)
  }
  latestSource(scope) {
    return this.one(
      'SELECT source FROM history WHERE scope=? ORDER BY id DESC LIMIT 1',
      this.slot() + '|' + scope,
    )?.source
  }
  impact(depth, days) {
    const engine = this.get('choice', {}).engine || 'offline'
    const count = this.one(
      'SELECT count(*) n FROM (SELECT created,row_number() OVER(PARTITION BY scope ORDER BY id DESC) pos FROM history WHERE scope LIKE ?) WHERE pos>? OR created<?',
      this.slot() + '|%',
      depth,
      Date.now() - days * 86400000,
    ).n
    return {
      count,
      profile: this.slot(),
      label: engine + ' · ' + this.accounts(engine).find((a) => a.id === this.slot()).name,
    }
  }
  trim(depth) {
    this.run(
      'DELETE FROM history WHERE id IN (SELECT id FROM (SELECT id,ROW_NUMBER() OVER (PARTITION BY scope ORDER BY id DESC) pos FROM history WHERE scope LIKE ?) WHERE pos>?)',
      this.slot() + '|%',
      depth,
    )
  }
  overBudget(actor, engine) {
    const owner = actor === (this.get('owner') || 0)
    const cap = owner
      ? this.get('daily', 0)
      : (this.get('guestLimits', {})[actor] ?? this.get('guestDaily', 20))
    const per = this.get('serviceLimits', {})[engine]
    const used = (e) => this.spent(actor, e) + (owner && actor !== 0 ? this.spent(0, e) : 0)
    return (cap > 0 && used() >= cap) || (per > 0 && used(engine) >= per)
  }
  breakdown() {
    return this.rows('SELECT * FROM activity WHERE day=? ORDER BY engine,slot,kind', day()).map((x) => ({
      ...x,
      label: this.accounts(x.engine).find((a) => a.id === x.slot)?.name || '—',
    }))
  }
  spent(actor, engine) {
    return this.one(
      'SELECT coalesce(sum(n),0) AS n FROM ledger WHERE day=? AND actor=?' + (engine ? ' AND engine=?' : ''),
      day(),
      actor,
      ...(engine ? [engine] : []),
    ).n
  }
  event(kind, engine = '', units = 0) {
    this.run(
      'INSERT INTO events(at,kind,engine,units) VALUES(?,?,?,?)',
      Date.now(),
      kind,
      engine,
      Number(units) || 0,
    )
  }
  record(
    tokens = 0,
    engine = '',
    actor = this.get('owner') || 0,
    kind = actor === (this.get('owner') || 0) ? 'owner' : 'guest',
  ) {
    this.run(
      'INSERT INTO activity VALUES(?,?,?,?,1,?) ON CONFLICT(day,slot,engine,kind) DO UPDATE SET n=n+1,tokens=tokens+excluded.tokens',
      day(),
      this.slot(engine),
      engine,
      kind,
      Number(tokens) || 0,
    )
    this.run(
      'INSERT INTO ledger VALUES(?,?,?,1,?) ON CONFLICT(day,actor,engine) DO UPDATE SET n=n+1,units=units+excluded.units',
      day(),
      actor,
      engine,
      Number(tokens) || 0,
    )
    this.run(
      'INSERT INTO usage VALUES(?,1,?) ON CONFLICT(day) DO UPDATE SET requests=requests+1,tokens=tokens+excluded.tokens',
      day(),
      Number(tokens) || 0,
    )
    this.event('response', engine, tokens)
  }
  today() {
    return this.one('SELECT * FROM usage WHERE day=?', day()) || { requests: 0, tokens: 0 }
  }
  quota(engine, headers) {
    const fields = [
      ['x-ratelimit-remaining-requests', 'درخواست'],
      ['x-ratelimit-remaining-tokens', 'توکن'],
      ['anthropic-ratelimit-requests-remaining', 'درخواست'],
      ['anthropic-ratelimit-tokens-remaining', 'توکن'],
    ]
    const text = fields
      .map(([name, label]) => {
        const v = headers?.get?.(name)
        return v && /^\d{1,16}$/.test(v) ? v + ' ' + label : null
      })
      .filter(Boolean)
      .join(' · ')
    if (text) this.set('q:' + this.slot(engine), { at: Date.now(), text })
  }
  identity() {
    return {
      profile: this.slot(),
      engine: this.get('choice', {}).engine || 'offline',
      owner: this.get('owner'),
      bot: this.get('telegram', {})?.id || null,
    }
  }
  backup(pass) {
    this.prune()
    const salt = randomBytes(16),
      id = this.identity()
    const obj = {
      version: 2,
      id,
      settings: portable.map((k) => [k, this.get(k)]),
      history: this.rows(
        'SELECT * FROM history WHERE scope LIKE ? AND scope NOT LIKE ? ORDER BY id',
        id.profile + '|%',
        id.profile + '|guest:%',
      ).map((r) => [
        this.dec(r.question, 'q'),
        this.dec(r.answer, 'a'),
        r.created,
        r.scope.slice(id.profile.length + 1),
      ]),
    }
    return JSON.stringify({
      salt: salt.toString('base64'),
      body: encrypt(scryptSync(pass, salt, 32), obj, 'raha-backup-1'),
    })
  }
  inspectBackup(pass, data) {
    const { salt, body } = JSON.parse(data)
    const obj = decrypt(scryptSync(pass, Buffer.from(salt, 'base64'), 32), body, 'raha-backup-1')
    if (![1, 2].includes(obj.version) || !Array.isArray(obj.settings) || !Array.isArray(obj.history))
      throw Error('invalid')
    const id = this.identity()
    const match = obj.version === 2 && Object.keys(id).every((k) => obj.id[k] === id[k])
    return { obj, match }
  }
  restore(pass, data, mode = 'safe') {
    const { obj, match } = this.inspectBackup(pass, data)
    const empty = !this.raw('choice') && !this.get('owner') && !this.one('SELECT id FROM history LIMIT 1')
    if (!match && (!empty || mode === 'replace') && mode !== 'archive') throw Error('different account')
    const archive = mode === 'archive' || (!match && !empty)
    return this.transaction(() => {
      const target = archive ? 'archive-' + randomUUID() : this.slot()
      if (archive)
        this.set('archives', [
          ...this.get('archives', []),
          { id: target, engine: obj.id?.engine || 'legacy', at: Date.now() },
        ])
      else this.forget()
      for (const [k, v] of obj.settings)
        if (portable.includes(k)) {
          if (archive && target !== this.slot()) {
            this.set('p:' + target + ':' + k, v)
            continue
          }
          if (v == null) this.run('DELETE FROM settings WHERE k=?', this.name(k))
          else this.set(k, v)
        }
      for (const [q, a, t, scope] of obj.history)
        if (scope === 'main' || scope.startsWith('room:'))
          this.run(
            'INSERT INTO history(question,answer,created,scope) VALUES(?,?,?,?)',
            this.enc(q, 'q'),
            this.enc(a, 'a'),
            t,
            target + '|' + scope,
          )
      this.prune()
      return archive ? 'archive' : 'restored'
    })
  }
  archive(id, remove) {
    if (!this.get('archives', []).some((x) => x.id === id)) throw Error('missing')
    if (remove) {
      this.run('DELETE FROM history WHERE scope LIKE ?', id + '|%')
      this.run('DELETE FROM settings WHERE k LIKE ?', 'p:' + id + ':%')
      this.set(
        'archives',
        this.get('archives').filter((x) => x.id !== id),
      )
      return {}
    }
    this.prune()
    return {
      notes: this.raw('p:' + id + ':notes', ''),
      persona: this.raw('p:' + id + ':persona', ''),
      history: this.rows('SELECT * FROM history WHERE scope LIKE ? ORDER BY id', id + '|%').map((r) => ({
        room: r.scope.slice(id.length + 1),
        q: this.dec(r.question, 'q'),
        a: this.dec(r.answer, 'a'),
      })),
    }
  }
}
const portable = [
  'persona',
  'characters',
  'memory',
  'depth',
  'days',
  'notes',
  'rooms',
  'room',
  'projects',
  'speech',
  'listen',
  'rtl',
  'daily',
  'theme',
  'guestDaily',
  'serviceLimits',
  'stream',
  'voiceWords',
  'speechModel',
  'voiceSpeed',
  'ocrLang',
]
