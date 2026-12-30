import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../lib/store.mjs'
import { Account, issuer, Notice, verifyIdentity } from '../lib/accounts.mjs'
import { ask, streamResult, models } from '../lib/models.mjs'
import { Bridge, split, download } from '../lib/telegram.mjs'
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const key = { ...publicKey.export({ format: 'jwk' }), kid: 'demo' }
const scope = 'openid offline_access resource.invoke chatgpt.tokens.use.direct'
const encoded = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
function token(extra = {}) {
  const body =
    encoded({ alg: 'RS256', kid: key.kid }) +
    '.' +
    encoded({ iss: issuer, sub: 'User', exp: Date.now() / 1000 + 400, nonce: 'abc', aud: 'app', ...extra })
  return body + '.' + sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')
}
function create() {
  const db = new Store()
  const account = new Account(db, 'http://127.0.0.1:18764')
  const calls = []
  const tg = async (t, m, d) => {
    calls.push([m, d])
    return true
  }
  const b = new Bridge(db, account, tg, async () => ({ text: 'سلام', tokens: 88 }))
  db.set('telegram', { token: 'fake', id: 3, username: 'test' })
  db.set('choice', { engine: 'chatgpt', model: 'demo' })
  return { db, account, calls, b }
}
const update = (id, text, uid = 1, extras = {}) => ({
  update_id: uid,
  message: { from: { id }, chat: { type: 'private', id }, text, ...extras },
})
async function idle(b) {
  for (let i = 0; i < 100 && b.busy; i++) await pause(5)
  assert.ok(!b.busy)
}
const sse = (e) => new Response(e.map((x) => 'data: ' + JSON.stringify(x) + '\r\n\r\n').join(''))
const complete = { type: 'response.completed', response: { usage: { total_tokens: 42 } } }
const delta = { type: 'response.output_text.delta', delta: 'برقرار' }
test('valid identity', () => assert.equal(verifyIdentity(token(), [key], 'app', 'abc').sub, 'User'))
for (const field of [{ nonce: 'other' }, { aud: 'other' }, { iss: 'other' }, { exp: 0 }, { sub: 'other' }]) {
  test('reject wrong ' + Object.keys(field)[0], () =>
    assert.throws(() => verifyIdentity(token(field), [key], 'app', 'abc', 'User'), Notice),
  )
}
test('reject corrupt signature', () =>
  assert.throws(() => verifyIdentity(token().slice(0, -5) + 'xxx', [key], 'app', 'abc'), Notice))
