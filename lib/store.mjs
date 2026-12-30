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
        for (const { k, v } of this.rows('SELECT * FROM settings'))
          this.set(k, JSON.parse(legacy(k) ? protect(v, true) : v))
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
  get(k, def = null) {
    const r = this.one('SELECT v FROM settings WHERE k=?', k)
    return r ? this.dec(r.v, 's:' + k) : def
  }
  set(k, v) {
    this.run('INSERT OR REPLACE INTO settings VALUES(?,?)', k, this.enc(v, 's:' + k))
  }
  add(id, message) {
    return this.run(
      "INSERT OR IGNORE INTO jobs VALUES(?,?,'queued',?,?)",
      id,
      this.enc(message, 'j' + id),
      Date.now(),
      message.owner ?? null,
    ).changes
  }
  queued() {
    return this.one("SELECT count(*) AS n FROM jobs WHERE state IN ('queued','working')").n
  }
  next() {
    const r = this.one("SELECT * FROM jobs WHERE state='queued' ORDER BY created,id LIMIT 1")
    if (!r) return
    this.run("UPDATE jobs SET state='working' WHERE id=?", r.id)
    return { ...r, msg: this.dec(r.payload, 'j' + r.id) }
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
    this.run("DELETE FROM jobs WHERE created<? AND state!='working'", Date.now() - 86400000)
    this.run('DELETE FROM history WHERE created<?', Date.now() - this.get('days', 7) * 86400000)
    this.run('DELETE FROM events WHERE at<?', Date.now() - 30 * 86400000)
  }
  remember(q, a, scope = 'main') {
    if (!this.get('memory', true) || !this.get('depth', 6)) return
    this.run(
      'INSERT INTO history(question,answer,created,scope) VALUES(?,?,?,?)',
      this.enc(q.slice(0, 2500), 'q'),
      this.enc(a.slice(0, 4000), 'a'),
      Date.now(),
      scope,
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
    if (!this.get('memory', true)) return []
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
  forget(scope) {
    if (scope) this.run('DELETE FROM history WHERE scope=?', scope)
    else this.run('DELETE FROM history')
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
  record(tokens = 0, engine = '') {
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
  backup(pass) {
    this.prune()
    const salt = randomBytes(16)
    const payload = {
      version: 1,
      settings: [
        'persona',
        'memory',
        'depth',
        'days',
        'notes',
        'rooms',
        'room',
        'projects',
        'speech',
        'daily',
      ].map((k) => [k, this.get(k)]),
      history: this.rows('SELECT * FROM history')
        .filter((r) => !r.scope.startsWith('guest:'))
        .map((r) => [this.dec(r.question, 'q'), this.dec(r.answer, 'a'), r.created, r.scope]),
    }
    return JSON.stringify({
      salt: salt.toString('base64'),
      body: encrypt(scryptSync(pass, salt, 32), payload, 'raha-backup-1'),
    })
  }
  restore(pass, data) {
    const { salt, body } = JSON.parse(data)
    const obj = decrypt(scryptSync(pass, Buffer.from(salt, 'base64'), 32), body, 'raha-backup-1')
    if (obj.version !== 1) throw Error()
    this.transaction(() => {
      this.forget()
      for (const [k, v] of obj.settings)
        if (
          [
            'persona',
            'memory',
            'depth',
            'days',
            'notes',
            'rooms',
            'room',
            'projects',
            'speech',
            'daily',
          ].includes(k)
        ) {
          if (v == null) this.run('DELETE FROM settings WHERE k=?', k)
          else this.set(k, v)
        }
      for (const [q, a, t, scope] of obj.history)
        this.run(
          'INSERT INTO history(question,answer,created,scope) VALUES(?,?,?,?)',
          this.enc(q, 'q'),
          this.enc(a, 'a'),
          t,
          scope,
        )
      this.prune()
    })
  }
}
