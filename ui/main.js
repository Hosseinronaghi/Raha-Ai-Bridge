const el = (id) => document.getElementById(id)
const pin = location.hash.slice(1) || sessionStorage.getItem('raha')
if (pin) sessionStorage.setItem('raha', pin)
history.replaceState(null, '', '/')
const form = new Intl.NumberFormat('fa-IR')
let state = {},
  timer
async function api(cmd, payload = {}) {
  const r = await fetch('/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Raha': pin || '' },
    body: JSON.stringify({ cmd, ...payload }),
  })
  if (r.status === 403) throw Error('برای دسترسی، لینک خصوصی پنجرهٔ اجرای رها را دوباره باز کن.')
  const data = await r.json()
  if (!r.ok) throw Error(data.error)
  return data
}
function notice(message, error = false) {
  clearTimeout(timer)
  el('note').hidden = false
  el('note').textContent = message
  el('note').className = error ? 'error' : ''
  timer = setTimeout(() => (el('note').hidden = true), error ? 10500 : 4200)
}
let candidates = [],
  tested = '',
  catalogSlot = '',
  oldArchive = '',
  viewProfile = '',
  viewRoom = ''
const service = () => state.services?.find((x) => x.id === el('engine').value)
const selected = () => ({ engine: el('engine').value, slot: service().slot, model: el('models').value })
function showSuccessful(item) {
  const ok = item?.lastSuccess || item?.checked
  el('serviceSuccess').textContent = ok
    ? 'آخرین پاسخ موفق این حساب · ' + ok.model + ' · ' + new Date(ok.at).toLocaleString('fa-IR')
    : ''
}
function engine() {
  showSuccessful(state.services?.find((x) => x.id === el('engine').value))
  el('cloud').hidden = el('engine').value !== 'chatgpt'
  const id = el('engine').value
  const service = state.services?.find((x) => x.id === id)
  el('profiles').hidden = ['lmstudio', 'ollama', 'muse'].includes(id)
  el('profilesList').replaceChildren(...(service?.accounts || []).map((a) => new Option(a.name, a.id)))
  el('profilesList').value = service?.slot || ''
  el('activeHint').textContent = 'هر حساب حافظهٔ جدا دارد. برای هویت جدید حساب تازه بساز.'
  el('grokbuild').hidden = id !== 'grokbuild'
  el('hermes').hidden = id !== 'hermes'
  el('local').hidden = !['ollama', 'lmstudio'].includes(id)
  el('remote').hidden = !service?.key
  el('custom').hidden = id !== 'custom'
  el('peerbox').hidden = id !== 'peer'
  el('muse').hidden = id !== 'muse'
  el('details').textContent =
    (service?.configured ? 'اتصال ذخیره شده است. ' : '') +
    'این سرویس از کلید و اعتبار جداگانهٔ خودش استفاده می‌کند. کلید به نشانی همان سرویس ارسال خواهد شد.'
  for (const k of ['key', 'manual', 'url']) el(k).value = ''
  el('url').value = service?.url || ''
  el('manual').value = (service?.names || []).join(', ')
  el('hermesNames').value = (service?.names || []).join(', ')
  el('picker').hidden = true
  tested = ''
  candidates = []
}
el('engine').onchange = engine
function render(s) {
  const c = s.choice,
    cloud = c.engine === 'chatgpt'
  const valid = c.model && s.verified?.model === c.model
  const cli = ['hermes', 'grokbuild'].includes(c.engine) ? s[c.engine] : null
  const cliOK = !cli || (cli.installed && cli.initialized && !cli.pending)
  const ready = cliOK && s.owner && valid && s.live && (!cloud || (s.enabled && !s.paused))
  el('verified').textContent =
    (valid
      ? 'آخرین پاسخ موفق · ' + new Date(s.verified.at).toLocaleString('fa-IR')
      : 'پاسخ مدل هنوز تأیید نشده') + (s.temporary ? ' · موقت' : '')
  el('limits').textContent = s.quota
    ? 'حد باقیماندهٔ گزارش‌شده · ' + s.quota.text + ' · ' + new Date(s.quota.at).toLocaleTimeString('fa-IR')
    : ''
  el('buildInfo').textContent =
    (s.grokbuild.installed ? 'ابزار پیدا شد. ' : 'ابزار پیدا نشد. ') +
    (s.grokbuild.initialized ? 'فایل نشست موجود است. اعتبار با آزمون مشخص می‌شود. ' : 'نشست ثبت نشده است. ') +
    s.grokbuild.state
  el('hermesInfo').textContent =
    (s.hermes.installed ? 'Hermes روی این دستگاه پیدا شد. ' : 'Hermes روی این دستگاه پیدا نشد. ') +
    (s.hermes.state || '')
  el('plan').hidden = !s.enabled
  el('windows').hidden = !s.isWindows
  el('startup').checked = s.startup
  el('actors').replaceChildren(
    ...s.breakdown.map((x) =>
      line(
        { owner: 'مالک', guest: 'مهمان', test: 'آزمون' }[x.kind] +
          ' · ' +
          x.label +
          ' · ' +
          x.engine +
          ' · ' +
          form.format(x.n) +
          ' پاسخ',
      ),
    ),
  )
  el('ack').hidden = !(s.expired + s.interrupted)
  el('backupWho').textContent =
    'حساب فعال · ' +
    (c.engine || 'بدون سرویس') +
    ' / ' +
    (s.services.find((a) => a.id === c.engine)?.accounts.find((a) => a.id === s.profile)?.name || 'پیش‌فرض')
  renderArchives(s)

  el('health').className = ready ? 'tag' : 'tag pending'
  el('health').textContent = !s.live
    ? 'تلگرام قطع است'
    : !cliOK
      ? 'ابزار یا نشست در دسترس نیست'
      : ready
        ? cli
          ? 'تلگرام متصل · اعتبار نشست نیازمند آزمون'
          : 'متصل'
        : 'در انتظار اتصال'
  el('summary').textContent = !c.model
    ? 'یک مدل فعال کن و ربات شخصی‌ات را وصل کن.'
    : !s.owner
      ? 'مدل فعال است. حالا حساب تلگرام را وصل کن.'
      : ready
        ? 'در گفت‌وگوی خصوصی ربات پیام بفرست.'
        : 'وضعیت سرویس و اتصال تلگرام را بررسی کن.'
  el('err').textContent = [
    s.issue,
    s.expired
      ? 'پیام‌های منقضی پس از ۲۴ ساعت · ' + form.format(s.expired) + '، در صورت نیاز دوباره بفرست.'
      : '',
    s.interrupted
      ? 'پردازش ناتمام در ۲۴ ساعت اخیر: ' +
        form.format(s.interrupted) +
        '؛ برای جلوگیری از تکرار، پیام را در صورت نیاز دوباره بفرست.'
      : '',
    s.paused && cloud ? 'سهمیه یا دسترسی را بررسی کن و سپس مدل را دوباره فعال کن.' : '',
  ]
    .filter(Boolean)
    .join(' • ')
  el('err').hidden = !el('err').textContent
  if (
    state.choice &&
    (state.profile !== s.profile || s.room !== state.room || state.choice.model !== s.choice.model)
  ) {
    el('found').replaceChildren()
    el('pass').value = ''
    el('backupFile').value = ''
    state = s
    if (c.engine) el('engine').value = c.engine
    fill(s)
    engine()
  }
  if (!state.choice) {
    el('engine').replaceChildren(...s.services.map((x) => new Option(x.label, x.id)))
    el('engine').value = c.engine || 'grokbuild'
    state = s
    fill(s)
    engine()
  }
  showSuccessful(s.services.find((x) => x.id === el('engine').value))
  el('stats').replaceChildren(
    ...s.usage.map((x) =>
      line(x.engine + ' · ' + form.format(x.n) + ' پاسخ · ' + form.format(x.units) + ' توکن'),
    ),
  )
  el('events').replaceChildren(
    ...s.events.map((x) =>
      line(
        new Date(x.at).toLocaleString('fa-IR') +
          ' · ' +
          x.engine +
          ' · ' +
          ({
            failed: 'ناموفق',
            delivered: 'تحویل',
            response: 'تولید',
            expired: 'انقضا',
            duplicate: 'نام تکراری',
            test_failed: 'آزمون ناموفق',
          }[x.kind] || x.kind),
      ),
    ),
  )
  el('room').textContent = 'گفتگوی فعال · ' + s.room + ' | تعداد گفتگوها · ' + form.format(s.rooms.length)
  if (s.welcome && !el('welcome').open) el('welcome').showModal()
  el('manage').hidden = !cloud
  state = s
  el('login').hidden = s.enabled
  el('logout').hidden = !s.connected
  if (s.connected)
    el('account').textContent =
      (s.email || 'ChatGPT') +
      (s.enabled
        ? ' · اجازهٔ استفاده از سهمیه فعال است. پیام‌ها و پیوست‌ها در حالت ChatGPT به OpenAI فرستاده می‌شوند.'
        : ' · استفاده از اشتراک مجاز نشده است.')
  else
    el('account').textContent =
      'با حساب خودت وارد شو و مجوز استفاده از سهمیه را بده. در این حالت پیام‌ها و پیوست‌ها به OpenAI فرستاده می‌شوند. چت‌های قبلی وارد نمی‌شوند.'
  el('newbot').hidden = !!s.bot
  el('mybot').hidden = !s.bot
  el('botstatus').textContent = '@' + s.bot + (s.owner ? ' · مالک تلگرام ' + s.owner : ' · در انتظار مالک')
  el('pair').hidden = !!s.owner
  if (s.owner || !s.bot) el('pairbox').hidden = true
  el('model').textContent = c.model ? c.engine + ' / ' + c.model : 'مدلی انتخاب نشده'
  el('requests').textContent = form.format(s.today.requests)
  el('queued').textContent = form.format(s.queue)
  el('usage').textContent = 'توکن‌های گزارش‌شده · ' + form.format(s.today.tokens)
  el('memory').checked = s.memory
}
async function refresh() {
  try {
    render(await api('state'))
  } catch (e) {
    el('err').hidden = false
    el('err').textContent = e.message.includes('خصوصی')
      ? e.message
      : 'ارتباط با پنل قطع شد. رها را دوباره اجرا کن.'
    el('health').textContent = 'قطع ارتباط'
  }
}
function bind(id, fn) {
  el(id).onclick = async () => {
    el(id).disabled = true
    try {
      await fn()
      await refresh()
    } catch (e) {
      notice(e.message, true)
    } finally {
      el(id).disabled = false
    }
  }
}
el('welcome').oncancel = (e) => {
  e.preventDefault()
  el('accept').click()
}
bind('accept', async () => {
  await api('welcome')
  el('welcome').close()
})
bind('login', async () => {
  const popup = window.open('about:blank', '_blank')
  if (!popup) throw Error('اجازهٔ باز شدن پنجرهٔ ورود را بده.')
  try {
    popup.opener = null
    popup.location.replace((await api('login')).url)
  } catch (e) {
    popup.close()
    throw e
  }
})
bind('list', async () => {
  const engine = el('engine').value
  const slot = service().slot
  const { items } = await api('list', { engine, slot })
  if (slot !== service().slot) return
  tested = ''
  candidates = items
  catalogSlot = slot
  if (engine !== el('engine').value) return
  el('models').replaceChildren(...items.map((m) => new Option(m.label, m.id)))
  el('picker').hidden = false
  showCaps()
})
function showCaps() {
  const m = candidates.find((m) => m.id === el('models').value)
  if (!m) return
  const label = (x) => (x === null ? 'نامشخص' : x ? 'مجاز' : 'پشتیبانی نمی‌شود')
  el('caps').textContent = 'تصویر · ' + label(m.caps.image) + ' | PDF · ' + label(m.caps.pdf)
  const indirect = ['muse', 'peer'].includes(el('engine').value)
  el('test').hidden = indirect
  el('select').disabled = !indirect && tested !== m.id
  el('testResult').textContent = indirect
    ? 'برای تأیید مسیر، پس از انتخاب یک پیام واقعی بفرست.'
    : tested === m.id
      ? 'پاسخ معتبر دریافت شد.'
      : 'پیش از فعال‌سازی یک پاسخ آزمایشی دریافت کن.'
}
el('models').onchange = showCaps
bind('test', async () => {
  const d = selected()
  if (
    !confirm(
      'یک پیام کوتاه بدون سابقه به مدل فرستاده می‌شود. از سهمیه یا اعتبار همین سرویس مصرف می‌شود. ادامه می‌دهی؟',
    )
  )
    return
  tested = ''
  showCaps()
  el('testResult').textContent = 'در حال دریافت پاسخ…'
  try {
    if (
      d.engine === 'grokbuild' &&
      !confirm(
        'مصرف اضافه و شارژ خودکار را در داشبورد گراک بررسی و غیرفعال کرده‌ای؟ رها به این تنظیمات دسترسی ندارد.',
      )
    )
      return
    await api('test', { ...d, confirm: true, planOnly: d.engine === 'grokbuild' })
  } catch (e) {
    el('testResult').textContent = e.message
    throw e
  }
  if (catalogSlot === d.slot && d.slot === service().slot) {
    tested = d.model
    showCaps()
    notice('آزمایش موفق بود.')
  }
})
bind('select', async () => {
  await api('select', selected())
  await refresh()
  fill(state)
  engine()
  notice('مدل فعال شد.')
})
async function changeProfile(id, name) {
  await api('account', { engine: el('engine').value, id, name })
  await refresh()
  fill(state)
  engine()
}
el('profilesList').onchange = async () => {
  try {
    if (!confirm('حساب انتخابی عوض شود؟ حافظهٔ هر حساب جدا می‌ماند.')) return engine()
    await changeProfile(el('profilesList').value, '')
  } catch (e) {
    notice(e.message, true)
    engine()
  }
}
bind('addProfile', async () => {
  const name = prompt('نام حساب جدید')
  if (name?.trim()) await changeProfile('', name)
})
for (const cmd of ['grokLogin', 'grokLogout'])
  bind(cmd, async () => {
    if (
      !confirm(
        cmd === 'grokLogin'
          ? 'ورود رسمی را در پنجرهٔ ابزار کامل کن. برای هویت متفاوت، ابتدا حساب جدا بساز. ادامه می‌دهی؟'
          : 'از گراک خارج شوی؟',
      )
    )
      return
    await api(cmd, { engine: 'grokbuild', slot: service().slot, confirm: true })
    el('picker').hidden = true
    await refresh()
  })