test('PKCE, issued registration, grant and renewal', async (t) => {
  const { account, db } = create()
  const url = new URL(account.begin()),
    p = url.searchParams
  assert.equal(p.get('client_id'), 'dynamic_agent_client')
  assert.equal(p.get('code_challenge_method'), 'S256')
  const response = new URLSearchParams({ code: 'demo', client_id: 'app', state: p.get('state') })
  let refresh = 0
  t.mock.method(globalThis, 'fetch', async (u, { body }) => {
    if (u.endsWith('jwks.json')) return Response.json({ keys: [key] })
    assert.equal(body.get('client_id'), 'app')
    if (body.get('grant_type') === 'refresh_token') refresh++
    else assert.equal(body.get('redirect_uri'), p.get('redirect_uri'))
    return Response.json({
      access_token: 'a' + refresh,
      refresh_token: 'r' + refresh,
      token_type: 'Bearer',
      scope,
      expires_in: refresh ? 3600 : 3,
      id_token: token({ nonce: p.get('nonce') }),
    })
  })
  await account.finish(response)
  assert.ok(account.enabled)
  await assert.rejects(account.finish(response))
  assert.deepEqual(await Promise.all([account.bearer(), account.bearer()]), ['a1', 'a1'])
  assert.equal(refresh, 1)
  assert.equal(db.get('auth').refresh, 'r1')
  account.clear()
  const again = new URL(account.begin()).searchParams
  assert.equal(again.get('client_id'), 'app')
  assert.equal(again.get('ext_agent_host_id'), p.get('ext_agent_host_id'))
  await assert.rejects(
    account.finish(new URLSearchParams({ state: again.get('state'), code: 'test', client_id: 'wrong' })),
  )
})
test('unrelated callback rejected', async () => {
  const { account } = create()
  account.begin()
  await assert.rejects(account.finish(new URLSearchParams('state=wrong&code=bad')))
})
test('identity without subscription permission does not allow inference', async () => {
  const { account, db } = create()
  db.set('auth', { access: 'fake', scopes: ['openid'] })
  await assert.rejects(account.bearer(), Notice)
})
test('no fallback at plan limit', async (t) => {
  const { account, db } = create()
  db.set('auth', { access: 'fake', scopes: scope.split(' '), expires: Date.now() })
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'subscription_sharing_usage_limit_exceeded' } }, { status: 429 }),
  )
  await assert.rejects(account.call('/responses'), Notice)
  assert.equal(db.get('paused'), true)
})
test('displayable catalog only', async () => {
  const list = await models(
    {
      call: async () =>
        Response.json({
          models: [
            { slug: 'a', visibility: 'list' },
            { slug: 'b', visibility: 'hidden' },
          ],
        }),
    },
    'chatgpt',
  )
  assert.deepEqual(list, [{ id: 'a', label: 'a' }])
})
test('stream completion required', async () => {
  await assert.rejects(streamResult(sse([delta]).body), Notice)
})
test('incomplete stream is discarded', async () => {
  await assert.rejects(streamResult(sse([delta, { type: 'response.incomplete' }]).body), Notice)
})
test('cloud request with image is stateless', async () => {
  const fake = {
    call: async (path, { body }) => {
      const j = JSON.parse(body)
      assert.equal(path, '/responses')
      assert.equal(j.store, false)
      assert.equal(j.stream, true)
      assert.ok(j.input[0].content[1].image_url.startsWith('data:image/png'))
      return sse([delta, complete])
    },
  }
  assert.deepEqual(
    await ask(
      fake,
      { engine: 'chatgpt', model: 'demo' },
      [],
      'hi',
      { mime: 'image/png', bytes: Buffer.from('demo') },
      new AbortController().signal,
    ),
    { text: 'برقرار', tokens: 42 },
  )
})
for (const engine of ['ollama', 'lmstudio'])
  test(engine + ' stays on loopback', async (t) => {
    t.mock.method(globalThis, 'fetch', async (u, { headers }) => {
      assert.match(u, /^http:\/\/127\.0\.0\.1:/)
      assert.ok(!headers?.Authorization)
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'Gemma' }] })
      return Response.json({ choices: [{ message: { content: 'local' } }] })
    })
    const m = await models(null, engine)
    assert.equal(
      (await ask(null, { engine, model: m[0].id }, [], 'text', null, new AbortController().signal)).text,
      'local',
    )
  })
test('reject invalid local destination', () => assert.rejects(models(null, 'other'), Notice))
test('private one-use pairing and no group replies', async () => {
  const { calls, b } = create(),
    code = '/start ' + new URL(b.pair()).searchParams.get('start')
  await b.receive(update(20, code, 0, { chat: { type: 'group', id: -1 } }))
  await b.receive(update(30, '/start'))
  assert.equal(calls.length, 0)
  await b.receive(update(10, code))
  await b.receive(update(20, code))
  await b.receive(update(20, 'question'))
  await b.receive(update(10, 'question', 1, { chat: { type: 'private', id: 20 } }))
  assert.equal(b.owner, 10)
  assert.equal(calls.length, 1)
  assert.throws(() => b.pair())
})
test('expired pairing cannot bind', async () => {
  const { b } = create()
  b.pair()
  b.pairing.expires = 0
  await b.receive(update(10, '/start ' + b.pairing.key))
  assert.equal(b.owner, null)
})
test('duplicate update sends once, pinned destination and erased payload', async () => {
  const { db, b, calls } = create()
  db.set('owner', 5)
  b.generate = async () => ({ text: 'سلام', chat_id: 999, tokens: 42 })
  await b.receive(update(5, 'hello'))
  await idle(b)
  await b.receive(update(5, 'hello'))
  await idle(b)
  assert.deepEqual(
    calls.filter((c) => c[0] === 'sendMessage').map((c) => c[1].chat_id),
    [5],
  )
  assert.equal(db.one('SELECT payload FROM jobs').payload, null)
  assert.equal(db.today().tokens, 42)
  assert.equal(db.history()[1].content, 'سلام')
  await b.receive(update(5, '/new', 2))
  assert.deepEqual(db.history(), [])
})
test('cancel while generating suppresses late delivery', async () => {
  const { db, b, calls } = create()
  db.set('owner', 5)
  b.generate = async () => {
    await pause(10)
    return { text: 'late' }
  }
  await b.receive(update(5, 'hello'))
  await b.receive(update(5, 'another', 2))
  await b.receive(update(5, '/cancel', 3))
  await idle(b)
  assert.equal(db.queued(), 0)
  assert.ok(!calls.some((c) => c[1].text === 'late'))
})
test('do not resend on ambiguous delivery error', async () => {
  const { db, b } = create()
  db.set('owner', 5)
  let n = 0
  b.tg = async (t, m) => {
    if (m === 'sendMessage') {
      n++
      throw Error('transient')
    }
  }
  await b.receive(update(5, 'hello'))
  await idle(b)
  assert.equal(n, 1)
  assert.equal(db.one('SELECT state FROM jobs').state, 'failed')
})
test('media size enforced before download', () =>
  assert.rejects(download(null, null, { file_size: 7e6 }, null), Notice))
