import { randomBytes } from 'node:crypto'
import { digits, current, rooms } from './conversations.mjs'
import { providers } from './providers.mjs'
import { Notice } from './accounts.mjs'

export function routes(s) {
  return s
    .get('routes', [])
    .map((x) => ({
      ...x,
      label:
        providers[x.engine].label +
        ' · ' +
        s.accounts(x.engine).find((a) => a.id === x.id)?.name +
        ' / ' +
        x.model,
    }))
}
export function useRoute(s, row) {
  if (!row || s.queued()) throw new Notice('انتخاب معتبر نیست یا صف خالی نشده است.')
  const list = s.get('catalog:' + row.id, [])
  if (!list.some((m) => m.id === row.model)) throw new Notice('فهرست مدل‌ها را در پنل تازه کن.')
  s.transaction(() => {
    s.switchAccount(row.engine, row.id)
    s.activate(row.engine, row.model, list)
  })
}
export function keyboard(b, rows) {
  if (!b.keys) b.keys = new Map()
  const key = (label, cmd) => {
    const token = randomBytes(10).toString('hex')
    b.keys.set(token, { cmd, owner: b.owner, until: Date.now() + 3600e3, slot: b.store.slot() })
    while (b.keys.size > 256) b.keys.delete(b.keys.keys().next().value)
    return { text: label.slice(0, 60), callback_data: token }
  }
  return { inline_keyboard: rows.map((row) => row.map((x) => key(...x))) }
}
export function menu(b, type = 'home', page = 0) {
  const s = b.store
  let rows = []
  if (type === 'home')
    rows = [
      [
        ['سرویس‌ها', '/services'],
        ['مدل‌ها', '/models'],
      ],
      [
        ['گفتگوها', '/rooms'],
        ['گفتگوی جدید', '/create'],
      ],
      [
        ['جست‌وجو', '/find'],
        ['شخصیت', '/persona'],
      ],
      [
        ['پاسخ دوباره', '/retry'],
        ['توقف', '/cancel'],
      ],
      [
        ['چند فایل', '/files'],
        [s.get('temporary') ? 'پایان موقت' : 'گفتگوی موقت', '/temp'],
      ],
      [
        ['وضعیت', '/status'],
        ['راهنما', '/help'],
      ],
    ]
  else {
    const list =
      type === 'services'
        ? routes(s).map((x) => [x.label, '/use ' + x.id])
        : type === 'models'
          ? s.get('options', []).map((x) => [x.label, '/choose ' + x.id])
          : rooms(s).map((x) => [(x === current(s) ? '● ' : '') + x, '/room ' + x])
    rows = list.slice(page * 7, page * 7 + 7).map((x) => [x])
    const nav = []
    if (page) nav.push(['قبلی', '/page ' + type + ' ' + (page - 1)])
    if ((page + 1) * 7 < list.length) nav.push(['بعدی', '/page ' + type + ' ' + (page + 1)])
    if (nav.length) rows.push(nav)
    rows.push([['منوی اصلی', '/menu']])
  }
  return keyboard(b, rows)
}
export async function callback(b, u, signal) {
  const c = u.callback_query,
    k = b.keys?.get(c.data)
  const valid =
    k &&
    c.from?.id === b.owner &&
    k.owner === b.owner &&
    c.message?.chat?.type === 'private' &&
    c.message.chat.id === b.owner &&
    k.until >= Date.now() &&
    (k.slot === b.store.slot() || k.cmd === '/menu')
  await b
    .tg(
      b.bot.token,
      'answerCallbackQuery',
      { callback_query_id: c.id, ...(valid ? {} : { text: 'منو را با /menu تازه کن.' }) },
      signal,
    )
    .catch(() => {})
  if (!valid) return
  b.keys.delete(c.data)
  return b.receive(
    {
      update_id: u.update_id,
      message: { chat: c.message.chat, from: c.from, text: k.cmd, message_id: c.message.message_id },
    },
    signal,
    true,
  )
}
export function safeHTML(text) {
  const escape = (t) => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  let parts = text.split(/(\x60{3}[\s\S]*?\x60{3}|\x60[^\x60\n]+\x60)/g)
  if (parts.length < 2) return { text }
  const html = parts
    .map((p, i) =>
      i % 2
        ? p.startsWith('\x60\x60\x60')
          ? '<pre>' +
            escape(
              p
                .slice(3, -3)
                .replace(/^[\w+#.-]*\n/, '')
                .replace(/^\u200f/gm, ''),
            ) +
            '</pre>'
          : '<code>' + escape(p.slice(1, -1)) + '</code>'
        : escape(p),
    )
    .join('')
  return { text: html, parse_mode: 'HTML' }
}
export function streamPreview(b, actor, signal, enable) {
  let pending = '',
    last = 0,
    id,
    updating = Promise.resolve(),
    closed = false
  const token = b.bot.token,
    chat_id = actor
  const edit = async (text, done) => {
    if (token !== b.bot.token || !b.allowed(actor)) return
    const payload = {
      chat_id,
      text,
      link_preview_options: { is_disabled: true },
      reply_markup: done ? { inline_keyboard: [] } : keyboard(b, [[['توقف', '/cancel']]]),
    }
    if (id) await b.tg(token, 'editMessageText', { ...payload, message_id: id }, signal)
    else id = (await b.tg(token, 'sendMessage', payload, signal))?.message_id
  }
  const timer = enable
    ? setTimeout(() => {
        if (!closed && !signal.aborted && !last) {
          last = Date.now()
          updating = updating
            .then(() => edit('در حال دریافت پاسخ…', false))
            .catch(() => {
              closed = true
            })
        }
      }, 7000)
    : undefined
  timer?.unref()
  const progress = enable
    ? (value) => {
        pending = value
        if (closed || Date.now() - last < 2000 || value.length < 60 || signal.aborted) return
        last = Date.now()
        updating = updating
          .then(async () => {
            if (!closed && !signal.aborted) await edit('در حال پاسخ…\n' + pending.slice(0, 3450), false)
          })
          .catch(() => {
            closed = true
          })
      }
    : undefined
  return {
    progress,
    async finish(text) {
      clearTimeout(timer)
      closed = true
      await updating
      if (!id) return false
      if (signal.aborted || !text) {
        if (token === b.bot.token)
          await b
            .tg(token, 'deleteMessage', { chat_id, message_id: id }, AbortSignal.timeout(7000))
            .catch(() => {})
        return false
      }
      const body = {
        chat_id,
        message_id: id,
        ...safeHTML(text),
        reply_markup: { inline_keyboard: [] },
        link_preview_options: { is_disabled: true },
      }
      try {
        await b.tg(token, 'editMessageText', body, signal)
      } catch (e) {
        if (e.code !== 400 || signal.aborted || token !== b.bot.token || !b.allowed(actor)) throw e
        delete body.parse_mode
        body.text = text
        await b.tg(token, 'editMessageText', body, signal)
      }
      id = null
      return true
    },
  }
}