for (const cmd of ['hermesLogin', 'hermesLogout'])
  bind(cmd, async () => {
    if (
      !confirm(
        cmd === 'hermesLogin'
          ? 'ورود گراک در برنامهٔ محلی Hermes باز شود؟ برای هویت دیگر ابتدا حساب تازه بساز.'
          : 'از گراک این حساب خارج شوی؟',
      )
    )
      return
    await api(cmd)
    await refresh()
    engine()
  })
bind('hermesSave', async () => {
  await api('provider', { engine: 'hermes', slot: service().slot, manual: el('hermesNames').value })
  await refresh()
  engine()
  notice('فهرست ذخیره شد.')
})
bind('bot', async () => {
  const token = el('token').value
  el('token').value = ''
  await api('bot', { token })
  notice('ربات تأیید شد. لینک اتصال را بساز.')
})
bind('pair', async () => {
  el('link').href = (await api('pair')).url
  el('pairbox').hidden = false
})
bind('copy', async () => {
  await navigator.clipboard.writeText(el('link').href)
  notice('لینک خصوصی کپی شد.')
})
bind('cancel', async () => {
  await api('cancel')
  notice('صف متوقف شد.')
})
for (const cmd of ['clear', 'logout', 'unlink'])
  bind(cmd, async () => {
    if (
      !confirm(
        {
          logout: 'از حساب ChatGPT خارج شوی؟ گفتگوهای این حساب حفظ می‌شوند.',
          unlink:
            'ربات قطع و همهٔ سوابق و بایگانی محلی و دسترسی مهمان‌ها حذف می‌شوند. مدل‌ها و دسترسی‌های ذخیره‌شده در رها پاک می‌شوند. پیش از واگذاری از ابزارهای خارجی نیز خارج شو. ادامه می‌دهی؟',
          clear: 'گفتگوها و یادداشت‌های حساب فعال و صف پاک شود؟',
        }[cmd],
      )
    )
      return
    await api(cmd)
    el('picker').hidden = true
    await refresh()
    fill(state)
    notice('انجام شد.')
  })
