import { spawn } from 'node:child_process'
import { existsSync, statSync, mkdirSync } from 'node:fs'
import { join, delimiter, resolve, isAbsolute } from 'node:path'
import { homedir } from 'node:os'
import { Notice } from './accounts.mjs'

const win = process.platform === 'win32'
const executable = win ? 'hermes.exe' : 'hermes'
export function hermesBin() {
  const home = homedir()
  const options = [
    process.env.RAHA_HERMES_BIN,
    ...[
      ...(process.env.PATH || '').split(delimiter),
      join(home, '.local', 'bin'),
      join(home, '.hermes', 'hermes-agent', 'venv', win ? 'Scripts' : 'bin'),
      join(home, '.hermes', 'bin'),
    ]
      .filter(isAbsolute)
      .map((p) => join(p, executable)),
  ]
  return options.find((p) => {
    try {
      return p && isAbsolute(p) && statSync(p).isFile() && (!win || p.toLowerCase().endsWith('.exe'))
    } catch {
      return false
    }
  })
}
export const grokModels = ['grok-4.6', 'grok-4.3', 'grok-build-0.1']
export const validGrok = (id) =>
  /^grok-[a-z0-9][a-z0-9._-]{0,89}$/i.test(id) && !/imagine|audio|video|voice|embed/i.test(id)
