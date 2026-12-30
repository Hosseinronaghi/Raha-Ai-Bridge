import { menu, callback, keyboard, safeHTML, streamPreview, routes, useRoute } from './controls.mjs'
import { digits } from './conversations.mjs'
import { draw } from './models.mjs'
import { office, ocr } from './documents.mjs'
import { capabilities } from './providers.mjs'
import { request, random, Notice, explain } from './accounts.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { ask } from './models.mjs'
import { scope, current, context, project, conversation } from './conversations.mjs'
import { muse, scratch, vault } from './muse.mjs'
import { speech } from './speech.mjs'
import { upload, validateFile, rtl } from './media.mjs'
const help =
  'رها آماده است. در حالت عادی Reply تا ۶۰۰ نویسه از پیام قبلی را به مدل می‌فرستد. برای حذف نقل‌قول از /temp استفاده کن.\n/menu منوی دکمه‌ای\n/services انتخاب سرویس و حساب\n/service 1 انتخاب سرویس ذخیره‌شده\n/retry پاسخ دوباره به آخرین متن\n/temp شروع یا پایان گفتگوی موقت\n/find عبارت جست‌وجو\n/persona متن شخصیت گفتگو • علامت - برای حذف\n/files آغاز جمع‌آوری فایل‌ها و سپس /send پرسش\n/ocr در توضیح عکس برای استخراج متن\n/image توضیح تصویر (نیازمند تأیید هزینه)\n متن، عکس، PDF یا فایل متنی بفرست. برای آهنگ، نام و خوانندهٔ ثبت‌شده را نشان می‌دهم.\n/status وضعیت و مصرف امروز\n/models فهرست مدل‌های همین سرویس\n/model 2 انتخاب مدل دوم\n/new پاک کردن حافظهٔ رها\n/cancel توقف درخواست و صف\n/help راهنما\n/ping بررسی ربات\n/rooms فهرست گفتگوها\n/room نام یا شمارهٔ گفتگو\n/drop حذف گفتگوی فرعی\n/file پرسش برای دریافت فایل پاسخ\n/say متن برای خواندن فارسی\n/projects مخازن عمومی\n/repo 1 تغییرات اخیر\n/ci 1 اجرای اکشن‌ها\n/issues 1 موارد باز'