el('memory').onchange = async () => {
  try {
    const enabled = el('memory').checked
    const a = enabled ? {} : await api('impact', { profile: state.profile, depth: 0, days: 1 })
    if (!enabled && !confirm(a.label + ' · حذف ' + form.format(a.count) + ' نوبت گفتگو و توقف حافظه؟'))
      return refresh()
    await api('memory', { enabled, profile: a.profile, approvedCount: a.count })
  } catch (e) {
    notice(e.message, true)
  }
  await refresh()
}
function line(text) {
  const x = document.createElement('p')
  x.textContent = text
  return x
}
const fields = [
  'persona',
  'notes',
  'daily',
  'days',
  'depth',
  'listen',
  'speech',
  'rtl',
  'theme',
  'stream',
  'ocrLang',
  'roomStyle',
  'guestDaily',
  'voiceSpeed',
  'speechModel',
  'voiceWords',
  'guests',
  'projects',
]
function fill(s) {
  for (const k of fields) {
    const x = el(k)
    if (x.type === 'checkbox') x.checked = s[k]
    else x.value = Array.isArray(s[k]) ? s[k].join(k === 'projects' ? '\n' : ', ') : s[k]
  }
  viewProfile = s.profile
  viewRoom = s.room
  el('theme').value = s.theme
  theme(s.theme)
  el('images').hidden = !['grok', 'custom'].includes(s.choice.engine)
  el('allowImages').checked = s.allowImages
  el('imageModel').value = s.imageModel || (s.choice.engine === 'grok' ? 'grok-imagine-image-2.0' : '')
  el('serviceDaily').value = s.serviceLimits[s.choice.engine] || 0
  el('guestLimits').value = Object.entries(s.guestLimits)
    .map(([k, v]) => k + ' ' + v)
    .join('\n')
  el('username').value = s.peer
}
for (const x of document.querySelectorAll('nav button'))
  x.onclick = () => {
    for (const tab of document.querySelectorAll('nav button')) {
      tab.classList.toggle('chosen', tab === x)
      el(tab.dataset.tab).hidden = tab !== x
    }
  }
