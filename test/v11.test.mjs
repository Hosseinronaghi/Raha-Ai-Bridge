import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { Store } from '../lib/store.mjs'
import { Account } from '../lib/accounts.mjs'
import { Bridge } from '../lib/telegram.mjs'
import { routes, useRoute, safeHTML, keyboard } from '../lib/controls.mjs'
import { models, ask, draw } from '../lib/models.mjs'
import { manage } from '../lib/panel.mjs'
import { current, context } from '../lib/conversations.mjs'
import { configure, capabilities } from '../lib/providers.mjs'
import { office } from '../lib/documents.mjs'
import { outbound } from '../lib/outbound.mjs'
import { scratch, folders } from '../lib/muse.mjs'
import { diagnostics, updateInfo } from '../lib/system.mjs'
import { runHermes, hermesFailure } from '../lib/hermes.mjs'
const sig = () => new AbortController().signal
const opt = [
  { id: 'demo', label: 'آزمایش' },
  { id: 'second', label: 'دو' },
]
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'raha11-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function stub(dir) {
  const s = new Store(dir)
  s.set('owner', 10)
  s.set('telegram', { token: 'fake', id: 55, username: 'demobot' })
  s.activate('ollama', 'demo', opt)
  const calls = [],
    data = []
  let i = 100
  const tg = async (k, m, v) => {
    calls.push({ m, v })
    return { message_id: ++i }
  }
  const b = new Bridge(s, { store: s }, tg, async (a, c, h, t, f, signal, extra, update) => {
    data.push({ h, t, f, extra })
    if (t === 'stream') update?.('ب'.repeat(100))
    await wait(3)
    return { text: 'answer ' + t, tokens: 7 }
  })
  const say = async (text, actor = 10, fields = {}) => {
    await b.receive(
      {
        update_id: ++i,
        message: {
          from: { id: actor },
          chat: { id: actor, type: 'private' },
          message_id: i,
          text,
          ...fields,
        },
      },
      sig(),
    )
    for (let n = 0; n < 300 && b.busy; n++) await wait(4)
    assert.equal(b.busy, false)
    return calls.filter((c) => c.m === 'sendMessage').at(-1)?.v.text
  }
  return { s, b, calls, data, say }
}
test('backup from another service is locked and can only be archived', async () => {
  const { s, b } = stub()
  s.set('notes', 'local-mark')
  s.remember('offline', 'only')
  const backup = s.backup('backup-test-11')
  s.activate('grok', 'demo', opt)
  assert.throws(() => s.restore('backup-test-11', backup))
  assert.equal(s.restore('backup-test-11', backup, 'archive'), 'archive')
  assert.equal(s.archive(s.get('archives')[0].id).notes, 'local-mark')
  assert.equal(s.history().length, 0)
  assert.equal(context(s), '')
  s.activate('ollama', 'demo', opt)
  assert.equal(s.history().length, 2)
})
test('per-account history and ChatGPT identity survive account changes', () => {
  const { s } = stub()
  s.activate('chatgpt', 'demo', opt)
  const old = s.slot()
  s.set('auth', { sub: 'a' })
  s.remember('secret', 'a')
  s.set('notes', 'aa')
  s.switchAccount('chatgpt', '', 'second')
  assert.equal(s.get('auth').sub, undefined)
  assert.equal(context(s), '')
  assert.deepEqual(s.history(), [])
  s.set('auth', { sub: 'b' })
  s.remember('new', 'b')
  useRoute(
    s,
    routes(s).find((x) => x.id === old),
  )
  assert.equal(s.get('auth').sub, 'a')
  assert.equal(context(s), 'aa')
  assert.equal(s.history()[0].content, 'secret')
})
test('login cannot finish on an unmatched slot', async () => {
  const { s } = stub()
  const acc = new Account(s, 'http://127.0.0.1:18764')
  const state = new URL(acc.begin()).searchParams.get('state')
  s.switchAccount('chatgpt', '', 'new')
  await assert.rejects(acc.finish(new URLSearchParams({ state, client_id: 'unknown', code: 'no' })))
})
test('resaving key preserves history and removes unverified selection', async () => {
  const { s, b } = stub()
  s.activate('grok', 'demo', opt)
  s.remember('x', 'y')
  s.set('notes', 'z')
  await manage(s, b, { cmd: 'provider', engine: 'grok', key: 'test-key' })
  assert.equal(s.get('notes'), 'z')
  assert.equal(s.history().length, 2)
  assert(!b.choice.model)
  assert(!routes(s).find((r) => r.engine === 'grok'))
})
test('backup carries voice, RTL and theme, excludes auth', () => {
  const { s } = stub()
  s.set('listen', true)
  s.set('rtl', false)
  s.set('theme', 'light')
  const x = s.backup('hello-123456789')
  s.set('listen', false)
  s.set('theme', 'dark')
  s.set('rtl', true)
  assert.equal(s.restore('hello-123456789', x, 'replace'), 'restored')
  assert.deepEqual(
    ['listen', 'rtl', 'theme'].map((k) => s.get(k)),
    [true, false, 'light'],
  )
  assert(!JSON.stringify(s.inspectBackup('hello-123456789', x)).includes('fake'))
})
test('queue expires with a receipt and no payload', () => {
  const { s } = stub()
  s.add(1, { owner: 10, text: 'old' })
  s.run('UPDATE jobs SET created=?', Date.now() - 25 * 3600e3)
  s.prune()
  assert.equal(s.queued(), 0)
  const job = s.one('SELECT * FROM jobs')
  assert.equal(job.state, 'expired')
  assert.equal(job.payload, null)
  assert.equal(s.one('SELECT kind FROM events').kind, 'expired')
})
test('guest budget independent, priority for owner', async () => {
  const { s, say, data } = stub()
  s.set('guests', [11])
  s.set('daily', 1)
  s.set('guestLimits', { 11: 1 })
  await say('guest', 11)
  await say('guest twice', 11)
  await say('owner')
  assert.deepEqual(
    data.map((x) => x.t),
    ['guest', 'owner'],
  )
  s.add(1, { owner: 11 })
  s.add(2, { owner: 10 })
  assert.equal(s.next().id, 2)
})
test('early correlated bot answer is not lost', async () => {
  const { s, b } = stub()
  s.set('peer', '@grokai')
  s.activate('peer', '@grokai', [])
  b.tg = async () => {
    for (const id of [44, 45])
      await b.receive(
        {
          message: {
            chat: { id, type: 'private' },
            from: { id, is_bot: true },
            reply_to_message: { message_id: 8 },
            text: 'from' + id,
          },
        },
        sig(),
      )
    return { chat: { id: 45 }, message_id: 8 }
  }
  assert.equal((await b.peer('demo', AbortSignal.timeout(500))).text, 'from45')
})
test('outbound filename collision is parked and subsequent message goes through', async (t) => {
  const { s, b, calls } = stub(temp(t))
  s.activate('muse', 'muse', [])
  const root = scratch(s.dir)
  folders(root)
  for (const name of ['outbound/a.json', 'failed/a.json', 'outbound/b.json'])
    writeFileSync(join(root, 'queue', name), JSON.stringify({ chat_id: 10, text: name }))
  await outbound(b)
  await outbound(b)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].v.text, 'outbound/b.json')
  s.db.close()
})
test('cancelling proactive Muse aborts signal', async (t) => {
  const { s, b } = stub(temp(t))
  s.activate('muse', 'muse', [])
  const root = scratch(s.dir)
  folders(root)
  writeFileSync(join(root, 'queue/outbound/job.json'), JSON.stringify({ chat_id: 10, text: 'ok' }))
  let aborted = false
  b.send = async (_, signal) => {
    b.cancel(10)
    aborted = signal.aborted
  }
  await outbound(b)
  assert(aborted)
  assert(existsSync(join(root, 'queue/failed/job.json')))
  s.db.close()
})
test('Persian and Arabic digits work for room and model', async () => {
  const { s, b, say } = stub()
  await say('/room پروژه')
  await say('/room ۱')
  await say('/model ٢')
  assert.equal(current(s), 'اصلی')
  assert.equal(b.choice.model, 'second')
  await say('/room ۹۹')
  assert.equal(s.get('rooms').length, 2)
})
test('room character, search, regenerate and temporary mode', async () => {
  const { s, say, data } = stub()
  await say('/persona ساده')
  await say('الف')
  await say('/retry')
  assert.equal(data.at(-1).h.length, 0)
  assert.equal(data.at(-1).extra, 'ساده')
  await say('/room کار')
  assert.equal(context(s), '')
  assert.equal(s.search('الف').length, 2)
  await say('/temp')
  await say('private')
  assert.deepEqual(s.search('الف'), [])
  await say('/temp')
  assert.deepEqual(s.search('private'), [])
})
test('menu callbacks are single use, private and owned', async () => {
  const { s, b } = stub()
  const k = keyboard(b, [[['temp', '/temp']]]).inline_keyboard[0][0].callback_data
  const action = async (id) =>
    b.receive(
      {
        update_id: 80,
        callback_query: { from: { id }, id: 'ok', data: k, message: { chat: { id, type: 'private' } } },
      },
      sig(),
    )
  await action(11)
  assert(!s.get('temporary'))
  await action(10)
  await action(10)
  assert(s.get('temporary'))
})
test('profile choice from Telegram, no context transferred', async () => {
  const { s, say } = stub()
  await say('one')
  s.activate('grok', 'demo', opt)
  await say('two')
  await say('/service ۱')
  assert.equal(s.get('choice').engine, 'ollama')
  assert.equal(s.history()[0].content, 'one')
})
test('progress edits one message and finishes', async () => {
  const { say, calls } = stub()
  await say('stream')
  assert.equal(calls.filter((c) => c.m === 'sendMessage').length, 1)
  assert.equal(calls.find((c) => c.m === 'editMessageText').v.text, 'answer stream')
})
test('telegram format escapes code and markup', () => {
  const tag = String.fromCharCode(96)
  assert.deepEqual(safeHTML(tag + '<a>&' + tag), { text: '<code>&lt;a&gt;&amp;</code>', parse_mode: 'HTML' })
})
test('Word, Excel and PowerPoint text extraction and malformed archive', () => {
  const make = (obj) =>
    office(zipSync(Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, strToU8(v)]))))
  assert.match(make({ 'word/document.xml': '<w:p><w:t>متن</w:t></w:p>' }), /متن/)
  assert.match(
    make({
      'xl/sharedStrings.xml': '<sst><si><t>cell</t></si></sst>',
      'xl/worksheets/sheet1.xml': '<row><c r="A1" t="s"><v>0</v></c></row>',
    }),
    /A1=cell/,
  )
  assert.match(make({ 'ppt/slides/slide1.xml': '<a:p><a:t>Title</a:t></a:p>' }), /Title/)
  assert.throws(() => office(Buffer.from('bad')))
})
test('document batch sends one turn', async (t) => {
  const { b, say, data } = stub()
  t.mock.method(globalThis, 'fetch', async () => new Response('document sample'))
  const tg = b.tg
  b.tg = (token, m, v) => (m === 'getFile' ? { file_path: 'd.txt' } : tg(token, m, v))
  await say('/files')
  for (const file_id of ['one', 'two']) await say('', 10, { document: { file_id } })
  await say('/send مقایسه')
  assert.equal(data.length, 1)
  assert.equal(data[0].t.match(/document sample/g).length, 2)
})
test('non-text models filtered and image opt-in separate from subscription', async (t) => {
  const { s } = stub()
  configure(s, 'grok', { key: 'test', manual: 'grok-imagine-image-2.0,grok-4.6' })
  assert.equal((await models({ store: s }, 'grok')).length, 1)
  assert.equal(capabilities('hermes', 'grok-4.6').image, false)
  await assert.rejects(draw(s, { engine: 'chatgpt' }, 'test', sig()))
  s.activate('grok', 'grok-4.6', [])
  s.set('allowImages', true)
  s.set('imageModel:' + s.slot(), 'grok-imagine-image-2.0')
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert(url.endsWith('/images/generations'))
    assert.equal(JSON.parse(opts.body).response_format, 'b64_json')
    return Response.json({ data: [{ b64_json: Buffer.from('89504e470d0a1a0a', 'hex').toString('base64') }] })
  })
  const result = await draw(s, { engine: 'grok' }, 'test', sig())
  assert.equal(result.files[0].name, 'Raha.png')
})
test(
  'Hermes: no browser credentials or paid keys forwarded, streamed one-shot',
  { skip: process.platform === 'win32' },
  async (t) => {
    const dir = temp(t),
      bin = join(dir, 'hermes-stub')
    const script =
      '#!/usr/bin/env node\n' +
      "if(process.env.XAI_API_KEY||process.env.TELEGRAM_BOT_TOKEN||!process.argv.includes('xai-oauth')||!process.argv.includes('--safe-mode')||!process.argv.includes('bot_room')||!process.argv.includes('--query-file'))process.exit(3);" +
      "if(JSON.parse(require('fs').readFileSync(0,'utf8')).messages.at(-1).content!=='سلام')process.exit(2);" +
      "console.log(JSON.stringify({type:'text',text:'yes'}));console.log(JSON.stringify({type:'result',exit_code:0,text:'پاسخ',tokens:{total:12}}))"
    writeFileSync(bin, script, { mode: 0o700 })
    process.env.RAHA_HERMES_BIN = bin
    process.env.XAI_API_KEY = 'unused'
    process.env.TELEGRAM_BOT_TOKEN = 'unused'
    t.after(() => {
      for (const k of ['RAHA_HERMES_BIN', 'XAI_API_KEY', 'TELEGRAM_BOT_TOKEN']) delete process.env[k]
    })
    const { s } = stub(dir)
    let progress = ''
    const out = await runHermes(s, 'grok-4.6', [], 'سلام', sig(), '', (x) => {
      progress = x
    })
    assert.equal(progress, 'yes')
    assert.equal(out.text, 'پاسخ')
    assert.equal(out.tokens, 12)
    writeFileSync(bin, '#!/usr/bin/env node\nconsole.error("403 forbidden");process.exit(1)')
    await assert.rejects(runHermes(s, 'grok-4.6', [], 'سلام', sig()), /۴۰۳/)
    s.db.close()
  },
)
test('provider quota and diagnostics avoid sensitive content', () => {
  const { s } = stub()
  s.set('notes', 'hidden')
  s.quota('ollama', new Headers({ 'x-ratelimit-remaining-requests': '21' }))
  assert(s.get('q:' + s.slot()).text.includes('21'))
  assert(!JSON.stringify(diagnostics(s)).includes('hidden'))
})
test('release links are derived from the trusted repo', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      tag_name: 'v1.2.1',
      assets: [
        { name: 'Raha-AI-Bridge-1.2.1-Windows-x64.zip', browser_download_url: 'https://invalid.test' },
      ],
    }),
  )
  const r = await updateInfo()
  assert(r.newer && r.download.startsWith('https://github.com/Hosseinronaghi/'))
})

