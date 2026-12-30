import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { base } from './paths.mjs'
import { Notice, request } from './accounts.mjs'
export const version = '1.2.0'
export const isWindows = process.platform === 'win32'
export function hasStartup() {
  return (
    isWindows &&
    process.env.APPDATA &&
    existsSync(
      join(
        process.env.APPDATA,
        'Microsoft',
        'Windows',
        'Start Menu',
        'Programs',
        'Startup',
        'Raha AI Bridge.lnk',
      ),
    )
  )
}
export async function startup(enable) {
  if (!isWindows) throw new Notice('این گزینه مخصوص ویندوز است.')
  try {
    await promisify(execFile)(
      join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      [
        '-NoProfile',
        '-NonInteractive',
        '-File',
        join(base, 'tools', 'Tray.ps1'),
        enable ? '-Startup' : '-RemoveStartup',
      ],
      { timeout: 15000, windowsHide: true },
    )
  } catch {
    throw new Notice('ایجاد میانبر انجام نشد. دسترسی PowerShell و فایل Tray.ps1 را بررسی کن.')
  }
}
export async function updateInfo() {
  const owner = 'Hosseinronaghi/Raha-Ai-Bridge'
  const root = 'https://github.com/' + owner
  const r = await request('https://api.github.com/repos/' + owner + '/releases/latest', {
    headers: { 'User-Agent': 'Raha-AI-Bridge/' + version },
  })
  if (r.status === 404) return { empty: true, link: root + '/releases' }
  if (!r.ok) throw new Notice('ارتباط با انتشارهای گیت‌هاب برقرار نشد.')
  const data = await r.json()
  const tag = data.tag_name || ''
  if (!/^v?\d+\.\d+\.\d+$/.test(tag)) throw new Notice('برچسب نسخه معتبر نیست.')
  const next = tag.replace(/^v/, ''),
    file = 'Raha-AI-Bridge-' + next + '-Windows-x64.zip'
  const asset = data.assets?.find((x) => x.name === file)
  const compare = next
    .split('.')
    .map((n, i) => Number(n) - Number(version.split('.')[i]))
    .find((n) => n !== 0)
  return {
    version: next,
    newer: compare > 0,
    link: root + '/releases/tag/' + tag,
    download: asset ? root + '/releases/download/' + tag + '/' + file : null,
    digest: asset?.digest || '',
  }
}
export function diagnostics(db) {
  return {
    version,
    platform: process.platform,
    arch: process.arch,
    node: process.versions.node,
    engine: db.get('choice', {}).engine,
    paused: !!db.get('paused'),
    queue: db.rows('SELECT state,count(*) n FROM jobs GROUP BY state'),
    events: db.rows('SELECT at,kind,engine,units FROM events ORDER BY id DESC LIMIT 150'),
  }
}