for (const id of ['save1', 'save2'])
  bind(id, async () => {
    const data = {
      profile: viewProfile,
      room: viewRoom,
      serviceDaily: Number(el('serviceDaily').value),
      guestLimits: {},
      allowImages: el('allowImages').checked,
      imageModel: el('imageModel').value.trim(),
    }
    for (const row of el('guestLimits').value.trim().split('\n').filter(Boolean)) {
      const arr = row
        .trim()
        .replace(/[۰-۹٠-٩]/g, (c) => String(c.charCodeAt(0) - (c >= '۰' ? 1776 : 1632)))
        .split(/\s+/)
      if (arr.length !== 2 || !arr.every((x) => /^\d+$/.test(x)))
        throw Error('شناسه و سقف را با یک فاصله بنویس.')
      data.guestLimits[arr[0]] = Number(arr[1])
    }

    for (const k of fields) {
      const x = el(k)
      data[k] = x.type === 'checkbox' ? x.checked : x.type === 'number' ? Number(x.value) : x.value
    }
    const impact = await api('impact', { profile: data.profile, depth: data.depth, days: data.days })
    if (
      impact.count &&
      !confirm(
        impact.label +
          ' · حذف ' +
          form.format(impact.count) +
          ' نوبت گفتگو؟ بایگانی و دیگر حساب‌ها محفوظ‌اند.',
      )
    )
      return
    data.approvedCount = impact.count
    await api('settings', data)
    notice('تنظیمات ذخیره شد.')
  })
