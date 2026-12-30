import { request, Notice } from './accounts.mjs'
export const providers = {
  chatgpt: { label: 'ChatGPT · اشتراک شخصی' },
  grok: { label: 'Grok · xAI', base: 'https://api.grok.com/v1', key: true },
  gemini: {
    label: 'Google Gemini',
    base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    key: true,
  },
  claude: { label: 'Anthropic Claude', base: 'https://api.anthropic.com/v1', key: true },
  openrouter: { label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: true },
  ollama: { label: 'Ollama', base: 'http://127.0.0.1:11434/v1' },
  lmstudio: { label: 'LM Studio', base: 'http://127.0.0.1:1234/v1' },
  custom: { label: 'OpenAI-compatible', key: true },
  muse: { label: 'Muse · عامل محلی' },
  peer: { label: 'Telegram · ربات دیگر' },
}
export function configure(s, engine, { key = '', url = '', manual = '' }) {
  if (!Object.hasOwn(providers, engine) || !providers[engine].key) throw new Notice('سرویس معتبر نیست.')
  let base = providers[engine].base
  if (engine === 'custom') {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || !u.hostname)
      throw new Notice('نشانی HTTPS معتبر وارد کن.')
    base = u.href.replace(/\/+$/, '')
  }
  key = key.trim()
  if ((!key && engine !== 'custom') || key.length > 3000 || /[\s\x00-\x1f]/.test(key))
    throw new Notice('کلید سرویس معتبر نیست.')
  const names = manual
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 50)
  s.set('provider:' + engine, { base, key, names })
}
function endpoint(s, engine) {
  if (!Object.hasOwn(providers, engine)) throw new Notice('موتور انتخابی معتبر نیست.')
  const p = providers[engine],
    saved = s?.get('provider:' + engine)
  if (p.key && !saved) throw new Notice('ابتدا دسترسی این سرویس را در پنل ذخیره کن.')
  if (!p.key) return p
  if (engine !== 'custom' && saved.base !== p.base)
    throw new Notice('نشانی سرویس تغییر کرده است. کلید را دوباره ذخیره کن.')
  return saved
}
export async function other(s, engine, path, body, signal) {
  const { base, key } = endpoint(s, engine)
  if (!base) throw new Notice('اتصال سرویس تعریف نشده است.')
  const headers = { 'Content-Type': 'application/json' }
  if (key) headers.Authorization = 'Bearer ' + key
  if (engine === 'claude' && path === '/models') {
    delete headers.Authorization
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2023-06-01'
  }
  const r = await request(base + path, {
    headers,
    ...(signal ? { signal } : {}),
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
  })
  if (!r.ok)
    throw new Notice(
      'سرویس ' +
        providers[engine].label +
        ' خطای ' +
        r.status +
        ' داد. دسترسی، مدل و اعتبار سرویس را بررسی کن.',
    )
  return r.json()
}
export async function catalog(s, engine) {
  if (engine === 'muse') return [{ id: 'muse', label: 'Muse worker' }]
  if (engine === 'peer') {
    const peer = s.get('peer')
    if (!peer) throw new Notice('اول نام ربات مقصد را ذخیره کن.')
    return [{ id: peer, label: peer }]
  }
  const p = endpoint(s, engine)
  if (p.names?.length) return p.names.map((id) => ({ id, label: id }))
  const result = await other(s, engine, '/models')
  return (result.data || []).map((m) => ({ id: m.id, label: m.display_name || m.name || m.id }))
}