test('long RTL and emoji split', () => {
  const str = 'متن 😀'.repeat(2000)
  assert.equal(split(str).join(''), str)
  assert.ok(split(str).every((c) => c.length <= 3800 && c.isWellFormed()))
})
test('capped local history and expiration', () => {
  const s = new Store()
  for (let i = 0; i < 12; i++) s.remember(String(i), 'r')
  assert.equal(s.history().length, 12)
  s.run('UPDATE history SET created=0')
  assert.equal(s.history().length, 0)
})
test('restart preserves pending, clears interrupted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'raha-test-'))
  let s = new Store(dir)
  s.add(1, { text: 'one' })
  s.add(2, { text: 'two' })
  s.next()
  s.db.close()
  s = new Store(dir)
  assert.equal(s.one('SELECT state FROM jobs WHERE id=1').state, 'interrupted')
  assert.equal(s.next().id, 2)
  s.db.close()
  rmSync(dir, { recursive: true })
})
test('music metadata does not invoke a model', async () => {
  const { b, db, calls } = create()
  db.set('owner', 7)
  await b.receive(update(7, '', 1, { audio: { title: 'Track', performer: 'Artist' } }))
  assert.match(calls[0][1].text, /Artist/)
  assert.equal(db.today().requests, 0)
})
test('simulated Telegram to subscription and back with no cross-service credential use', async (t) => {
  const { db, account } = create()
  db.set('auth', { access: 'test-only', expires: Date.now() / 1000 + 5000, scopes: scope.split(' ') })
  const posted = []
  let polls = 0
  const b = new Bridge(db, account)
  const link = b.pair()
  t.mock.method(globalThis, 'fetch', async (u, opts) => {
    if (u === 'https://api.openai.com/v1/responses') {
      assert.equal(opts.headers.Authorization, 'Bearer test-only')
      const input = JSON.parse(opts.body).input
      assert.equal(input.at(-1).content, 'تست')
      assert.ok(!opts.body.includes('fake'))
      return sse([delta, complete])
    }
    assert.ok(u.startsWith('https://api.telegram.org/botfake/'))
    assert.equal(opts.headers.Authorization, undefined)
    assert.ok(!opts.body.includes('test-only'))
    if (u.endsWith('getUpdates')) {
      if (++polls === 1)
        return Response.json({
          ok: true,
          result: [
            update(85, '/start ' + new URL(link).searchParams.get('start'), 100),
            update(93, 'stranger', 101),
            update(85, 'تست', 102),
          ],
        })
      assert.equal(JSON.parse(opts.body).offset, 103)
      await pause(300, null, { signal: opts.signal })
      return Response.json({ ok: true, result: [] })
    }
    if (u.endsWith('sendMessage')) posted.push(JSON.parse(opts.body))
    return Response.json({ ok: true, result: true })
  })
  try {
    b.start()
    for (let i = 0; i < 50 && posted.length < 2; i++) await pause(5)
    assert.deepEqual(
      posted.map((x) => x.chat_id),
      [85, 85],
    )
    assert.equal(posted.at(-1).text, '\u200fبرقرار')
    assert.equal(db.today().tokens, 42)
    assert.equal(db.get('offset'), 103)
  } finally {
    b.stop()
  }
})