test('changing a destination after key removal needs a new profile', () => {
  const { s } = stub()
  configure(s, 'custom', { url: 'https://one.invalid/v1' })
  s.set('provider:custom', null)
  assert.throws(() => configure(s, 'custom', { url: 'https://two.invalid/v1' }))
})
test('failed model probe cannot activate the target or leak history', async () => {
  const { s, b, say } = stub()
  s.remember('private', 'response')
  b.generate = async (a, c, h) => {
    assert.deepEqual(h, [])
    return { text: ' ' }
  }
  await say('/model ۲')
  assert.equal(b.choice.model, 'demo')
  assert.equal(s.history().length, 2)
})
test('an old image approval cannot authorize a second prompt', async () => {
  const { s, b, calls, say } = stub()
  s.activate('grok', 'grok-4.6', [])
  s.set('allowImages', true)
  s.set('imageModel:' + s.slot(), 'grok-imagine-image-2.0')
  await say('/image first')
  const key = calls.at(-1).v.reply_markup.inline_keyboard[0][0].callback_data
  await say('/image second')
  await b.receive(
    {
      update_id: 401,
      callback_query: {
        from: { id: 10 },
        id: 'ok',
        data: key,
        message: { chat: { id: 10, type: 'private' } },
      },
    },
    sig(),
  )
  assert.equal(b.confirmImage.prompt, '/image second')
  assert(!b.busy)
})
test('Telegram HTML parse error falls back to plain text exactly once', async () => {
  const { b } = stub()
  const values = []
  b.tg = async (k, m, d) => {
    values.push({ ...d })
    if (d.parse_mode) throw Object.assign(Error(), { code: 400 })
  }
  await b.send('a \x60code\x60', sig())
  assert.equal(values.length, 2)
  assert.equal(values[1].parse_mode, undefined)
})
