import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync, existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { Store } from '../lib/store.mjs'
import { Account } from '../lib/accounts.mjs'
import { Bridge } from '../lib/telegram.mjs'
import { runBuild, buildStatus } from '../lib/grokbuild.mjs'
import { menu } from '../lib/controls.mjs'
import { ocr } from '../lib/documents.mjs'
import { outbound } from '../lib/outbound.mjs'
import { folders, scratch } from '../lib/muse.mjs'
const sig = () => new AbortController().signal
function dir(t) {
  const d = mkdtempSync(join(tmpdir(), 'rh12-'))
  t.after(() => rmSync(d, { recursive: true, force: true }))
  return d
}
function stub(s = new Store()) {
  const requests = [],
    sent = []
  s.set('owner', 13)
  s.set('telegram', { id: 42, token: 'fake' })
  s.activate('ollama', 'text', [{ id: 'text' }])
  const b = new Bridge(
    s,
    new Account(s, 'http://127.0.0.1'),
    async (k, m, v) => {
      sent.push([m, v])
      return {}
    },
    async (...args) => {
      requests.push(args)
      return { text: 'ok' }
    },
  )
  let i = 0
  const send = async (text, props = {}, id = ++i) => {
    await b.receive(
      { update_id: id, message: { text, from: { id: 13 }, chat: { id: 13, type: 'private' }, ...props } },
      sig(),
    )
    for (let j = 0; j < 20 && b.busy; j++) await wait(5)
  }
  return { s, b, requests, sent, send }
}
test('active retention and preview exclude archived and inactive accounts', () => {
  const { s } = stub()
  s.remember('الف', 'ب')
  const pass = 'demo-passphrase'
  s.restore(pass, s.backup(pass), 'archive')
  const id = s.get('archives')[0].id,
    first = s.slot()
  s.switchAccount('ollama', null, 'second')
  s.remember('c', 'd')
  s.run('UPDATE history SET created=created-?', 2 * 86400000)
  assert.equal(s.impact(0, 1).count, 1)
  s.set('days', 1)
  s.prune()
  s.trim(0)
  s.forget()
  s.switchAccount('ollama', first)
  assert.equal(s.history()[0].content, 'الف')
  assert.equal(s.archive(id).history.length, 1)
})
test('transfer requires a fresh account and route', () => {
  const { s, b } = stub()
  const old = s.slot('grokbuild')
  s.set('auth', { access: 'x' })
  s.set('provider:grok', { key: 'x' })
  b.account.begin()
  b.reset()
  assert(!b.choice.model && !s.get('auth') && !s.get('provider:grok') && !b.account.pending)
  assert.notEqual(s.slot('grokbuild'), old)
  assert(!b.owner && !s.get('routes', []).length)
})
test('dequeue without background prune skips stale job', async () => {
  const { s, b, requests, sent } = stub()
  s.add(1, { owner: 13, mode: 'chat', text: 'private' })
  s.run('UPDATE jobs SET created=created-?', 90000000)
  await b.work()
  assert.deepEqual([requests.length, sent.length], [0, 0])
  assert.equal(s.one('select * from jobs').state, 'expired')
})
test('expired batch and restart hold attachments until explicit decision', async () => {
  const { b, s, send, sent } = stub()
  await send('/files')
  b.batch.until = 1
  const f = { document: { file_id: 'never' } }
  await send('', f)
  b.batch = null
  await send('', f)
  assert.equal(s.rows('select * from jobs').length, 0)
  assert(!sent.some(([m]) => m === 'getFile'))
  await send('/cancel')
  assert.equal(s.get('batchPending'), false)
})
test('a command survives process restart without a second toggle', async (t) => {
  const d = dir(t),
    x = stub(new Store(d))
  await x.send('/temp', {}, 44)
  x.s.db.close()
  const y = stub(new Store(d))
  await y.send('/temp', {}, 44)
  assert(y.s.get('temporary'))
  y.s.db.close()
})
test('deleted room callback cannot resurrect a room', async () => {
  const { s, b, send } = stub()
  await send('/room موضوع')
  const data = menu(b, 'rooms').inline_keyboard[1][0].callback_data
  await send('/drop')
  await b.receive(
    {
      update_id: 41,
      callback_query: { data, id: 'q', from: { id: 13 }, message: { chat: { type: 'private', id: 13 } } },
    },
    sig(),
  )
  assert.deepEqual(s.get('rooms'), ['اصلی'])
})
test('temporary mode excludes quoted text and history', async () => {
  const { send, requests } = stub()
  await send('/temp')
  await send('test', { reply_to_message: { text: 'sensitive' } })
  assert.equal(requests[0][3], 'test')
  assert.deepEqual(requests[0][2], [])
})
test('test before pairing counts against both limits after pairing', async () => {
  const { s, send, requests } = stub()
  s.set('daily', 1)
  s.record(8, 'ollama', 0, 'test')
  assert(s.overBudget(13, 'ollama'))
  s.set('daily', 0)
  s.set('serviceLimits', { ollama: 1 })
  await send('test')
  assert.equal(requests.length, 0)
  assert(!s.overBudget(13, 'other'))
})
test('Muse only expires managed files and never sends stale outbound', async (t) => {
  const { s, b, sent } = stub()
  s.dir = dir(t)
  s.activate('muse', 'muse', [])
  const root = scratch(s.dir)
  folders(root)
  const files = [
    'queue/outbound/pending.json',
    'queue/failed/duplicate-old.json',
    'outbox/personal.json',
  ].map((n) => join(root, n))
  for (const f of files) {
    writeFileSync(f, '{"chat_id":13,"text":"old"}')
    utimesSync(f, 1, 1)
  }
  await outbound(b)
  assert.deepEqual(
    files.map((f) => existsSync(f)),
    [false, false, true],
  )
  assert.equal(sent.length, 0)
})
test('guest id never in portable settings', () => {
  const { s } = stub()
  s.set('guestLimits', { 411773: 2 })
  const p = 'test passphrase'
  assert(!JSON.stringify(s.inspectBackup(p, s.backup(p)).obj).includes('411773'))
})
test('counts distinguished by profile, tests, guests and owner', () => {
  const { s } = stub()
  s.record(1, 'ollama', 13)
  s.record(1, 'ollama', 77)
  s.record(0, 'ollama', 13, 'test')
  assert.deepEqual(
    s.breakdown().map((x) => x.kind),
    ['guest', 'owner', 'test'],
  )
  s.switchAccount('ollama', null, 'new')
  s.record(1, 'ollama', 13)
  assert.equal(s.breakdown().length, 4)
})
test('retry does not reconstruct incomplete context', async () => {
  const { s, send, requests } = stub()
  for (const kind of ['attachment', 'quote', 'legacy', 'text']) {
    s.remember(kind === 'text' ? 'z'.repeat(2501) : 'hello', 'ok', 'main', kind)
    await send('/retry')
  }
  assert.equal(requests.length, 0)
})
test('cancel and deadline cover OCR cold start and reap late workers', async () => {
  const png = Buffer.alloc(24)
  png.writeUInt32BE(0x89504e47)
  png.writeUInt32BE(1, 16)
  png.writeUInt32BE(1, 20)
  for (const cancel of [true, false]) {
    let ended = false,
      folder
    const ctrl = new AbortController()
    const p = ocr(
      png,
      'eng',
      ctrl.signal,
      async (a, b, { langPath }) => {
        folder = langPath
        await wait(40)
        return {
          terminate: async () => {
            ended = true
          },
        }
      },
      10,
    )
    if (cancel) ctrl.abort()
    await assert.rejects(p, { name: cancel ? 'AbortError' : 'TimeoutError' })
    assert(folder && !existsSync(folder))
    await wait(60)
    assert(ended)
  }
})
test('reauthorization hint scoped to returning identity and cleared by logout', async () => {
  const { b, s } = stub()
  s.set('auth', { client: 'demo', sub: 'id', hint: 'private' })
  const hint = () => new URL(b.account.begin()).searchParams.get('id_token_hint')
  assert.equal(hint(), 'private')
  await b.account.logout()
  assert.equal(hint(), null)
})
test('attachment error does not invalidate model check', async () => {
  const { s, send } = stub()
  s.set('checked', { model: 'text', at: 10 })
  await send('', { document: { file_id: 'fail' } })
  assert.equal(s.get('checked').at, 10)
})
test(
  'Build isolated CLI, model allowlist, denial, quota, cancellation, missing binary',
  { skip: process.platform === 'win32' },
  async (t) => {
    const d = dir(t),
      s = new Store()
    s.dir = d
    const bin = join(d, 'grok')
    const env = {
      RAHA_GROK_BIN: bin,
      XAI_API_KEY: 'fake',
      OPENAI_API_KEY: 'fake',
      TELEGRAM_BOT_TOKEN: 'fake',
    }
    for (const [k, v] of Object.entries(env)) {
      const old = process.env[k]
      process.env[k] = v
      t.after(() => {
        if (old === undefined) delete process.env[k]
        else process.env[k] = old
      })
    }
    const h = join(d, 'grokbuild', s.slot('grokbuild'), '.grok')
    mkdirSync(h, { recursive: true })
    writeFileSync(join(h, 'auth.json'), '{}')
    writeFileSync(
      bin,
      '#!/usr/bin/env node\n' +
        "const a=process.argv;e=process.env\nif(e.XAI_API_KEY||e.OPENAI_API_KEY||e.TELEGRAM_BOT_TOKEN||!e.GROK_HOME||!a.includes('--deny')||!a.includes('--no-memory')||a.includes('hello'))process.exit(1)\nconst q=JSON.parse(require('fs').readFileSync(0,'utf8')).message\nif(q==='hello')console.log(JSON.stringify({text:'سلام',stopReason:'end_turn'}))\nelse if(q==='wait')setTimeout(()=>{},10000)\nelse {console.error(q);process.exit(1)}",
      { mode: 0o700 },
    )
    const ask = (q, m = 'grok-4.6', signal = sig()) => runBuild(s, m, [], q, signal)
    assert.equal((await ask('hello')).text, 'سلام')
    for (const code of [401, 403, 429]) await assert.rejects(ask('' + code), (e) => e.code === code)
    await assert.rejects(ask('hello', 'other'))
    const c = new AbortController(),
      pending = ask('wait', 'grok-4.6', c.signal)
    c.abort()
    await assert.rejects(pending)
    writeFileSync(join(h, 'config.toml'), 'api_key="fake"')
    await assert.rejects(ask('hello'))
    rmSync(bin)
    assert(!buildStatus(s).installed)
  },
)
