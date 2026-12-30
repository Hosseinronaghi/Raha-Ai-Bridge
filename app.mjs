import { ocr } from './lib/documents.mjs'
import { providers, capabilities } from './lib/providers.mjs'
import { buildAuth } from './lib/grokbuild.mjs'
import { authHermes } from './lib/hermes.mjs'
import { version, hasStartup, startup, isWindows, updateInfo, diagnostics } from './lib/system.mjs'
import { ask } from './lib/models.mjs'
import { current } from './lib/conversations.mjs'
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { isSea, getRawAsset } from 'node:sea'
import { writeFileSync, rmSync } from 'node:fs'
import { settings, manage } from './lib/panel.mjs'
import { scratch, folders } from './lib/muse.mjs'
import { home } from './lib/store.mjs'
import { base } from './lib/paths.mjs'
import { telegram } from './lib/telegram.mjs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { Store } from './lib/store.mjs'
import { Account, explain, Notice, random } from './lib/accounts.mjs'
import { outbound } from './lib/outbound.mjs'
import { Bridge } from './lib/telegram.mjs'
import { models } from './lib/models.mjs'

process.umask(0o077)
if (process.argv[2] === '--ocr-check') {
  ocr(readFileSync(process.argv[3]), 'both', new AbortController().signal).then(
    (text) => {
      console.log(text)
      process.exit(0)
    },
    (e) => {
      console.error(e.message)
      process.exit(1)
    },
  )
} else {
  run()
}
function run() {
  const origin = 'http://127.0.0.1:18764'
  const pin = random()
  const pages = new Map(
    [
      ['/', 'index.html'],
      ['/Vazirmatn.woff2', 'Vazirmatn.woff2'],
      ['/main.js', 'main.js'],
      ['/style.css', 'style.css'],
    ].map(([path, name]) => [
      path,
      isSea() ? Buffer.from(getRawAsset(name)) : readFileSync(join(base, 'ui', name)),
    ]),
  )
  let db,
    account,
    bridge,
    preview,
    changing = false,
    loginNote = ''
  function status() {
    const a = account.a
    return {
      ...settings(db),
      version,
      isWindows,
      startup: !!hasStartup(),
      quota: db.get('q:' + db.slot()),
      welcome: account.enabled && !db.get('welcome'),
      connected: !!a.access,
      enabled: account.enabled,
      email: a.email || '',
      bot: bridge.bot.username,
      owner: bridge.owner,
      live: bridge.live,
      issue: bridge.issue || bridge.lastError || loginNote,
      choice: bridge.choice,
      paused: db.get('paused', false),
      queue: db.queued(),
      today: db.today(),
      memory: db.get('memory', true),
      interrupted: db.one("SELECT COUNT(*) AS n FROM jobs WHERE state='interrupted'").n,
    }
  }
  async function action(data) {
    if (data.cmd === 'state') return status()
    if (bridge.sendingOut && !['cancel', 'unlink'].includes(data.cmd))
      throw new Notice('ارسال فایل در حال انجام است.')
    if (data.cmd === 'cancel' && bridge.probe) {
      bridge.probe.abort()
      return { ok: true }
    }
    if (changing) throw new Notice('کمی صبر کن. درخواست قبلی هنوز تمام نشده است.')
    if (data.engine && !Object.hasOwn(providers, data.engine)) throw new Notice('سرویس ناشناخته است.')
    if (data.engine && data.slot && data.slot !== db.slot(data.engine))
      throw new Notice('حساب تغییر کرده است. پنل را تازه کن.')
    if (
      [
        'unlink',
        'grokLogin',
        'grokLogout',
        'account',
        'login',
        'logout',
        'hermesLogin',
        'hermesLogout',
        'test',
        'restore',
        'select',
      ].includes(data.cmd) &&
      (db.queued() || bridge.busy || account.renewing)
    )
      throw new Notice('اجازه بده پردازش تمام شود.')
    if (data.cmd === 'cancel') bridge.probe?.abort()
    changing = true
    bridge.locked = ['test', 'select', 'account', 'restore', 'logout', 'hermesLogout'].includes(data.cmd)
    try {
      switch (data.cmd) {
        case 'theme':
          if (!['system', 'light', 'dark'].includes(data.value)) throw new Notice('نمای ناشناخته')
          db.set('theme', data.value)
          break
        case 'account':
          if (!data.engine || ['ollama', 'lmstudio', 'muse'].includes(data.engine))
            throw new Notice('در این سرویس تغییر حساب پشتیبانی نمی‌شود.')
          account.pending = null
          db.switchAccount(data.engine, data.id, String(data.name || ''))
          preview = null
          bridge.batch = null
          bridge.keys?.clear()
          loginNote = ''
          break
        case 'grokLogin':
        case 'grokLogout':
          if (!data.confirm || data.engine !== 'grokbuild' || data.slot !== db.slot('grokbuild'))
            throw new Notice('تأیید حساب لازم است.')
          preview = null
          db.deactivate('grokbuild')
          bridge.keys?.clear()
          buildAuth(db, data.cmd === 'grokLogout')
          break
        case 'hermesLogin':
        case 'hermesLogout':
          preview = null
          db.deactivate('hermes')
          authHermes(db, data.cmd === 'hermesLogout')
          break
        case 'find':
          return { items: db.search(String(data.q || '')) }
        case 'diagnostics':
          return diagnostics(db)
        case 'startup':
          await startup(!!data.enable)
          break
        case 'update':
          return await updateInfo()
        case 'archive':
          return db.archive(data.id, data.remove === true)
        case 'ack':
          db.run("UPDATE jobs SET state='seen' WHERE state IN ('expired','interrupted')")
          break
        case 'backup':
        case 'inspect':
        case 'restore': {
          if (data.profile !== db.slot()) throw new Notice('حساب عوض شده است.')
          if (typeof data.pass !== 'string' || data.pass.length < 12 || data.pass.length > 512)
            throw new Notice('عبارت رمز بین ۱۲ و ۵۱۲ نویسه باشد.')
          if (data.cmd === 'backup') return { file: db.backup(data.pass) }
          try {
            const { obj, match } = db.inspectBackup(data.pass, data.file)
            if (data.cmd === 'inspect')
              return { match, n: obj.history.length, engine: obj.id?.engine || 'قدیمی' }
            if (data.confirm !== true) throw Error('confirm')
            bridge.batch = null
            bridge.keys?.clear()
            db.set('roomKeys', [])
            return { result: db.restore(data.pass, data.file, match ? 'replace' : 'archive') }
          } catch {
            throw new Notice('رمز یا فایل پشتیبان معتبر نیست.')
          }
        }
        case 'impact':
          if (!Number.isInteger(data.depth) || !Number.isInteger(data.days) || db.slot() !== data.profile)
            throw new Notice('دوباره بررسی کن.')
          return db.impact(data.depth, data.days)
        case 'settings':
        case 'provider':
        case 'peer':
        case 'attachment':
        case 'remove':
          preview = null
          await manage(db, bridge, data)
          break
        case 'welcome':
          db.set('welcome', true)
          break
        case 'login':
          loginNote = ''
          return { url: account.begin() }
        case 'logout':
          db.deactivate('chatgpt')
          preview = null
          loginNote = ''
          await account.logout()
          break
        case 'bot':
          await bridge.connect(String(data.token || '').trim())
          break
        case 'pair':
          return { url: bridge.pair() }
        case 'unlink':
          preview = null
          loginNote = ''
          bridge.reset()
          break
        case 'cancel':
          bridge.cancel()
          break
        case 'clear':
          bridge.cancel()
          db.forget()
          db.set('notes', '')
          break
        case 'memory':
          if (!data.enabled && (data.profile !== db.slot() || data.approvedCount !== db.impact(0, 1).count))
            throw new Notice('حساب یا شمار پیام‌ها تغییر کرد.')
          if (!data.enabled) bridge.cancel()
          db.set('memory', data.enabled === true)
          if (!data.enabled) db.forget()
          break
        case 'list': {
          preview = null
          const items = (await models(account, data.engine)).map((x) => ({
            ...x,
            caps: x.caps || capabilities(data.engine, x.id),
          }))
          preview = { engine: data.engine, slot: db.slot(data.engine), items }
          return { items }
        }
        case 'test':
        case 'select': {
          const { engine, model } = data
          if (
            !preview ||
            preview.engine !== engine ||
            preview.slot !== db.slot(engine) ||
            !preview.items.some((m) => m.id === model)
          )
            throw new Notice('فهرست مدل‌ها را دوباره دریافت کن.')
          if (data.cmd === 'test') {
            if (engine === 'muse' || engine === 'peer')
              throw new Notice('برای عامل یا ربات دیگر پس از انتخاب، یک پیام آزمایشی در تلگرام بفرست.')
            if (engine === 'grokbuild' && data.planOnly !== true)
              throw new Notice('وضعیت اعتبار اضافه را در پنل گراک بررسی کن.')
            if (!data.confirm) throw new Notice('تأیید مصرف لازم است.')
            if (db.overBudget(bridge.owner || 0, engine))
              throw new Notice('سقف امروز رسیده است. آزمون انجام نشد.')
            const ctrl = (bridge.probe = new AbortController())
            try {
              const answer = await ask(
                account,
                { engine, model },
                [],
                'Only reply with OK.',
                null,
                ctrl.signal,
              )
              if (!answer.text?.trim()) throw new Notice('پاسخ خالی بود.')
              db.record(answer.tokens, engine, bridge.owner || 0, 'test')
              db.set('p:' + db.slot(engine) + ':checked', { model, at: Date.now() })
              if (engine === 'chatgpt') db.set('paused', false)
              preview.ok = model
              return { ok: true }
            } catch (e) {
              db.set('p:' + db.slot(engine) + ':checked', null)
              preview.ok = null
              db.event('test_failed', engine)
              throw e
            } finally {
              bridge.probe = null
            }
          }
          if (!['peer', 'muse'].includes(engine) && preview.ok !== model)
            throw new Notice('ابتدا مدل را با یک سؤال کوتاه آزمایش کن.')
          if (engine === 'muse') folders(scratch(home), true)
          db.activate(engine, model, preview.items)
          bridge.batch = null
          bridge.lastError = ''
          preview = null
          break
        }
        default:
          throw new Notice('درخواست نامعتبر است.')
      }
      return { ok: true }
    } finally {
      changing = false
      bridge.locked = false
    }
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    const reply = (status, type, value) => {
      res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' })
      res.end(value)
    }
    const deny = () => reply(403, 'text/plain', 'Forbidden')
    if (req.headers.host !== '127.0.0.1:18764' || !db) return deny()
    try {
      const url = new URL(req.url, origin)
      if (req.method === 'GET' && pages.has(url.pathname))
        return reply(
          200,
          {
            '/': 'text/html',
            '/style.css': 'text/css',
            '/Vazirmatn.woff2': 'font/woff2',
            '/main.js': 'text/javascript',
          }[url.pathname],
          pages.get(url.pathname),
        )
      if (req.method === 'GET' && url.pathname === '/auth/callback') {
        if (changing || bridge.busy || account.renewing)
          return reply(409, 'text/plain', 'چند لحظه دیگر همین صفحه را تازه کن.')
        changing = true
        try {
          bridge.locked = true
          preview = null
          loginNote = await account.finish(url.searchParams)
          if (account.enabled) loginNote = ''
          return reply(
            200,
            'text/plain',
            loginNote || 'ورود موفق بود. این صفحه را ببند و در پنل رها مدل‌ها را دریافت کن.',
          )
        } finally {
          changing = false
          bridge.locked = false
        }
      }
      if (
        req.url !== '/control' ||
        req.method !== 'POST' ||
        req.headers.origin !== origin ||
        req.headers['x-raha'] !== pin ||
        req.headers['content-type'] !== 'application/json'
      )
        return deny()
      const chunks = []
      let length = 0
      for await (const b of req) {
        length += b.length
        if (length > 36 * 1024 * 1024) return deny()
        chunks.push(b)
      }
      return reply(
        200,
        'application/json',
        JSON.stringify(await action(JSON.parse(Buffer.concat(chunks).toString()))),
      )
    } catch (e) {
      if (req.method === 'GET') return reply(400, 'text/plain', explain(e))
      return reply(400, 'application/json', JSON.stringify({ error: explain(e) }))
    }
  })
  server.on('error', () => {
    console.error('Port 18764 is busy. Close the other instance or free this port.')
    process.exitCode = 1
  })
  server.listen(18764, '127.0.0.1', () => {
    const dir = home
    db = new Store(dir, { maintenance: process.argv.includes('--getme') })
    setInterval(() => db.prune(), 3600000).unref()
    account = new Account(db, origin)
    bridge = new Bridge(db, account)
    bridge.changed = () => {
      preview = null
    }
    const external = process.env.TELEGRAM_BOT_TOKEN || (process.env.RAHA_VAULT === '1' ? 'vault' : null)
    if (process.argv.includes('--getme')) {
      const token = external || bridge.bot.token
      if (!token) {
        console.error('Missing bot token')
        process.exit(1)
      }
      telegram(token, 'getMe')
        .then((me) => {
          console.log(JSON.stringify({ username: me.username, id: me.id }))
          process.exit(0)
        })
        .catch(() => process.exit(1))
      return
    }
    folders(scratch(home), false)
    if (bridge.choice.engine === 'muse') folders(scratch(home), true)
    setInterval(
      () =>
        outbound(bridge).catch(() => {
          bridge.lastError = 'خطای پوشهٔ خروجی Muse'
        }),
      3000,
    ).unref()
    if (external)
      bridge.connect(external, true).catch((e) => {
        bridge.issue = explain(e)
      })
    else bridge.start()
    const shutdown = () => {
      bridge.poller?.abort()
      bridge.active?.abort()
      bridge.outControl?.abort()
      bridge.probe?.abort()
      server.close()
      process.exit(0)
    }
    process.once('SIGINT', shutdown)
    process.once('SIGTERM', shutdown)

    const link = origin + '/#' + pin
    writeFileSync(join(home, 'panel.url.txt'), link, { mode: 0o600 })
    process.once('exit', () => {
      try {
        rmSync(join(home, 'panel.url.txt'), { force: true })
      } catch {}
    })
    if (!process.argv.includes('--quiet'))
      console.log(
        'Raha AI Bridge 1.2.0 | Keep this window open. Ctrl+C to stop.\nPrivate panel (do not share): ' +
          link,
      )
    if (!process.argv.includes('--no-browser')) {
      const [bin, ...args] =
        process.platform === 'win32'
          ? ['rundll32.exe', 'url.dll,FileProtocolHandler', link]
          : [process.platform === 'darwin' ? 'open' : 'xdg-open', link]
      spawn(bin, args, { stdio: 'ignore', detached: true })
        .on('error', () => console.log('Open the private panel URL above.'))
        .unref()
    }
  })
}
