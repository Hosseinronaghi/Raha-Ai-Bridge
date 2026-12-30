import { included } from './grokbuild.mjs'
import { grokModels, validGrok } from './hermes.mjs'
import { request, Notice } from './accounts.mjs'
export const providers = {
  chatgpt: { label: 'ChatGPT · اشتراک شخصی' },
  grokbuild: { label: 'Grok Build · اشتراک شخصی بدون هرمس و کلید' },
  hermes: { label: 'Grok · اشتراک شخصی با Hermes' },
  grok: { label: 'Grok · کلید xAI', base: 'https://api.grok.com/v1', key: true },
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
    const prev = s.get('provider:custom')
    const bound = s.get('destination:' + s.slot('custom')) || prev?.base
    if (bound && bound !== u.href.replace(/[/]+$/, ''))
      throw new Notice('برای نشانی جدید، یک حساب جدا بساز تا گفتگوها منتقل نشوند.')
    base = u.href.replace(/\/+$/, '')
  }
  key = key.trim()
  if ((!key && engine !== 'custom') || key.length > 3000 || /[\s\x00-\x1f]/.test(key))
    throw new Notice('کلید سرویس معتبر نیست.')
  const names = manual
    .split(/[,،]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 50)
  if (names.some((x) => x.length > 160 || /[\s\x00-\x1f]/.test(x))) throw new Notice('شناسهٔ مدل درست نیست.')
  if (engine === 'custom') s.set('destination:' + s.slot(engine), base)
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
  s?.quota?.(engine, r.headers)
  if (!r.ok) {
    const msg = {
      400: 'درخواست یا نوع فایل پذیرفته نشد.',
      401: 'کلید نامعتبر یا منقضی است.',
      402: 'اعتبار کافی نیست.',
      403: 'حساب اجازهٔ دسترسی به این مدل را ندارد.',
      404: 'شناسهٔ مدل یا نشانی پیدا نشد.',
      413: 'حجم ورودی زیاد است.',
      429: 'سهمیه یا نرخ درخواست به سقف رسیده است.',
      503: 'سرویس موقتاً در دسترس نیست.',
    }
    const e = new Notice(
      providers[engine].label + ' · ' + r.status + ' · ' + (msg[r.status] || 'پاسخی از سرویس دریافت نشد.'),
    )
    e.code = r.status
    throw e
  }
  return r.json()
}
export async function catalog(s, engine) {
  if (engine === 'grokbuild') return included.map((id) => ({ id, label: id }))
  if (engine === 'hermes') {
    const saved = s.get('provider:hermes', {})?.names
    return (saved?.length ? saved : grokModels).filter(validGrok).map((id) => ({ id, label: id }))
  }
  if (engine === 'muse') return [{ id: 'muse', label: 'Muse worker' }]
  if (engine === 'peer') {
    const peer = s.get('peer')
    if (!peer) throw new Notice('اول نام ربات مقصد را ذخیره کن.')
    return [{ id: peer, label: peer }]
  }
  const p = endpoint(s, engine)
  if (p.names?.length) return p.names.map((id) => ({ id, label: id }))
  const result = await other(s, engine, '/models')
  return (result.data || []).map((m) => ({
    id: m.id,
    label: m.display_name || m.name || m.id,
    caps: capabilities(engine, m.id, m),
  }))
}

export function capabilities(engine, model, meta = {}) {
  const name = String(model || '')
  const modes = meta.input_modalities || meta.modalities || []
  const nonText =
    /(?:embedding|embed-|tts-|whisper|moderation|grok-imagine|gpt-image|dall-e|image-gen|imagen-|video-gen|realtime|text-to-speech|transcribe|audio-preview|veo-)/i.test(
      name,
    )
  const bits = Array.isArray(modes) ? modes : []
  return {
    chat:
      !nonText &&
      !(
        Array.isArray(meta.output_modalities) &&
        meta.output_modalities.length &&
        !meta.output_modalities.includes('text')
      ),
    image: ['grokbuild', 'hermes', 'peer'].includes(engine)
      ? false
      : engine === 'muse' || bits.includes('image')
        ? true
        : bits.length
          ? false
          : null,
    pdf:
      engine === 'muse' || bits.includes('file') ? true : ['chatgpt', 'grok'].includes(engine) ? null : false,
  }
}
