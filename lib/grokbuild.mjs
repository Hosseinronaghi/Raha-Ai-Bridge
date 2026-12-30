import { spawn, execFile } from 'node:child_process'
import { existsSync, statSync, mkdirSync, mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs'
import { join, delimiter, resolve, isAbsolute } from 'node:path'
import { homedir } from 'node:os'
import { Notice } from './accounts.mjs'

const win = process.platform === 'win32'
export const included = ['grok-4.6', 'grok-4.7', 'grok-4.5']
const running = new Set()
function binary() {
  const paths = [
    join(homedir(), '.local', 'bin'),
    join(homedir(), '.grok', 'bin'),
    ...(process.env.PATH || '').split(delimiter),
  ]
  return [
    process.env.RAHA_GROK_BIN,
    ...paths.filter(isAbsolute).map((p) => join(p, win ? 'grok.exe' : 'grok')),
  ].find((f) => {
    try {
      return f && isAbsolute(f) && (!win || /\.exe$/i.test(f)) && statSync(f).isFile()
    } catch {
      return false
    }
  })
}
function location(s) {
  return s.dir && join(resolve(s.dir), 'grokbuild', s.slot('grokbuild'))
}
export function buildStatus(s) {
  const dir = location(s)
  return {
    installed: !!binary(),
    pending: running.has(dir),
    initialized: !!dir && existsSync(join(dir, '.grok', 'auth.json')),
    state: s.get('build:' + s.slot('grokbuild'), ''),
  }
}
function prepare(s, logout = false) {
  const bin = binary(),
    root = location(s)
  if (!bin || !root) throw new Notice('ابزار رسمی Grok Build پیدا نشد. نصب را بررسی و رها را دوباره اجرا کن.')
  if (running.has(root)) throw new Notice('ورود یا خروج قبلی را به پایان برسان.')
  const home = join(root, '.grok')
  mkdirSync(home, { recursive: true, mode: 0o700 })
  if (!logout) {
    for (const name of ['config.toml', 'managed_config.toml', 'requirements.toml']) {
      const file = join(home, name)
      if (
        existsSync(file) &&
        /api[_-]?key|env_key|auth_provider|oidc|^\s*\[(?:model|mcp|hook|plugin)|base_url|endpoint|fallback/im.test(
          readFileSync(file, 'utf8'),
        )
      )
        throw new Notice('تنظیمات جانبی در پوشهٔ اختصاصی گراک شناسایی شد. حساب تازه بساز.')
    }
    for (const name of ['plugins', 'skills', 'hooks']) {
      const dir = join(home, name)
      if (existsSync(dir) && readdirSync(dir).length)
        throw new Notice('افزونه در پوشهٔ اختصاصی گراک مجاز نیست.')
    }
  }
  const env = {
    GROK_HOME: home,
    HOME: root,
    USERPROFILE: root,
    APPDATA: join(root, 'roaming'),
    LOCALAPPDATA: join(root, 'local'),
    NO_COLOR: '1',
    GROK_WORKFLOWS: '0',
    GROK_WRITE_FILE: '0',
    GROK_LSP_TOOLS: '0',
  }
  for (const src of ['CLAUDE', 'CURSOR'])
    for (const x of ['MCPS', 'HOOKS', 'RULES', 'SKILLS']) env['GROK_' + src + '_' + x + '_ENABLED'] = '0'
  for (const [k, v] of Object.entries(process.env))
    if (
      /^(path|lang|lc_all|user|temp|tmp|tmpdir|shell|systemroot|windir|comspec|pathext|programfiles|display|wayland_display|xdg_runtime_dir|dbus_session_bus_address|USERDOMAIN|USERNAME|systemdrive|TERM)$/i.test(
        k,
      )
    )
      env[k] = v
  const cwd = mkdtempSync(join(root, 'chat-'))
  return { bin, root, env, cwd }
}
export function buildAuth(s, logout) {
  const { bin, root, env, cwd } = prepare(s, logout)
  const key = 'build:' + s.slot('grokbuild')
  let cmd = bin,
    args = [logout ? 'logout' : 'login']
  if (win) {
    env.RAHA_CLI_FILE = bin
    cmd = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    args = [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$p=Start-Process -FilePath $env:RAHA_CLI_FILE -ArgumentList '" +
        args[0] +
        "' -PassThru -Wait; exit $p.ExitCode",
    ]
  } else if (
    process.platform !== 'darwin' &&
    existsSync('/usr/bin/x-terminal-emulator') &&
    (env.DISPLAY || env.WAYLAND_DISPLAY)
  ) {
    cmd = '/usr/bin/x-terminal-emulator'
    args = ['-e', bin, ...args]
  }
  running.add(root)
  s.set(key, 'پنجرهٔ ابزار رسمی را بررسی کن.')
  const child = spawn(cmd, args, { env, cwd, stdio: 'inherit', windowsHide: true, timeout: 600000 })
  child.on('error', () => {})
  child.once('close', (code) => {
    running.delete(root)
    rmSync(cwd, { force: true, recursive: true })
    try {
      s.set(
        key,
        code ? 'ابزار با خطا بسته شد.' : logout ? 'خروج انجام شد.' : 'برای تأیید دسترسی، مدل را آزمایش کن.',
      )
    } catch {}
  })
}
export const buildArgs = (model) => [
  '--no-auto-update',
  '-p',
  '--output-format',
  'json',
  '-m',
  model,
  '--max-turns',
  '1',
  '--no-memory',
  '--no-plan',
  '--no-subagents',
  '--disable-web-search',
  '--permission-mode',
  'dontAsk',
  '--tools',
  'read_file',
  '--disallowed-tools',
  'read_file,run_terminal_cmd,write,search_replace,task,CallMcpTool,GetMcpTools,FetchMcpResource,ListMcpResources',
  ...['Read', 'Bash', 'Edit', 'Write', 'Grep', 'MCPTool', 'WebFetch'].flatMap((x) => ['--deny', x + '(*)']),
  ...(win || process.platform === 'darwin' ? ['--sandbox', 'strict'] : []),
]
function problem(error) {
  const code = /429|quota|rate.limit|usage.limit|credit|spending|billing/i.test(error)
    ? 429
    : /403|forbidden|not eligible|not allowed|access denied/i.test(error)
      ? 403
      : /401|not signed in|login|unauthorized|authentication/i.test(error)
        ? 401
        : 0
  const msg =
    {
      429: 'سهمیه یا حد هزینهٔ گراک رسیده است. مصرف را در داشبورد گراک بررسی کن.',
      403: 'حساب یا مدل مجاز نیست.',
      401: 'از پنل رها دوباره به گراک وارد شو.',
    }[code] || 'پاسخ Grok Build کامل نبود. نصب، مدل و مجوز ابزار را بررسی کن.'
  return Object.assign(new Notice(msg), { code })
}
export async function runBuild(s, model, history, text, signal, extra = '') {
  signal.throwIfAborted()
  if (!included.includes(model)) throw new Notice('فقط مدل‌های فهرست اشتراکی گراک مجازند.')
  if (!buildStatus(s).initialized) throw problem('not signed in')
  const { bin, env, cwd } = prepare(s)
  try {
    const input = JSON.stringify({
      instructions: 'Respond to the final message in its language. Text only. Do not use any tools. ' + extra,
      history,
      message: text,
    })
    return await new Promise((ok, fail) => {
      const child = execFile(
        bin,
        buildArgs(model),
        { env, cwd, windowsHide: true, signal, timeout: 165000, maxBuffer: 4 * 1024 * 1024 },
        (e, out, err) => {
          if (signal.aborted) return fail(signal.reason)
          if (e) return fail(problem(err + ' ' + out))
          try {
            const j = JSON.parse(out)
            const body = j.text ?? j.result
            if (
              j.error ||
              j.is_error ||
              j.subtype === 'error' ||
              (j.stopReason && j.stopReason !== 'end_turn') ||
              j.num_turns > 1 ||
              typeof body !== 'string' ||
              !body.trim()
            )
              return fail(problem(String(j.error || j.result || '')))
            const u = j.usage || {}
            ok({
              text: body.trim(),
              tokens:
                Number(u.input_tokens || u.inputTokens || 0) + Number(u.output_tokens || u.outputTokens || 0),
            })
          } catch {
            fail(problem(''))
          }
        },
      )
      child.stdin?.on('error', () => {})
      child.stdin?.end(input)
    })
  } finally {
    rmSync(cwd, { force: true, recursive: true })
  }
}
