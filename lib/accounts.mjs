import { randomBytes, createHash, createPublicKey, verify } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
export const random = () => randomBytes(32).toString('base64url')
export const issuer = 'https://auth.openai.com'
const resource = 'https://api.openai.com/v1'
const planScope = 'chatgpt.tokens.use.direct'
const tokenURL = issuer + '/api/accounts/oauth/token'
const sec = () => Math.floor(Date.now() / 1000)
export class Notice extends Error {}
export const explain = (e) =>
  e?.name === 'TimeoutError'
    ? 'مهلت پاسخ به پایان رسید. وضعیت سرویس را بررسی کن.'
    : e instanceof Notice
      ? e.message
      : 'ارتباط برقرار نشد. اینترنت، دسترسی سرویس و روشن بودن مدل محلی را بررسی کن.'
function check(ok) {
  if (!ok) throw new Notice('هویت یا مجوز ورود تأیید نشد. ورود را دوباره شروع کن.')
}
export async function request(url, opts = {}) {
  return fetch(url, { signal: AbortSignal.timeout(25000), ...opts, redirect: 'error' })
}
export async function failure(r) {
  let body = await r.json().catch(() => ({}))
  let code = body?.error?.code || body?.error
  let err = new Notice(
    {
      400: 'درخواست پذیرفته نشد. مدل، فرمت فایل یا تنظیمات را بررسی کن.',
      401: 'مجوز حساب معتبر نیست. دوباره وارد شو.',
      403: 'این حساب، منطقه یا فضای کار اجازهٔ استفاده از این سرویس را ندارد.',
      429: 'سقف مصرف یا تعداد درخواست‌ها رسیده است. تنظیمات مصرف را بررسی کن.',
      503: 'سرویس فعلاً در دسترس نیست. بعداً تلاش کن.',
    }[r.status] || 'درخواست سرویس ناموفق بود. کد ' + r.status,
  )
  err.code = code
  if (code === 'subscription_sharing_usage_unavailable')
    err.message = 'سهمیهٔ اشتراک موقتاً در دسترس نیست. پس از رفع خطا مدل را آزمایش کن.'
  if (code === 'subscription_sharing_user_not_eligible')
    err.message = 'استفاده از سهمیه برای این حساب یا فضای کار فعال نیست.'
  if (code === 'subscription_sharing_usage_limit_exceeded')
    err.message = 'سهمیهٔ برنامه یا حساب تمام شده است. https://chatgpt.com/settings/usage'
  throw err
}
async function form(url, fields) {
  return request(url, { method: 'POST', body: new URLSearchParams(fields) })
}
async function tokens(data) {
  let r = await form(tokenURL, { ...data, resource })
  if (!r.ok) return failure(r)
  return r.json()
}
export function verifyIdentity(id, keys, client, nonce, previous) {
  try {
    const parts = id.split('.')
    check(parts.length === 3)
    const [header, payload, sig] = parts
    const parse = (x) => JSON.parse(Buffer.from(x, 'base64url').toString())
    const h = parse(header)
    check(h.alg === 'RS256' && h.kid && !h.crit)
    const key = keys.find(
      (k) =>
        k.kid === h.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig') && (!k.alg || k.alg === 'RS256'),
    )
    check(
      key &&
        verify(
          'RSA-SHA256',
          Buffer.from(header + '.' + payload),
          createPublicKey({ key, format: 'jwk' }),
          Buffer.from(sig, 'base64url'),
        ),
    )
    const data = parse(payload)
    const aud = [data.aud].flat()
    check(
      data.iss === issuer && aud.includes(client) && ((!data.azp && aud.length === 1) || data.azp === client),
    )
    check(Number.isFinite(data.exp) && data.exp > sec() && (!data.nbf || data.nbf <= sec() + 30))
    check(!nonce || data.nonce === nonce)
    check(typeof data.sub === 'string' && data.sub && (!previous || previous === data.sub))
    return { sub: data.sub, email: data.email || '' }
  } catch {
    check(false)
  }
}
function updated(a, t, renew = false) {
  check(t.access_token && Number(t.expires_in) > 0 && t.token_type?.toLowerCase() === 'bearer')
  return {
    ...a,
    access: t.access_token,
    expires: sec() + Number(t.expires_in),
    refresh: t.refresh_token || (renew ? a.refresh : null),
    scopes: t.scope?.split(/\s+/) || (renew ? a.scopes : []),
  }
}
export class Account {
  pending = null
  constructor(store, origin) {
    this.store = store
    this.origin = origin
  }
  get a() {
    return this.store.get('auth', {})
  }
  get enabled() {
    return Boolean(this.a.access && this.a.scopes?.includes(planScope))
  }
  begin() {
    const { client } = this.a
    const p = {
      client,
      slot: this.store.slot('chatgpt'),
      verifier: random(),
      state: random(),
      nonce: random(),
      until: sec() + 300,
      redirect_uri: this.origin + '/auth/callback',
    }
    this.pending = p
    const fields = {
      client_id: client || 'dynamic_agent_client',
      ext_agent_host_id: this.store.get('host'),
      response_type: 'code',
      redirect_uri: p.redirect_uri,
      resource,
      scope: 'openid profile email offline_access resource.invoke ' + planScope,
      nonce: p.nonce,
      state: p.state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(p.verifier).digest('base64url'),
    }
    if (client && this.a.sub && this.a.hint) fields.id_token_hint = this.a.hint
    if (!client) fields.agent_name_hint = 'Raha AI Bridge'
    else if (this.a.access && !this.enabled) fields.prompt = 'consent'
    return issuer + '/api/accounts/authorize?' + new URLSearchParams(fields)
  }
  async finish(q) {
    const p = this.pending
    check(
      p &&
        p.slot === this.store.slot('chatgpt') &&
        p.until >= sec() &&
        q.get('state') === p.state &&
        q.getAll('state').length === 1,
    )
    this.pending = null
    if (q.has('error')) throw new Notice('ورود یا مجوز استفاده از اشتراک تأیید نشد.')
    check(!q.has('iss') || q.get('iss') === issuer)
    check(q.getAll('code').length === 1 && q.getAll('client_id').length <= 1)
    const client = q.get('client_id') ?? p.client
    check(client && client !== 'dynamic_agent_client' && (!p.client || client === p.client) && q.get('code'))
    const a = this.a
    if (!p.client) this.store.set('auth', { client })
    const t = await tokens({
      client_id: client,
      code: q.get('code'),
      code_verifier: p.verifier,
      redirect_uri: p.redirect_uri,
      grant_type: 'authorization_code',
    })
    const keys = await request(issuer + '/.well-known/jwks.json')
    check(keys.ok)
    const id = verifyIdentity(t.id_token, (await keys.json()).keys, client, p.nonce, a.sub)
    this.store.set('auth', updated({ client, ...id, hint: t.id_token }, t))
    this.store.set('paused', false)
    return this.enabled
      ? 'ورود موفق بود. به پنل رها برگرد و مدل‌ها را دریافت کن.'
      : 'ورود انجام شد اما مجوز استفاده از اشتراک داده نشد.'
  }
  clear() {
    const { client, sub } = this.a
    this.store.set('auth', { client, sub })
    this.pending = null
  }
  async logout() {
    if (this.renewing) await this.renewing.catch(() => {})
    const a = this.a
    this.clear()
    if (!a.refresh) return
    for (const delay of [0, 800]) {
      await wait(delay)
      try {
        const r = await form(issuer + '/api/accounts/oauth/revoke', {
          client_id: a.client,
          token: a.refresh,
          token_type_hint: 'refresh_token',
        })
        if (r.status === 200) return
        if (r.status < 500) break
      } catch {}
    }
    throw new Notice(
      'خروج محلی انجام شد. لغو دسترسی از راه دور تأیید نشد. آن را در تنظیمات ChatGPT بررسی کن.',
    )
  }
  async bearer() {
    if (!this.enabled)
      throw new Notice('در پنل رها به حساب ChatGPT وارد شو و اجازهٔ استفاده از اشتراک را بده.')
    if (this.a.expires > sec() + 80) return this.a.access
    if (!this.renewing)
      this.renewing = this.renew().finally(() => {
        this.renewing = null
      })
    return this.renewing
  }
  async renew() {
    const a = this.a
    if (!a.refresh) throw new Notice('دوباره از پنل وارد حساب شو.')
    try {
      const t = await tokens({ grant_type: 'refresh_token', refresh_token: a.refresh, client_id: a.client })
      check(this.a.refresh === a.refresh)
      this.store.set('auth', updated(a, t, true))
      if (!this.enabled) throw new Notice('مجوز استفاده از اشتراک وجود ندارد.')
      return this.a.access
    } catch (e) {
      if (
        [
          'invalid_grant',
          'invalid_refresh_token',
          'token_expired',
          'refresh_token_expired',
          'refresh_token_invalidated',
          'refresh_token_reused',
        ].includes(e.code)
      ) {
        this.clear()
        throw new Notice('نشست منقضی شده است. دوباره در پنل وارد شو.')
      }
      throw e
    }
  }
  async call(path, opts = {}) {
    check(['/models', '/responses'].includes(path))
    const token = await this.bearer()
    const r = await request(resource + path, {
      ...opts,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    })
    this.store.quota?.('chatgpt', r.headers)
    if (!r.ok) {
      try {
        await failure(r)
      } catch (e) {
        if (
          [
            'subscription_sharing_usage_limit_exceeded',
            'subscription_sharing_usage_unavailable',
            'subscription_sharing_user_not_eligible',
          ].includes(e.code)
        )
          this.store.set('paused', true)
        throw e
      }
    }
    return r
  }
}
