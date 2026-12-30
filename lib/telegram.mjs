import { request, random, Notice, explain } from './accounts.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { ask } from './models.mjs'
import { scope, current, context, project, conversation } from './conversations.mjs'
import { muse, scratch, vault } from './muse.mjs'
import { speech } from './speech.mjs'
import { upload, validateFile, rtl } from './media.mjs'
const help =
  'رها آماده است. متن، عکس، PDF یا فایل متنی بفرست. برای آهنگ، نام و خوانندهٔ ثبت‌شده را نشان می‌دهم.\n/status وضعیت و مصرف امروز\n/models فهرست مدل‌های همین سرویس\n/model 2 انتخاب مدل دوم\n/new پاک کردن حافظهٔ رها\n/cancel توقف درخواست و صف\n/help راهنما\n/ping بررسی ربات\n/rooms فهرست گفتگوها\n/room نام یا شمارهٔ گفتگو\n/drop حذف گفتگوی فرعی\n/file پرسش برای دریافت فایل پاسخ\n/say متن برای خواندن فارسی\n/projects مخازن عمومی\n/repo 1 تغییرات اخیر\n/ci 1 اجرای اکشن‌ها\n/issues 1 موارد باز'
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
    this.store.forget()
    this.store.run('DELETE FROM jobs')
    for (const k of ['notes', 'persona']) this.store.set(k, '')
    this.store.set('rooms', ['اصلی'])
    this.store.set('room', 'اصلی')
    this.store.set('projects', [])
    this.store.set('owner', null)
    this.store.set('offset', 0)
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
          { offset: this.store.get('offset', 0), timeout: 20, allowed_updates: ['message'] },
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
  async send(text, signal, owner = this.owner) {
    const token = this.bot.token
    if (!owner || !token || !this.allowed(owner)) return
    const pieces = split(this.store.get('rtl', true) ? rtl(text) : text)
    for (const [i, part] of pieces.entries()) {
      if (signal?.aborted || !this.allowed(owner) || this.bot.token !== token) return
      try {
        await this.tg(
          token,
          'sendMessage',
          { chat_id: owner, text: part, link_preview_options: { is_disabled: true } },
          signal,
        )
      } catch (e) {
        if (e.code !== 429) throw e
        await delay(1000 * e.after, null, { signal })
        if (!this.allowed(owner) || this.bot.token !== token) return
        await this.tg(
          token,
          'sendMessage',
          { chat_id: owner, text: part, link_preview_options: { is_disabled: true } },
          signal,
        )
      }
      if (i + 1 < pieces.length) await delay(1100, null, { signal })
    }
  }
  async receive(u, signal) {
    const m = u.message,
      id = m?.from?.id,
      s = this.store
    if (!m || m.chat?.type !== 'private' || !Number.isSafeInteger(id) || id <= 0 || m.chat.id !== id) return
    if (m.from.is_bot) {
      const p = this.waiting
      if (p && id === p.id && m.reply_to_message?.message_id === p.message && m.text && !p.done) {
        p.done = true
        p.resolve({ text: m.text })
      }
      return
    }
    const t = (m.text || '').trim()
    const say = (msg) =>
      this.send(msg, signal, id).catch(() => {
        this.issue = 'ارسال پیام تلگرام ناموفق بود.'
      })
    if (!this.owner) {
      if (this.pairing?.expires > Date.now() && t === '/start ' + this.pairing.key) {
        this.pairing = null
        s.set('owner', id)
        return say('اتصال خصوصی برقرار شد.\n' + help)
      }
      return
    }
    const guest = id !== this.owner
    if (!this.allowed(id) || (guest && !this.guestsAllowed)) return
    if (s.one('SELECT id FROM jobs WHERE id=?', u.update_id)) return
    const thread = scope(s, this.owner, id)
    if (t === '/cancel' || t === '/new') {
      this.cancel(id)
      if (t === '/new') s.forget(thread)
      return say(t === '/new' ? 'صف و حافظهٔ این گفتگو پاک شد.' : 'درخواست‌ها لغو شدند.')
    }
    if (t === '/ping') return say('pong')
    if (t === '/help' || t.startsWith('/start'))
      return say(guest ? 'ارسال متن به مدل محلی · /new · /cancel' : help)
    if (!guest) {
      const reply = conversation(s, t)
      if (reply) return say(reply)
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
            '\nتوکن گزارش‌شده: ' +
            s.today().tokens +
            (this.choice.engine === 'chatgpt' ? '\nhttps://chatgpt.com/settings/usage' : ''),
        )
      const options = s.get('options', [])
      if (t === '/models')
        return say(options.map((v, i) => i + 1 + ' · ' + v.label).join('\n') || 'مدل‌ها را از پنل دریافت کن.')
      if (t.startsWith('/model ')) {
        const item = options[Number(t.slice(7)) - 1]
        if (!item || s.queued()) return say('شمارهٔ مدل را از /models انتخاب کن و منتظر خالی شدن صف بمان.')
        s.set('choice', { ...this.choice, model: item.id })
        return say('مدل فعال: ' + item.label)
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
    if (!doc && !t) return say('متن یا یک پیوست بفرست.')
    const mode = t.startsWith('/say ') ? 'say' : t.startsWith('/file ') ? 'file' : 'chat'
    if (mode !== 'say' && !this.choice.model) return say('ابتدا یک مدل در پنل رها انتخاب کن.')
    if (mode !== 'say' && engine === 'chatgpt' && s.get('paused'))
      return say('دسترسی اشتراک متوقف است. وضعیت مصرف را بررسی و مدل را از پنل مجدداً فعال کن.')
    if (mode !== 'say' && engine === 'peer' && (doc || t.startsWith('/') || t.length > 3800))
      return say('ربات مقصد فقط متن سادهٔ حداکثر ۳۸۰۰ نویسه می‌پذیرد.')
    if (doc && engine !== 'muse' && !['photo', 'document', 'voice'].includes(kind))
      return say('برای این نوع فایل، Muse را فعال کن.')
    if (kind === 'voice' && engine !== 'muse' && (!s.get('listen') || m.voice.duration > 300))
      return say('پردازش صدای محلی را در پنل فعال کن. سقف ویس پنج دقیقه است.')
    this.recent = this.recent.filter((r) => Date.now() - r.time < 60000)
    if (this.recent.filter((r) => r.id === id).length >= 10 || s.queued() >= 5)
      return say('صف پر است یا سقف ۱۰ درخواست در دقیقه رسیده است.')
    const reply = m.reply_to_message?.text?.slice(0, 600)
    if (
      s.add(u.update_id, {
        owner: id,
        thread,
        engine,
        mode,
        message_id: m.message_id,
        reply: reply || null,
        text:
          (mode === 'chat' ? t : t.slice(mode === 'file' ? 6 : 5)) ||
          m.caption ||
          'محتوای این فایل را توضیح بده.',
        doc: doc
          ? { kind, file_id: doc.file_id, file_size: doc.file_size, mime: doc.mime_type, name: doc.file_name }
          : null,
      })
    ) {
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
    const sent = await this.tg(
      this.bot.token,
      'sendMessage',
      { chat_id: peer, text, link_preview_options: { is_disabled: true } },
      signal,
    )
    if (!sent.chat?.id || !sent.message_id) throw new Notice('ربات مقصد در دسترس نیست.')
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
  async answer(msg, signal) {
    const s = this.store,
      { engine } = this.choice
    if (msg.mode === 'say') return { text: '', files: [await speech('tts', msg.text, signal)] }
    if (engine === 'chatgpt' && s.get('paused')) throw new Notice('استفاده از اشتراک متوقف است.')
    if (s.get('daily', 0) > 0 && s.today().requests >= s.get('daily'))
      throw new Notice('سقف پاسخ‌های امروز رسیده است.')
    if (engine === 'peer') return this.peer(msg.text, signal)
    const history = s.history(msg.thread),
      extra = msg.owner === this.owner ? context(s) : ''
    const voice = msg.doc?.kind === 'voice'
    const f = msg.doc
      ? await download(this.tg, this.bot.token, msg.doc, signal, engine === 'muse' || voice)
      : null
    signal.throwIfAborted()
    if (engine === 'muse') return muse(scratch(s.dir), msg, history, f, signal, extra)
    if (voice) {
      msg.text = await speech('stt', f.bytes, signal)
      if (!msg.text) throw new Notice('گفتار قابل تشخیص نبود.')
    }
    const text =
      (msg.reply ? 'Quoted text:\n' + msg.reply + '\n\n' : '') +
      msg.text +
      (f?.text !== undefined ? '\n\n<document>\n' + f.text + '\n</document>' : '')
    signal.throwIfAborted()
    return this.generate(
      this.account,
      this.choice,
      history,
      text,
      !voice && f?.mime ? f : null,
      signal,
      extra,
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
        let sending = false
        try {
          const answer = await this.answer(msg, signal)
          signal.throwIfAborted()
          if (msg.mode !== 'say') s.record(answer.tokens, this.choice.engine)
          if (msg.mode === 'file' && answer.text)
            answer.files = [
              ...(answer.files || []),
              { name: 'Raha.txt', bytes: Buffer.from(answer.text), type: 'document' },
            ]
          const files = answer.files || []
          files.forEach(validateFile)
          sending = true
          if (answer.text && msg.mode !== 'file') await this.send(answer.text, signal, actor)
          for (const file of files) {
            signal.throwIfAborted()
            await upload(this.bot.token, actor, file, signal)
          }
          signal.throwIfAborted()
          if (answer.text && s.get('memory', true) && this.choice.engine !== 'peer')
            s.remember(msg.text, answer.text, msg.thread)
          s.done(id, 'sent')
          this.lastError = ''
          if (s.get('speech') && actor === this.owner && answer.text && msg.mode !== 'file') {
            try {
              await upload(this.bot.token, actor, await speech('tts', answer.text, signal), signal)
            } catch {
              if (!signal.aborted) this.lastError = 'متن تحویل شد. افزونهٔ صدا را بررسی کن.'
            }
          }
        } catch (e) {
          if (!signal.aborted) {
            s.done(id, 'failed')
            s.event('failed', this.choice.engine)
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