export function split(text, n = 3800) {
  const chunks = []
  while (text.length > n) {
    let cut = text.lastIndexOf('\n', n - 1) + 1
    if (cut < n / 2) cut = n
    if (/[\uD800-\uDBFF]/.test(text[cut - 1])) cut--
    chunks.push(text.slice(0, cut))
    text = text.slice(cut)
  }
  if (text) chunks.push(text)
  return chunks
}
export async function telegram(token, method, data = {}, signal) {
  if (token === 'vault') token = await vault()
  const r = await request('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: signal ? AbortSignal.any([AbortSignal.timeout(35000), signal]) : AbortSignal.timeout(35000),
  })
  const j = await r.json()
  if (j.ok) return j.result
  const error = new Notice(
    { 401: 'توکن ربات نامعتبر است.', 409: 'برنامهٔ دیگری به این ربات متصل است.', 429: 'محدودیت موقت تلگرام.' }[
      j.error_code
    ] || 'درخواست تلگرام انجام نشد.',
  )
  error.after = Math.min(300, Math.max(3, Number(j.parameters?.retry_after) || 4))
  error.code = j.error_code
  throw error
}
export async function download(tg, token, doc, signal, raw = false) {
  const limit = raw ? 20 * 1024 * 1024 : 6 * 1024 * 1024
  if (doc.file_size > limit) throw new Notice('حجم پیوست بیش از سقف مجاز است.')
  const f = await tg(token, 'getFile', { file_id: doc.file_id }, signal)
  if (
    f.file_size > limit ||
    !f.file_path ||
    f.file_path.includes('..') ||
    !/^[-a-zA-Z0-9_./]+$/.test(f.file_path)
  )
    throw new Notice('حجم یا مسیر فایل مجاز نیست.')
  if (token === 'vault') token = await vault()
  const r = await request('https://api.telegram.org/file/bot' + token + '/' + f.file_path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(40000)]),
  })
  if (!r.ok) throw new Notice('دریافت فایل ممکن نشد.')
  let bytes = 0,
    parts = []
  for await (const b of r.body) {
    bytes += b.length
    if (bytes > limit) throw new Notice('حجم پیوست بیش از سقف مجاز است.')
    parts.push(b)
  }
  const b = Buffer.concat(parts)
  if (raw) return { bytes: b, mime: doc.mime || 'application/octet-stream' }
  if (b.subarray(0, 3).toString('hex') === 'ffd8ff') return { bytes: b, mime: 'image/jpeg' }
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return { bytes: b, mime: 'image/png' }
  if (b.subarray(0, 5).toString() === '%PDF-') return { bytes: b, mime: 'application/pdf' }
  if (b.length >= 4 && b.readUInt32LE(0) === 0x04034b50) return { text: office(b) }
  if (b.length <= 64000 && !b.includes(0)) {
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(b) }
    } catch {}
  }
  throw new Notice('عکس JPG یا PNG، فایل PDF یا متن UTF-8 حداکثر ۶۴ کیلوبایتی بفرست.')
}
export class Bridge {
  issue = ''
  live = false
  busy = false
  recent = []
  constructor(store, account, tg = telegram, generate = ask) {
    Object.assign(this, { store, account, tg, generate })
  }
  get bot() {
    const value = this.store.get('telegram', {})
    return this.envToken ? { ...value, token: this.envToken } : value
  }
  allowed(id) {
    return !!id && (this.owner === id || this.store.get('guests', []).includes(id))
  }
  get guestsAllowed() {
    return ['ollama', 'lmstudio'].includes(this.choice.engine)
  }
  get owner() {
    return this.store.get('owner')
  }
  get choice() {
    return this.store.get('choice', {})
  }
  async connect(token, external = false) {
    if (!(external && token === 'vault') && !/^\d{4,16}:[\w-]{25,90}$/.test(token))
      throw new Notice('قالب توکن ربات درست نیست.')
    const me = await this.tg(token, 'getMe')
    const info = await this.tg(token, 'getWebhookInfo')
    if (info.url) throw new Notice('این ربات وب‌هوک فعال دارد. یک ربات تازه بساز.')
    if (this.bot.id && this.bot.id !== me.id) throw new Notice('ابتدا اتصال ربات قبلی را قطع کن.')
    if (!external || this.bot.id !== me.id) this.stop()
    this.envToken = external ? token : null
    this.store.set('telegram', { token: external ? null : token, id: me.id, username: me.username })
    this.start()
    this.tg(token, 'setMyCommands', {
      commands: [
        ['start', 'شروع'],
        ['help', 'راهنما'],
        ['ping', 'تست اتصال'],
        ['status', 'وضعیت و مصرف'],
        ['models', 'مدل‌ها'],
        ['rooms', 'گفتگوها'],
        ['projects', 'پروژه‌ها'],
        ['new', 'گفتگوی تازه'],
        ['cancel', 'توقف'],
      ].map(([command, description]) => ({ command, description })),
    }).catch(() => {})
  }
  pair() {
    if (!this.bot.token || this.owner) throw new Notice('برای اتصال ابتدا ربات را تنظیم کن.')
    this.pairing = { key: random(), expires: Date.now() + 300000 }
    return 'https://t.me/' + this.bot.username + '?start=' + this.pairing.key
  }
  cancel(actor = null) {
    if (actor === null || actor === this.owner) {
      this.outControl?.abort()
      this.probe?.abort()
      this.batch = null
      this.form = null
      this.confirmImage = null
    }

    if (actor === null || actor === this.actor) this.active?.abort()
    this.store.cancel(actor)
  }
  stop() {
    this.poller?.abort()
    this.live = false
    this.cancel()
    this.pairing = null
  }
  reset() {
    this.stop()
    this.keys?.clear()
    if (this.account) this.account.pending = null
    this.store.transaction(() => {
      this.store.forgetAll()
      this.store.db.exec(
        "DELETE FROM settings WHERE k NOT IN ('v11','host','theme');DELETE FROM jobs;DELETE FROM receipts;DELETE FROM activity;DELETE FROM usage;DELETE FROM ledger;DELETE FROM events",
      )
    })
    this.envToken = null
    this.store.set('guests', [])
    this.store.set('telegram', {})
    this.issue = ''
  }
  start() {
    if (!this.bot.token) return
    this.poller?.abort()
    this.poller = new AbortController()
    this.poll(this.poller.signal)
    this.work().catch(() => {
      this.lastError = 'خطای خواندن صف محلی.'
    })
  }
  async poll(signal) {
    while (!signal.aborted) {
      try {
        const updates = await this.tg(
          this.bot.token,
          'getUpdates',
          {
            offset: this.store.get('offset', 0),
            timeout: 20,
            allowed_updates: ['message', 'callback_query'],
          },
          signal,
        )
        if (signal.aborted) return
        this.live = true
        this.issue = ''
        for (const u of updates) {
          if (signal.aborted) return
          try {
            await this.receive(u, signal)
          } catch {
            if (signal.aborted) return
            this.lastError = 'یک پیام قابل پردازش نبود. درخواست را بررسی کن.'
            this.store.event('failed', this.choice.engine || 'telegram')
          }
          if (signal.aborted) return
          this.store.set('offset', u.update_id + 1)
        }
      } catch (e) {
        if (signal.aborted) return
        this.issue = explain(e)
        this.live = false
        await delay(1000 * (e.after || 5), null, { signal }).catch(() => {})
      }
    }
  }
  async send(text, signal, owner = this.owner, markup = null, preview = null) {
    const token = this.bot.token
    if (!owner || !token || !this.allowed(owner)) return
    const pieces = split(this.store.get('rtl', true) ? rtl(text) : text)
    for (const [i, part] of pieces.entries()) {
      if (signal?.aborted || !this.allowed(owner) || this.bot.token !== token) return
      if (i === 0 && preview && (await preview.finish(part))) continue
      const body = {
        chat_id: owner,
        ...safeHTML(part),
        link_preview_options: { is_disabled: true },
        ...(markup && i === pieces.length - 1 ? { reply_markup: markup } : {}),
      }
      try {
        await this.tg(token, 'sendMessage', body, signal)
      } catch (e) {
        if (
          e.code === 400 &&
          body.parse_mode &&
          !signal?.aborted &&
          this.allowed(owner) &&
          this.bot.token === token
        ) {
          delete body.parse_mode
          body.text = part
          await this.tg(token, 'sendMessage', body, signal)
          continue
        }
        if (e.code !== 429) throw e
        await delay(1000 * e.after, null, { signal })
        if (!this.allowed(owner) || this.bot.token !== token) return
        await this.tg(token, 'sendMessage', body, signal)
      }
      if (i + 1 < pieces.length) await delay(1100, null, { signal })
    }
  }
  async receive(u, signal, button = false) {
    if (u.callback_query) return callback(this, u, signal)

    const m = u.message,
      id = m?.from?.id,
      s = this.store
    if (!m || m.chat?.type !== 'private' || !Number.isSafeInteger(id) || id <= 0 || m.chat.id !== id) return
    if (m.from.is_bot) {
      if (this.early && m.text && m.reply_to_message && this.early.length < 8)
        this.early.push({ id, reply: m.reply_to_message.message_id, text: m.text })
      const p = this.waiting
      if (p && id === p.id && m.reply_to_message?.message_id === p.message && m.text && !p.done) {
        p.done = true
        p.resolve({ text: m.text })
      }
      return
    }
    let t = (m.text || '').trim()
    const cap = (m.caption || '').trim()
    if (!t && /^\/ocr(?: |$)/.test(cap)) t = cap
    const say = (msg, markup) =>
      this.send(msg, signal, id, markup).catch(() => {
        this.issue = 'ارسال پیام تلگرام ناموفق بود.'
      })
    if (this.locked && this.owner && id === this.owner && t !== '/cancel')
      return say('تنظیمات در حال تغییر است. کمی بعد دوباره بفرست.')
    if (!this.owner) {
      if (this.pairing?.expires > Date.now() && t === '/start ' + this.pairing.key) {
        this.pairing = null
        s.set('owner', id)
        return say('اتصال خصوصی برقرار شد.\n' + help, menu(this))
      }
      return
    }
    const guest = id !== this.owner
    if (!this.allowed(id) || (guest && !this.guestsAllowed)) return
    if (s.one('SELECT id FROM jobs WHERE id=?', u.update_id)) return
    if (t === '/temp' && !guest) {
      const changed = s.transaction(() => {
        if (!s.claim(this.bot.id, u.update_id)) return false
        if (s.queued()) return 'busy'
        s.set('temporary', !s.get('temporary'))
        return true
      })
      if (!changed) return
      if (changed === 'busy') return say('تا اتمام صف صبر کن.')
      this.form = null
      this.batch = null
      this.confirmImage = null
      return say(
        s.get('temporary')
          ? 'حالت موقت فعال شد. حافظه، یادداشت و نقل‌قول ارسال نمی‌شود. سرویس مقصد ممکن است پیام‌ها را نگه دارد.'
          : 'حالت موقت خاموش شد. پاسخ به پیام، نقل‌قول آن را نیز به مدل می‌فرستد.',
      )
    }
    if (
      !button &&
      !t.startsWith('/') &&
      !this.form &&
      s.one('SELECT id FROM receipts WHERE bot=? AND id=?', this.bot.id || 0, u.update_id)
    )
      return
    if ((button || t.startsWith('/') || this.form) && !s.claim(this.bot.id, u.update_id)) return
    const thread = scope(s, this.owner, id)
    if (t === '/cancel' || t === '/new') {
      this.cancel(id)
      if (!guest) s.set('batchPending', false)
      if (t === '/new') s.forget(thread)
      return say(t === '/new' ? 'صف و حافظهٔ این گفتگو پاک شد.' : 'درخواست‌ها لغو شدند.')
    }
    if (t === '/ping') return say('pong')
    if (t === '/help' || t.startsWith('/start'))
      return say(guest ? 'ارسال متن به مدل محلی · /new · /cancel' : help, guest ? null : menu(this))
    if (!guest) {
      if (button && t.startsWith('/drawnow ')) {
        if (
          !this.confirmImage ||
          this.confirmImage.id !== t.slice(9) ||
          this.confirmImage.model !== s.get('imageModel:' + s.slot()) ||
          this.confirmImage.until < Date.now() ||
          this.confirmImage.slot !== s.slot()
        )
          return say('درخواست تصویر منقضی شد.')
        t = this.confirmImage.prompt
        this.confirmImage = null
      }
      if (
        this.form &&
        this.form.until > Date.now() &&
        this.form.slot === s.slot() &&
        t &&
        !t.startsWith('/')
      ) {
        t = this.form.cmd + ' ' + t
        this.form = null
      } else if (t.startsWith('/')) this.form = null
      if (t === '/menu') return say('یکی از گزینه‌ها را انتخاب کن.', menu(this))
      if (t === '/services' || t === '/rooms' || t === '/models' || (button && t.startsWith('/page '))) {
        const type =
          t === '/services'
            ? 'services'
            : t === '/rooms'
              ? 'rooms'
              : t === '/models'
                ? 'models'
                : t.split(' ')[1]
        const page = Number(t.split(' ')[2] || 0)
        const rows =
          type === 'services'
            ? routes(s)
            : type === 'rooms'
              ? s.get('rooms', ['اصلی']).map((x) => ({ label: x }))
              : s.get('options', [])
        const label = rows
          .slice(page * 7, page * 7 + 7)
          .map((v, i) => String(page * 7 + i + 1) + ' · ' + v.label)
          .join('\n')
        return say(label || 'در پنل یک سرویس را فعال کن.', menu(this, type, page))
      }
      if (t.startsWith('/service ') || (button && t.startsWith('/use '))) {
        if (this.locked || this.busy || this.sendingOut || this.account.pending?.until >= Date.now() / 1000)
          return say('ابتدا درخواست در حال اجرا یا ورود را تمام کن.')
        const list = routes(s)
        const row = t.startsWith('/use ')
          ? list.find((x) => x.id === t.slice(5))
          : list[Number(digits(t.slice(9))) - 1]
        try {
          useRoute(s, row)
          this.batch = null
          this.changed?.()
          return say('انتخاب شد · ' + row.label, menu(this))
        } catch (e) {
          return say(explain(e))
        }
      }
      if (t === '/create' || t === '/find' || t === '/persona') {
        this.form = { cmd: t === '/create' ? '/room' : t, slot: s.slot(), until: Date.now() + 90000 }
        return say(
          t === '/create'
            ? 'نام گفتگو را بفرست.'
            : t === '/find'
              ? 'عبارت جست‌وجو را بفرست.'
              : 'سبک پاسخ این گفتگو یا برای حذف، علامت - را بفرست.',
        )
      }
      if (t.startsWith('/find '))
        return say(
          s
            .search(t.slice(6))
            .map((x) => '[' + x.room + '] ' + x.text)
            .join('\n\n') || 'نتیجه‌ای در این حساب یافت نشد.',
        )
      if (t.startsWith('/persona ')) {
        if (s.get('temporary') || s.queued()) return say('ابتدا حالت موقت یا پردازش را تمام کن.')
        const chars = s.get('characters', {}),
          val = t.slice(9).trim()
        chars['room:' + current(s)] = val === '-' ? '' : val.slice(0, 1200)
        s.set('characters', chars)
        return say('سبک پاسخ این گفتگو ذخیره شد.')
      }
      if (t === '/files') {
        if (!this.choice.model || ['peer', 'muse'].includes(this.choice.engine))
          return say('این مسیر بستهٔ چندفایلی نمی‌پذیرد.')
        s.set('batchPending', true)
        this.batch = { until: Date.now() + 300000, slot: s.slot(), thread, docs: [] }
        return say(
          'تا ۵ فایل به ترتیب بفرست. در پایان /send همراه پرسش را بفرست. مهلت پنج دقیقه است. لغو با /cancel',
        )
      }
      if (t === '/retry') {
        const old = s.history(thread)
        const last = old.at(-2)
        if (!last) return say('متن قبلی در حافظه موجود نیست.')
        if (s.latestSource(thread) !== 'text')
          return say(
            'درخواست قبلی پیوست، نقل‌قول یا متن ناقص دارد. پیام اصلی و فایل‌ها را دوباره بفرست. سهمیه مصرف نشد.',
          )
        t = last.content
        if (t.startsWith('/')) return say('فرمان را مستقیماً بفرست.')
        u = { ...u, regenerate: true }
      }
      const reply = conversation(s, t)
      if (reply) {
        this.batch = null
        return say(reply)
      }
      if (/^\/(projects|repo|ci|issues)( |$)/.test(t)) {
        try {
          return say(await project(s, t))
        } catch (e) {
          return say(explain(e))
        }
      }
      if (t === '/status')
        return say(
          'سرویس: ' +
            (this.choice.engine || '—') +
            '\nمدل: ' +
            (this.choice.model || 'انتخاب نشده') +
            '\nگفتگو: ' +
            current(s) +
            '\nصف: ' +
            s.queued() +
            '\nپاسخ امروز: ' +
            s.today().requests +
            '\n' +
            s
              .breakdown()
              .map(
                (x) =>
                  x.engine +
                  ' · ' +
                  x.label +
                  ' · ' +
                  { test: 'آزمون', owner: 'مالک', guest: 'مهمان' }[x.kind] +
                  ' ' +
                  x.n,
              )
              .join('\n') +
            '\nتوکن گزارش‌شده: ' +
            s.today().tokens +
            (this.choice.engine === 'chatgpt' ? '\nhttps://chatgpt.com/settings/usage' : ''),
        )
      const options = s.get('options', [])
      if (t.startsWith('/model ') || (button && /^\/(choose|verify) /.test(t))) {
        const pick = t.startsWith('/model ')
          ? options[Number(digits(t.slice(7))) - 1]
          : options.find((x) => x.id === t.slice(8))
        if (!pick || s.queued() || this.busy)
          return say('شمارهٔ مدل را از /models انتخاب کن و منتظر خالی شدن صف بمان.')
        const { engine, model } = this.choice
        if (pick.id === model) return say('مدل فعال: ' + pick.label)
        if (['muse', 'peer'].includes(engine)) return say('مدل این سرویس در پنل انتخاب می‌شود.')
        if (!['ollama', 'lmstudio'].includes(engine) && !t.startsWith('/verify ')) {
          return say(
            'یک پیام آزمایشی برای ' +
              pick.label +
              ' فرستاده شود؟ این آزمون از سهمیه یا اعتبار همین سرویس استفاده می‌کند.',
            keyboard(this, [
              [
                ['آزمایش و انتخاب', '/verify ' + pick.id],
                ['لغو', '/cancel'],
              ],
            ]),
          )
        }
        if (s.add(u.update_id, { owner: id, engine, model, mode: 'probe', target: pick.id })) {
          this.work().catch(() => {
            this.issue = 'آزمایش مدل انجام نشد.'
          })
        }
        return
      }
    }
    const engine = this.choice.engine
    if (m.audio && engine !== 'muse')
      return say(
        'نام آهنگ: ' +
          (m.audio.title || m.audio.file_name || 'نامشخص') +
          '\nخواننده: ' +
          (m.audio.performer || 'نامشخص') +
          '\nمدت: ' +
          (m.audio.duration || 0) +
          ' ثانیه',
      )
    const kind = ['photo', 'voice', 'audio', 'video', 'animation', 'document', 'video_note', 'sticker'].find(
      (k) => m[k],
    )
    const doc = kind === 'photo' ? m.photo.at(-1) : m[kind]
    if (guest && (!t || doc || t.startsWith('/'))) return say('فقط پیام متنی مجاز است.')
    let docs
    if (
      !guest &&
      this.batch &&
      (this.batch.until < Date.now() || this.batch.slot !== s.slot() || this.batch.thread !== thread)
    )
      this.batch = { expired: true, until: 0 }
    if (
      !guest &&
      (this.batch?.expired || (!this.batch && s.get('batchPending'))) &&
      (doc || t.startsWith('/send'))
    )
      return say(
        'مهلت مجموعه تمام شد. چیزی ارسال نشد. برای مجموعهٔ تازه /files یا برای ارسال تکی /cancel و سپس فایل را دوباره بفرست.',
      )
    if (!guest && doc && this.batch && !t.startsWith('/') && !s.claim(this.bot.id, u.update_id)) return
    if (!guest && doc && this.batch) {
      if (!['photo', 'document'].includes(kind) || this.batch.docs.length >= 5)
        return say('حداکثر پنج سند یا عکس.')
      const item = {
        kind,
        file_id: doc.file_id,
        file_size: doc.file_size,
        mime: doc.mime_type,
        name: doc.file_name,
      }
      if (this.batch.docs.some((x) => x.file_id === item.file_id)) return
      this.batch.docs.push(item)
      return say('پیوست ' + this.batch.docs.length + ' ثبت شد. برای ارسال /send و پرسش را بفرست.')
    }
    if (!guest && /^\/send(?: |$)/.test(t)) {
      if (!this.batch?.docs.length) return say('ابتدا /files و بعد فایل‌ها را بفرست.')
      docs = this.batch.docs
      t = t.slice(5).trim() || 'فایل‌ها را با هم بررسی کن.'
      if (t.startsWith('/')) t = 'پرسش: ' + t
    }
    if (!doc && !t) return say('متن یا یک پیوست بفرست.')
    const mode = /^\/ocr(?: |$)/.test(t)
      ? 'ocr'
      : t.startsWith('/image ')
        ? 'image'
        : t.startsWith('/say ')
          ? 'say'
          : t.startsWith('/file ')
            ? 'file'
            : 'chat'
    if (mode === 'ocr' && (!doc || !['photo', 'document'].includes(kind)))
      return say('در توضیح عکس /ocr بنویس.')
    if (mode === 'image' && (!s.get('allowImages') || !['custom', 'grok'].includes(engine)))
      return say('تولید تصویر هزینهٔ جدا دارد. آن را در حساب کلیددار Grok یا سرویس سازگار از پنل فعال کن.')
    if (mode === 'image' && !button) {
      this.confirmImage = {
        prompt: t,
        id: random(),
        model: s.get('imageModel:' + s.slot()),
        slot: s.slot(),
        until: Date.now() + 60000,
      }
      return say(
        'یک تصویر با اعتبار API حساب فعال ساخته شود؟ ' + t.slice(7, 120),
        keyboard(this, [
          [
            ['تأیید هزینه', '/drawnow ' + this.confirmImage.id],
            ['لغو', '/cancel'],
          ],
        ]),
      )
    }
    if (!['say', 'ocr'].includes(mode) && !this.choice.model) return say('ابتدا یک مدل در پنل رها انتخاب کن.')
    if (!['say', 'ocr'].includes(mode) && engine === 'chatgpt' && s.get('paused'))
      return say('دسترسی اشتراک متوقف است. وضعیت مصرف را بررسی و مدل را از پنل مجدداً فعال کن.')
    if (!['say', 'ocr'].includes(mode) && engine === 'peer' && (doc || t.startsWith('/') || t.length > 3800))
      return say('ربات مقصد فقط متن سادهٔ حداکثر ۳۸۰۰ نویسه می‌پذیرد.')
    if (doc && engine !== 'muse' && !['photo', 'document', 'voice'].includes(kind))
      return say('برای این نوع فایل، Muse را فعال کن.')
    if (kind === 'voice' && engine !== 'muse' && (!s.get('listen') || m.voice.duration > 300))
      return say('پردازش صدای محلی را در پنل فعال کن. سقف ویس پنج دقیقه است.')
    this.recent = this.recent.filter((r) => Date.now() - r.time < 60000)
    if (
      this.recent.filter((r) => r.id === id).length >= 10 ||
      s.one("SELECT count(*) AS n FROM jobs WHERE actor=? AND state IN ('working','queued')", id).n >=
        (guest ? 2 : 5)
    )
      return say('صف پر است یا سقف ۱۰ درخواست در دقیقه رسیده است.')
    const reply = s.ephemeral(thread) || u.regenerate ? null : m.reply_to_message?.text?.slice(0, 600)
    if (
      s.add(u.update_id, {
        owner: id,
        thread,
        engine,
        mode,
        docs,
        regen: !!u.regenerate,
        model: this.choice.model,
        message_id: m.message_id,
        reply: reply || null,
        text:
          (['chat', 'ocr'].includes(mode) ? t : t.slice(mode === 'file' ? 6 : mode === 'image' ? 7 : 5)) ||
          m.caption ||
          'محتوای این فایل را توضیح بده.',
        doc: doc
          ? { kind, file_id: doc.file_id, file_size: doc.file_size, mime: doc.mime_type, name: doc.file_name }
          : null,
      })
    ) {
      if (docs) {
        this.batch = null
        s.set('batchPending', false)
      }
      this.recent.push({ id, time: Date.now() })
      this.work().catch(() => {
        this.lastError = 'خطای خواندن صف محلی.'
      })
    }
  }
  async peer(text, signal) {
    const peer = this.store.get('peer')
    if (!peer || peer !== this.choice.model || Date.now() - (this.peerTime || 0) < 4000)
      throw new Notice('ربات مقصد را بررسی کن و چند ثانیه صبر کن.')
    this.peerTime = Date.now()
    this.early = []
    let sent
    try {
      sent = await this.tg(
        this.bot.token,
        'sendMessage',
        { chat_id: peer, text, link_preview_options: { is_disabled: true } },
        signal,
      )
    } catch (e) {
      this.early = null
      throw e
    }
    const early = this.early
    this.early = null
    if (!sent.chat?.id || !sent.message_id) throw new Notice('ربات مقصد در دسترس نیست.')
    const hit = early.find((x) => x.id === sent.chat.id && x.reply === sent.message_id)
    if (hit) return { text: hit.text }
    try {
      return await new Promise((resolve, reject) => {
        this.waiting = { id: sent.chat.id, message: sent.message_id, resolve }
        this.waiting.timer = setTimeout(
          () => reject(new Notice('ربات مقصد در فرصت مقرر به پیام Reply نکرد.')),
          90000,
        )
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        signal.throwIfAborted()
      })
    } finally {
      clearTimeout(this.waiting?.timer)
      this.waiting = null
    }
  }
  async answer(msg, signal, progress) {
    const s = this.store,
      { engine } = this.choice
    if (msg.mode === 'say') return { text: '', files: [await speech('tts', msg.text, signal, s)] }
    if (msg.mode === 'ocr') {
      const pic = await download(this.tg, this.bot.token, msg.doc, signal)
      if (!pic.mime?.startsWith('image/')) throw new Notice('عکس PNG یا JPEG بفرست.')
      return { text: await ocr(pic.bytes, s.get('ocrLang', 'both'), signal), local: true }
    }
    if (engine === 'chatgpt' && s.get('paused')) throw new Notice('استفاده از اشتراک متوقف است.')
    if (s.overBudget(msg.owner, engine)) throw new Notice('سقف پاسخ‌های امروز رسیده است.')
    if (msg.mode === 'probe') {
      const options = s.get('options', [])
      const pick = options.find((v) => v.id === msg.target)
      if (msg.owner !== this.owner || !pick) throw new Notice('فهرست تغییر کرده است.')
      const answer = await this.generate(
        this.account,
        { engine, model: pick.id },
        [],
        'Only reply with OK.',
        null,
        signal,
      )
      signal.throwIfAborted()
      if (!answer.text?.trim()) throw new Notice('پاسخ خالی بود. مدل تغییری نکرد.')
      s.activate(engine, pick.id, options)
      this.changed?.()
      return { text: 'مدل فعال: ' + pick.label, tokens: answer.tokens }
    }
    if (msg.mode === 'image') return draw(s, this.choice, msg.text, signal)
    if (engine === 'peer') return this.peer(msg.text, signal)
    const history = s.history(msg.thread),
      extra = msg.owner === this.owner ? context(s) : ''
    if (msg.regen || msg.regenerate) history.splice(-2)
    const voice = msg.doc?.kind === 'voice',
      files = [],
      pieces = []
    const caps =
      s.get('options', []).find((x) => x.id === this.choice.model)?.caps ||
      capabilities(engine, this.choice.model)
    const docs = msg.docs || (msg.doc ? [msg.doc] : [])
    let bytes = 0
    for (const doc of docs) {
      const data = await download(this.tg, this.bot.token, doc, signal, engine === 'muse' || voice)
      signal.throwIfAborted()
      bytes += data.bytes?.length || Buffer.byteLength(data.text || '')
      if (engine === 'muse') return muse(scratch(s.dir), msg, history, data, signal, extra)
      if (voice) {
        msg.text = await speech('stt', data.bytes, signal, s)
        if (!msg.text) throw new Notice('گفتار قابل تشخیص نبود.')
      } else if (data.text !== undefined) pieces.push('<document>\n' + data.text + '\n</document>')
      else {
        if (bytes > 16 * 1024 * 1024) throw new Notice('مجموع پیوست‌ها باید کمتر از ۱۶ مگابایت باشد.')
        if (data.mime === 'application/pdf' && caps.pdf === false) throw new Notice('این مسیر PDF نمی‌پذیرد.')
        if (data.mime?.startsWith('image/') && caps.image === false)
          throw new Notice('این مسیر عکس نمی‌پذیرد. از /ocr روی عکس استفاده کن.')
        files.push(data)
      }
    }
    if (engine === 'muse') return muse(scratch(s.dir), msg, history, null, signal, extra)
    const text = [msg.reply ? 'Quoted text:\n' + msg.reply : '', msg.text, ...pieces]
      .filter(Boolean)
      .join('\n\n')
    if (text.length > 140000) throw new Notice('مجموع متن فایل‌ها بیشتر از ۱۴۰ هزار نویسه است.')
    signal.throwIfAborted()
    msg.modelStarted = true
    return this.generate(
      this.account,
      this.choice,
      history,
      text,
      files.length ? files : null,
      signal,
      extra,
      progress,
    )
  }
  async work() {
    if (this.busy) return
    this.busy = true
    try {
      let job
      while ((job = this.store.next())) {
        const { id, msg } = job,
          s = this.store,
          actor = msg.owner
        if (
          !this.allowed(actor) ||
          (msg.slot && s.slot() !== msg.slot) ||
          (msg.model && msg.model !== this.choice.model) ||
          (actor !== this.owner && !this.guestsAllowed) ||
          (msg.engine && msg.engine !== this.choice.engine)
        ) {
          s.done(id, 'skipped')
          continue
        }
        this.actor = actor
        this.active = new AbortController()
        const signal = this.active.signal
        const typing = () =>
          this.tg(this.bot.token, 'sendChatAction', { chat_id: actor, action: 'typing' }, signal).catch(
            () => {},
          )
        typing()
        const interval = setInterval(typing, 4500)
        const view = streamPreview(
          this,
          actor,
          signal,
          actor === this.owner && msg.mode === 'chat' && !s.get('temporary') && s.get('stream', true),
        )
        let sending = false
        try {
          const answer = await this.answer(msg, signal, view.progress)
          signal.throwIfAborted()
          if (msg.mode !== 'say' && !answer.local) {
            s.record(answer.tokens, this.choice.engine, actor, msg.mode === 'probe' ? 'test' : undefined)
            if (actor === this.owner && msg.mode !== 'image')
              s.set('checked', { model: this.choice.model, at: Date.now() })
          }
          if (msg.mode === 'file' && answer.text)
            answer.files = [
              ...(answer.files || []),
              { name: 'Raha.txt', bytes: Buffer.from(answer.text), type: 'document' },
            ]
          const files = answer.files || []
          files.forEach(validateFile)
          sending = true
          if (answer.text && msg.mode !== 'file') await this.send(answer.text, signal, actor, null, view)
          else await view.finish(null).catch(() => {})
          for (const file of files) {
            signal.throwIfAborted()
            await upload(this.bot.token, actor, file, signal)
          }
          signal.throwIfAborted()
          if (
            msg.mode !== 'probe' &&
            !answer.local &&
            answer.text &&
            s.get('memory', true) &&
            this.choice.engine !== 'peer'
          )
            s.remember(
              msg.text,
              answer.text,
              msg.thread,
              msg.doc || msg.docs
                ? 'attachment'
                : msg.reply
                  ? 'quote'
                  : msg.mode === 'image'
                    ? 'image'
                    : 'text',
            )
          s.done(id, 'sent')
          s.event('delivered', this.choice.engine || 'local')
          this.lastError = ''
          if (s.get('speech') && actor === this.owner && answer.text && msg.mode !== 'file') {
            try {
              await upload(this.bot.token, actor, await speech('tts', answer.text, signal, s), signal)
            } catch {
              if (!signal.aborted) this.lastError = 'متن تحویل شد. افزونهٔ صدا را بررسی کن.'
            }
          }
        } catch (e) {
          await view.finish(null).catch(() => {})
          if (!signal.aborted) {
            if (msg.modelStarted && actor === this.owner && !sending) s.set('checked', null)
            s.event(
              'error:' +
                (['401', '403', '429', '400', '404', '402', '413'].includes(String(e.code))
                  ? e.code
                  : sending
                    ? 'delivery'
                    : e.name === 'TimeoutError'
                      ? 'timeout'
                      : 'request'),
              this.choice.engine || 'local',
            )
            s.done(id, 'failed')
            s.event('failed', this.choice.engine || 'local')
            this.lastError = sending
              ? 'تحویل پاسخ کامل نشد. برای جلوگیری از تکرار، ارسال مجدد خودکار انجام نشد.'
              : explain(e)
            if (!sending) await this.send(this.lastError, signal, actor).catch(() => {})
          }
        } finally {
          clearInterval(interval)
          this.active = null
          this.actor = null
        }
      }
    } finally {
      this.busy = false
    }
  }
}
