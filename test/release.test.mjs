import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { Store } from '../lib/store.mjs'
import { Bridge, split } from '../lib/telegram.mjs'
import { ask, models } from '../lib/models.mjs'
import { configure } from '../lib/providers.mjs'
import { settings } from '../lib/panel.mjs'
import { muse, attachment, folders } from '../lib/muse.mjs'
import { outbound } from '../lib/outbound.mjs'
import { project } from '../lib/conversations.mjs'
import { upload } from '../lib/media.mjs'

const signal = () => new AbortController().signal
function directory(t) {
  const root = mkdtempSync(join(tmpdir(), 'raha-v1-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
function setup() {
  const db = new Store()
  db.set('owner', 7)
  db.set('telegram', { token: 'test', username: 'mybot' })
  db.set('choice', { engine: 'ollama', model: 'local' })
  const calls = []
  const b = new Bridge(
    db,
    { store: db },
    async (tok, method, body) => {
      calls.push({ method, body })
      return true
    },
    async () => ({ text: 'response', tokens: 4 }),
  )
  let uid = 0
  const send = async (text, id = 7) => {
    await b.receive(
      { update_id: ++uid, message: { text, chat: { id, type: 'private' }, from: { id } } },
      signal(),
    )
    for (let i = 0; i < 100 && b.busy; i++) await sleep(3)
    assert.ok(!b.busy)
  }
  return { db, b, calls, send }
}
test('migrate v0.1.0 history and rescan without changing host', (t) => {
  const dir = directory(t)
  const file = join(dir, 'raha.db')
  const old = new DatabaseSync(file)
  old.exec(
    'CREATE TABLE settings(k TEXT PRIMARY KEY,v TEXT);CREATE TABLE history(id INTEGER PRIMARY KEY, question TEXT,answer TEXT,created INTEGER);CREATE TABLE jobs(id INTEGER PRIMARY KEY,payload TEXT,state TEXT,created INTEGER)',
  )
  old.prepare('INSERT INTO settings VALUES(?,?)').run('host', '"urn:uuid:local-test"')
  old.prepare('INSERT INTO history VALUES(1,?,?,?)').run('private-canary', 'hi', Date.now())
  old.close()
  const db = new Store(dir)
  assert.equal(db.history()[0].content, 'private-canary')
  assert.equal(db.get('host'), 'urn:uuid:local-test')
  db.set('provider:grok', { key: 'provider-canary' })
  db.db.close()
  for (const text of ['private-canary', 'provider-canary']) assert.ok(!readFileSync(file).includes(text))
  const next = new Store(dir)
  assert.equal(next.get('provider:grok').key, 'provider-canary')
  next.db.close()
})
test('portable backup is authenticated and excludes active credentials', () => {
  const { db } = setup()
  db.remember('my secret', 'x')
  const b = db.backup('a long password')
  assert.ok(!b.includes('my secret'))
  const restored = new Store()
  assert.throws(() => restored.restore('wrong', b))
  restored.restore('a long password', b)
  assert.equal(restored.history()[0].content, 'my secret')
  assert.equal(restored.get('telegram'), null)
})
test('privacy: disabling depth removes history', () => {
  const s = new Store()
  s.set('depth', 0)
  s.remember('a', 'b')
  assert.equal(s.history().length, 0)
})
test('4000 character boundary contains no empty message', () => {
  const parts = split('x'.repeat(4000))
  assert.ok(parts.every((x) => x.length > 0))
})
test('late plan-limit event pauses subsequent subscription jobs', async () => {
  const s = new Store()
  const acc = {
    store: s,
    call: async () =>
      new Response(
        'data: ' +
          JSON.stringify({
            type: 'response.failed',
            response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } },
          }) +
          '\n\n',
      ),
  }
  await assert.rejects(ask(acc, { engine: 'chatgpt', model: 'test' }, [], 'a', null, signal()), /سهمیه/)
  assert.equal(s.get('paused'), true)
})
for (const [id, host] of Object.entries({
  grok: 'api.grok.com',
  claude: 'api.anthropic.com',
  gemini: 'generativelanguage.googleapis.com',
  openrouter: 'openrouter.ai',
  custom: 'example.org',
})) {
  test(id + ' sends only its own credential and parses response', async (t) => {
    const { db } = setup()
    configure(db, id, { key: 'provider-canary', url: 'https://example.org/v1' })
    assert.ok(!JSON.stringify(settings(db)).includes('canary'))
    t.mock.method(globalThis, 'fetch', async (u, opts) => {
      assert.equal(new URL(u).hostname, host)
      assert.equal(opts.redirect, 'error')
      assert.equal(
        opts.headers.Authorization || opts.headers['x-api-key'],
        id === 'claude' && u.endsWith('/models') ? 'provider-canary' : 'Bearer provider-canary',
      )
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'demo' }] })
      assert.ok(u.endsWith(id === 'grok' ? '/responses' : '/chat/completions'))
      return Response.json(
        id === 'grok'
          ? { output: [{ type: 'message', content: [{ text: 'valid' }] }] }
          : { choices: [{ message: { content: 'valid' } }] },
      )
    })
    const account = { store: db }
    assert.equal((await models(account, id))[0].id, 'demo')
    assert.equal((await ask(account, { engine: id, model: 'demo' }, [], 'x', null, signal())).text, 'valid')
  })
}
test('no plaintext custom endpoints', () =>
  assert.throws(() => configure(new Store(), 'custom', { url: 'http://example.org' })))