for (const id of ['provider', 'remove', 'peer'])
  bind(id, async () => {
    const selected = el('engine').value
    if (
      (id === 'remove' || state.choice.engine === selected) &&
      !confirm(
        'مدل باید دوباره آزمایش شود. فقط کلید همین حساب را تغییر بده. برای سرویس یا هویت دیگر حساب تازه بساز. ادامه می‌دهی؟',
      )
    )
      return
    const key = el('key').value
    el('key').value = ''
    await api(id, {
      key,
      engine: selected,
      slot: service().slot,
      username: el('username').value,
      url: el('url').value,
      manual: el('manual').value,
    })
    await refresh()
    fill(state)
    engine()
    notice(id === 'remove' ? 'حذف شد.' : 'ذخیره شد. مدل‌ها را دریافت کن.')
  })
bind('attachment', async () => {
  if (!confirm('فایل انتخابی به گفتگوی مالک ارسال شود؟')) return
  await api('attachment', { type: el('type').value, name: el('filename').value })
  notice('فایل ارسال شد.')
})

const scheme = matchMedia('(prefers-color-scheme: light)')
function theme(value) {
  document.documentElement.dataset.mode = value === 'system' ? (scheme.matches ? 'light' : 'dark') : value
}
scheme.onchange = () => theme(el('theme').value)
el('theme').onchange = async () => {
  theme(el('theme').value)
  try {
    await api('theme', { value: el('theme').value })
  } catch (e) {
    notice(e.message, true)
  }
}
function save(name, v) {
  const u = URL.createObjectURL(
    new Blob([typeof v === 'string' ? v : JSON.stringify(v, null, 2)], { type: 'application/octet-stream' }),
  )
  const a = document.createElement('a')
  a.href = u
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(u), 8000)
}
function renderArchives(s) {
  const key = JSON.stringify(s.archives)
  if (key === oldArchive) return
  oldArchive = key
  el('archives').replaceChildren(
    ...s.archives.map((a) => {
      const p = line('بایگانی جدا · ' + a.engine + ' · ' + new Date(a.at).toLocaleDateString('fa-IR'))
      for (const remove of [false, true]) {
        const b = document.createElement('button')
        b.textContent = remove ? 'حذف' : 'دریافت متن'
        b.onclick = async () => {
          if (!confirm(remove ? 'این بایگانی حذف شود؟' : 'خروجی شامل متن خصوصی بدون رمز است. دریافت شود؟'))
            return
          try {
            const r = await api('archive', { id: a.id, remove })
            if (!remove) save('Raha-Archive.json', r)
            await refresh()
          } catch (e) {
            notice(e.message, true)
          }
        }
        p.append(b)
      }
      return p
    }),
  )
}
bind('backup', async () => {
  const pass = el('pass').value
  el('pass').value = ''
  const r = await api('backup', { profile: state.profile, pass })
  save('Raha-' + Date.now() + '.raha', r.file)
})
bind('restore', async () => {
  const f = el('backupFile').files[0]
  if (!f || f.size > 32 * 1024 * 1024) throw Error('یک فایل پشتیبان تا ۳۲ مگابایت انتخاب کن.')
  const data = { profile: state.profile, pass: el('pass').value, file: await f.text() }
  el('pass').value = ''
  const info = await api('inspect', data)
  if (
    !confirm(
      info.engine +
        ' · ' +
        form.format(info.n) +
        ' گفتگو\n' +
        (info.match
          ? 'سوابق این حساب جایگزین و تنظیمات پشتیبان اعمال شود؟'
          : 'فایل متعلق به حساب دیگری یا قدیمی است. فقط به بایگانی جدا افزوده شود؟'),
    )
  )
    return
  const r = await api('restore', { ...data, confirm: true })
  await refresh()
  fill(state)
  notice(r.result === 'archive' ? 'به بایگانی جدا افزوده شد.' : 'بازیابی انجام شد.')
})
bind('find', async () => {
  const r = await api('find', { q: el('query').value })
  el('found').replaceChildren(
    ...(r.items.length ? r.items.map((x) => line(x.room + ' · ' + x.text)) : [line('موردی یافت نشد.')]),
  )
})
bind('diagnostics', async () => save('Raha-Report.json', await api('diagnostics')))
bind('ack', async () => {
  await api('ack')
})
el('startup').onchange = async () => {
  try {
    await api('startup', { enable: el('startup').checked })
    notice('تنظیم راه‌اندازی ذخیره شد.')
  } catch (e) {
    notice(e.message, true)
  }
  await refresh()
}
bind('update', async () => {
  const r = await api('update')
  const a = document.createElement('a')
  a.href = r.newer && r.download ? r.download : r.link
  a.target = '_blank'
  a.rel = 'noreferrer'
  a.textContent = r.empty
    ? 'انتشاری یافت نشد. مشاهدهٔ گیت‌هاب'
    : r.newer
      ? 'دریافت نسخهٔ ' + r.version
      : 'نسخهٔ جدیدتری پیدا نشد.'
  el('release').replaceChildren(a)
  if (r.digest) el('release').append(line(r.digest))
})
await refresh()
setInterval(refresh, 3500)
