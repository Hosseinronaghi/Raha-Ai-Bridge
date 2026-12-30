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
function engine() {
  el('cloud').hidden = el('engine').value !== 'chatgpt'
  const id = el('engine').value
  const service = state.services?.find((x) => x.id === id)
  el('local').hidden = !['ollama', 'lmstudio'].includes(id)
  el('remote').hidden = !service?.key
  el('custom').hidden = id !== 'custom'
  el('peerbox').hidden = id !== 'peer'
  el('muse').hidden = id !== 'muse'
  el('details').textContent =
    (service?.configured ? 'اتصال ذخیره شده است. ' : '') +
    'این سرویس از کلید و اعتبار جداگانهٔ خودش استفاده می‌کند. کلید به نشانی همان سرویس ارسال خواهد شد.'
  for (const k of ['key', 'manual', 'url']) el(k).value = ''
  el('picker').hidden = true
}
el('engine').onchange = engine
function render(s) {
  const c = s.choice,
    cloud = c.engine === 'chatgpt'
  const ready = s.owner && c.model && s.live && (!cloud || (s.enabled && !s.paused))
  el('health').className = ready ? 'tag' : 'tag pending'
  el('health').textContent = ready ? 'متصل' : 'در انتظار اتصال'
  el('summary').textContent = !c.model
    ? 'یک مدل فعال کن و ربات شخصی‌ات را وصل کن.'
    : !s.owner
      ? 'مدل فعال است. حالا حساب تلگرام را وصل کن.'
      : ready
        ? 'در گفت‌وگوی خصوصی ربات پیام بفرست.'
        : 'وضعیت سرویس و اتصال تلگرام را بررسی کن.'
  el('err').textContent = [
    s.issue,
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
  if (!state.choice) {
    el('engine').replaceChildren(...s.services.map((x) => new Option(x.label, x.id)))
    el('engine').value = c.engine || 'chatgpt'
    state = s
    fill(s)
    engine()
  }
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
          (x.kind === 'failed' ? 'خطا' : 'پاسخ'),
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
  const { items } = await api('list', { engine })
  if (engine !== el('engine').value) return
  el('models').replaceChildren(...items.map((m) => new Option(m.label, m.id)))
  el('picker').hidden = false
})
bind('select', async () => {
  const engine = el('engine').value
  if (
    state.choice.engine &&
    state.choice.engine !== engine &&
    !confirm('با تغییر سرویس، گفتگوها، سبک پاسخ و یادداشت‌های محلی پاک می‌شوند. ادامه می‌دهی؟')
  )
    return
  await api('select', { engine, model: el('models').value })
  await refresh()
  fill(state)
  notice('مدل فعال شد.')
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
    if (!confirm(el(cmd).textContent + '؟ حافظه و صف محلی هم پاک می‌شوند.')) return
    await api(cmd)
    el('picker').hidden = true
    await refresh()
    fill(state)
    notice('انجام شد.')
  })
el('memory').onchange = async () => {
  if (!el('memory').checked && !confirm('حافظهٔ محلی پاک شود؟')) return refresh()
  try {
    await api('memory', { enabled: el('memory').checked })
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
const fields = ['persona', 'notes', 'daily', 'days', 'depth', 'listen', 'speech', 'rtl', 'guests', 'projects']
function fill(s) {
  for (const k of fields) {
    const x = el(k)
    if (x.type === 'checkbox') x.checked = s[k]
    else x.value = Array.isArray(s[k]) ? s[k].join(k === 'projects' ? '\n' : ', ') : s[k]
  }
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
    const data = {}
    for (const k of fields) {
      const x = el(k)
      data[k] = x.type === 'checkbox' ? x.checked : x.type === 'number' ? Number(x.value) : x.value
    }
    if (data.depth < state.depth && !confirm('کاهش عمق حافظه سوابق قبلی را پاک می‌کند. ادامه می‌دهی؟')) return
    await api('settings', data)
    notice('تنظیمات ذخیره شد.')
  })
for (const id of ['provider', 'remove', 'peer'])
  bind(id, async () => {
    const selected = el('engine').value
    if (
      (id === 'remove' || state.choice.engine === selected) &&
      !confirm('تغییر اتصال فعال حافظهٔ گفتگو را پاک می‌کند. ادامه می‌دهی؟')
    )
      return
    const key = el('key').value
    el('key').value = ''
    await api(id, {
      key,
      engine: selected,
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
await refresh()
setInterval(refresh, 3500)