test('local guest chats separated, blocked from personal plan', async () => {
  const { db, send, calls } = setup()
  db.set('guests', [8])
  await send('private')
  await send('guest', 8)
  assert.equal(db.history()[0].content, 'private')
  assert.equal(db.history('guest:8')[0].content, 'guest')
  assert.equal(calls.at(-1).body.chat_id, 8)
  const count = calls.length
  db.set('choice', { engine: 'chatgpt', model: 'demo' })
  await send('test', 8)
  assert.equal(calls.length, count)
})
test('rooms keep independent context', async () => {
  const { db, send } = setup()
  await send('one')
  await send('/room دوم')
  await send('two')
  assert.equal(db.history('room:دوم')[0].content, 'two')
  await send('/drop')
  assert.equal(db.history('room:دوم').length, 0)
  assert.equal(db.history()[0].content, 'one')
})
test('bot to bot accepts one correlated reply without recursion', async () => {
  const { db, b } = setup()
  db.set('peer', '@myotherbot')
  db.set('choice', { engine: 'peer', model: '@myotherbot' })
  b.tg = async () => ({ chat: { id: 22 }, message_id: 36 })
  const res = b.peer('hi', signal())
  await sleep(5)
  const msg = (id, rid, text) =>
    b.receive({
      message: {
        text,
        from: { id, is_bot: true },
        chat: { type: 'private', id },
        reply_to_message: { message_id: rid },
      },
    })
  await msg(23, 36, 'wrong')
  await msg(22, 37, 'wrong')
  await msg(22, 36, 'yes')
  assert.deepEqual(await res, { text: 'yes' })
  await msg(22, 36, 'repeat')
  assert.equal(db.queued(), 0)
})
test('muse cleans media and rejects a mismatched destination', async (t) => {
  const root = directory(t)
  const promise = muse(root, { owner: 7, text: 'hi' }, [], { bytes: Buffer.from('x') }, signal(), '')
  const name = readdirSync(join(root, 'queue', 'requests'))[0]
  writeFileSync(join(root, 'queue', 'replies', name), JSON.stringify({ chat_id: 8, text: 'wrong' }))
  await assert.rejects(promise, /مقصد/)
  for (const d of ['media', 'requests', 'replies'])
    assert.equal(readdirSync(join(root, 'queue', d)).length, 0)
})
test('muse valid reply includes approved attachment', async (t) => {
  const root = directory(t)
  const promise = muse(root, { owner: 7, text: 'hi' }, [], null, signal(), '')
  const name = readdirSync(join(root, 'queue', 'requests'))[0]
  writeFileSync(join(root, 'outbox', 'report.txt'), 'hello')
  writeFileSync(
    join(root, 'queue', 'replies', name),
    JSON.stringify({ text: 'ok', attachments: [{ file_path: 'report.txt' }] }),
  )
  assert.equal((await promise).files[0].bytes.toString(), 'hello')
  assert.throws(() => attachment(root, { file_path: '../something' }))
})
test('missing outbound attachment never duplicates text', async (t) => {
  const { db, b, calls } = setup()
  db.dir = directory(t)
  db.set('choice', { engine: 'muse', model: 'muse' })
  const root = join(db.dir, 'muse')
  folders(root)
  writeFileSync(
    join(root, 'queue', 'outbound', 'id.json'),
    JSON.stringify({ chat_id: 7, text: 'test', attachments: [{ file_path: 'absent.txt' }] }),
  )
  for (let i = 0; i < 8; i++) await outbound(b)
  assert.ok(existsSync(join(root, 'queue', 'failed', 'id.json')))
  assert.equal(calls.length, 0)
})
test('public GitHub commands use read-only API', async (t) => {
  const { db } = setup()
  db.set('projects', ['owner/project'])
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://api.github.com/repos/owner/project/actions/runs?per_page=4')
    assert.ok(!opts.method && !opts.headers.Authorization)
    return Response.json({ workflow_runs: [{ name: 'build', status: 'completed' }] })
  })
  assert.match(await project(db, '/ci 1'), /completed/)
})
test('daily cap prevents generation', async () => {
  const { db, calls, send } = setup()
  db.set('daily', 1)
  await send('first')
  await send('second')
  assert.equal(db.today().requests, 1)
  assert.match(calls.at(-1).body.text, /سقف/)
})
test('attachment transport uses actual multipart', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.ok(url.endsWith('/sendVoice'))
    assert.equal(options.body.get('chat_id'), '7')
    assert.equal(options.body.get('voice').size, 2)
    return Response.json({ ok: true })
  })
  await upload('fake', 7, { type: 'voice', name: 'a.mp3', bytes: Buffer.from('hi') }, signal())
})
