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
  if (changing) throw new Notice('کمی صبر کن. درخواست قبلی هنوز تمام نشده است.')
  changing = true
  try {
    switch (data.cmd) {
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
        db.set('persona', '')
        db.set('notes', '')
        bridge.cancel()
        db.forget()
        if (bridge.choice.engine === 'chatgpt') {
          db.set('choice', {})
          db.set('options', [])
        }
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
        if (!data.enabled) bridge.cancel()
        db.set('memory', data.enabled === true)
        if (!data.enabled) db.forget()
        break
      case 'list': {
        const items = await models(account, data.engine)
        preview = { engine: data.engine, items }
        return { items }
      }
      case 'select':
        if (db.queued()) throw new Notice('اول صبر کن تا صف خالی شود یا آن را متوقف کن.')
        if (!preview || preview.engine !== data.engine || !preview.items.some((m) => m.id === data.model))
          throw new Notice('فهرست مدل‌ها را دوباره دریافت کن.')
        if (bridge.choice.engine !== data.engine) {
          db.forget()
          if (bridge.choice.engine) {
            db.set('notes', '')
            db.set('persona', '')
          }
        }
        if (data.engine === 'muse') folders(scratch(home), true)
        db.set('choice', { engine: data.engine, model: data.model })
        db.set('options', preview.items)
        db.set('paused', false)
        bridge.lastError = ''
        break
      default:
        throw new Notice('درخواست نامعتبر است.')
    }
    return { ok: true }
  } finally {
    changing = false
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
      if (changing) return reply(409, 'text/plain', 'چند لحظه دیگر همین صفحه را تازه کن.')
      changing = true
      try {
        loginNote = await account.finish(url.searchParams)
        if (account.enabled) loginNote = ''
        return reply(
          200,
          'text/plain',
          loginNote || 'ورود موفق بود. این صفحه را ببند و در پنل رها مدل‌ها را دریافت کن.',
        )
      } finally {
        changing = false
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
      if (length > 32768) return deny()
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
      'Raha AI Bridge 1.0.0 | Keep this window open. Ctrl+C to stop.\nPrivate panel (do not share): ' + link,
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