function workspace(s) {
  if (!s.dir) throw new Notice('پوشهٔ خصوصی داده موجود نیست.')
  return join(resolve(s.dir), 'hermes', s.slot('hermes'))
}
function prepare(s) {
  const bin = hermesBin()
  if (!bin) throw new Notice('Hermes CLI پیدا نشد. آن را نصب کن و رها را دوباره باز کن.')
  const home = workspace(s),
    cwd = join(home, 'work')
  mkdirSync(cwd, { recursive: true, mode: 0o700 })
  const env = { HERMES_HOME: home, PYTHONUTF8: '1', NO_COLOR: '1' }
  for (const [k, v] of Object.entries(process.env))
    if (
      /^(path|home|lang|lc_all|user|userprofile|temp|tmp|tmpdir|shell|systemroot|windir|comspec|pathext|localappdata|appdata|programfiles|display|wayland_display|xdg_runtime_dir|dbus_session_bus_address|USERDOMAIN|USERNAME|HOMEDRIVE|HOMEPATH|https?_proxy|no_proxy|ssl_cert_file|systemdrive)$/i.test(
        k,
      )
    )
      env[k] = v
  return { bin, cwd, env }
}
export function hermesStatus(s) {
  const path = s.dir && workspace(s)
  return {
    installed: !!hermesBin(),
    initialized: !!path && existsSync(join(path, 'auth.json')),
    state: s.get('hermesState:' + s.slot('hermes'), ''),
  }
}
export function authHermes(s, logout = false) {
  const { bin, cwd, env } = prepare(s)
  const args = ['auth', logout ? 'logout' : 'add', 'xai-oauth']
  let command = bin,
    params = args
  if (win) {
    command = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    env.RAHA_LOGIN_CLI = bin
    params = [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$p = Start-Process -FilePath $env:RAHA_LOGIN_CLI -ArgumentList 'auth " +
        (logout ? 'logout' : 'add') +
        " xai-oauth' -PassThru -Wait; exit $p.ExitCode",
    ]
  } else if (
    process.platform !== 'darwin' &&
    existsSync('/usr/bin/x-terminal-emulator') &&
    (env.DISPLAY || env.WAYLAND_DISPLAY)
  ) {
    command = '/usr/bin/x-terminal-emulator'
    params = ['-e', bin, ...args]
  }
  const k = 'hermesState:' + s.slot('hermes')
  const child = spawn(command, params, {
    env,
    cwd,
    windowsHide: true,
    detached: true,
    stdio: win ? 'ignore' : 'inherit',
    shell: false,
  })
  s.set(k, logout ? 'خروج در حال اجرا' : 'ورود در حال اجرا • مرورگر و پنجرهٔ Hermes را بررسی کن.')
  child.on('error', () => s.set(k, 'اجرای Hermes انجام نشد.'))
  child.on('close', (code) =>
    s.set(
      k,
      code ? 'اجرای Hermes کامل نشد.' : logout ? 'فرمان خروج پایان یافت.' : 'پس از ورود، مدل را آزمایش کن.',
    ),
  )
  child.unref()
}
export function hermesFailure(message) {
  const str = String(message)
  if (/\b403\b|permission.denied|forbidden|not have permission|eligib/i.test(str))
    return new Notice('۴۰۳ گراک • حساب یا مدل اجازهٔ استفاده از اشتراک را ندارد. سرویس پولی جایگزین نشد.')
  if (/\b429\b|quota|usage.limit|rate.limit/i.test(str))
    return new Notice('۴۲۹ گراک • سقف مصرف رسیده است. بعداً دوباره امتحان کن.')
  if (/\b401\b|oauth|not authenticated|sign.in|credentials/i.test(str))
    return new Notice('ورود گراک را در Hermes تکمیل یا تمدید کن.')
  return new Notice('پاسخ معتبر از Hermes نرسید. نسخهٔ CLI، ورود و مدل گراک را بررسی کن.')
}
export async function runHermes(s, model, history, text, signal, extra = '', progress) {
  if (!validGrok(model)) throw new Notice('شناسهٔ مدل متنی Grok معتبر نیست.')
  const { bin, cwd, env } = prepare(s)
  const contents = JSON.stringify({
    instructions:
      'Only answer as a text assistant. Do not call tools. Respond in the language of the last user message.',
    preferences: extra,
    messages: [...history, { role: 'user', content: text }],
  })
  const args = [
    'chat',
    '--safe-mode',
    '--oneshot',
    '--provider',
    'xai-oauth',
    '--model',
    model,
    '--toolsets',
    'bot_room',
    '--format',
    'stream-json',
    '--query-file',
    '-',
  ]
  const abort = AbortSignal.any([signal, AbortSignal.timeout(180000)])
  abort.throwIfAborted()
  return new Promise((ok, fail) => {
    const proc = spawn(bin, args, { env, cwd, stdio: 'pipe', shell: false, windowsHide: true, signal: abort })
    let err = '',
      pending = '',
      result,
      delta = '',
      n = 0,
      blocked = false
    proc.on('error', () => fail(abort.aborted ? abort.reason : hermesFailure('')))
    proc.stderr.setEncoding('utf8').on('data', (x) => {
      err = (err + x).slice(-3000)
    })
    const line = (l) => {
      let v
      try {
        v = JSON.parse(l)
      } catch {
        return
      }
      if (
        v?.type === 'tool_use' ||
        v?.type === 'tool_result' ||
        (v?.type === 'system' && v.provider && v.provider !== 'xai-oauth')
      ) {
        blocked = true
        proc.kill()
        return
      }
      if (v?.type === 'text' && typeof v.text === 'string') {
        delta += v.text
        progress?.(delta)
      }
      if (v?.type === 'result') result = v
    }
    proc.stdout.setEncoding('utf8').on('data', (x) => {
      if ((n += x.length) > 4e6) {
        blocked = true
        proc.kill()
        return
      }
      const lines = (pending + x).split('\n')
      pending = lines.pop()
      lines.forEach(line)
    })
    proc.stdin.on('error', () => {})
    proc.stdin.end(contents + '\n')
    proc.once('close', (code) => {
      line(pending)
      if (abort.aborted) return fail(abort.reason)
      if (blocked) return fail(new Notice('پاسخ Hermes به علت اجرای ابزار یا مسیر غیرمنتظره متوقف شد.'))
      if (
        code !== 0 ||
        result?.exit_code !== 0 ||
        result.error ||
        typeof result.text !== 'string' ||
        !result.text.trim()
      )
        return fail(hermesFailure(JSON.stringify(result?.error || '') + err))
      ok({ text: result.text, tokens: Number(result.tokens?.total) || 0 })
    })
  })
}
