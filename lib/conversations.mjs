import { randomUUID } from 'node:crypto'
import { request, Notice } from './accounts.mjs'
export const repoPattern = /^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i
export const rooms = (s) => s.get('rooms', ['اصلی'])
export const current = (s) => s.get('room', 'اصلی')
export const scope = (s, owner, id) =>
  id !== owner ? 'guest:' + id : current(s) === 'اصلی' ? 'main' : 'room:' + current(s)
export const digits = (v) =>
  String(v).replace(/[۰-۹٠-٩]/g, (c) => String(c.charCodeAt(0) - (c >= '۰' ? 1776 : 1632)))
export function context(s) {
  if (s.get('temporary')) return ''
  const persona = s.get('characters', {})['room:' + current(s)] || s.get('persona', '')
  return [persona, s.get('notes', '')].filter(Boolean).join('\n')
}
export async function project(s, text) {
  const list = s.get('projects', [])
  if (text === '/projects')
    return list.map((v, i) => i + 1 + ' · ' + v).join('\n') || 'مخزن عمومی را در پنل ثبت کن.'
  const [cmd, arg] = text.split(/\s+/),
    repo = list[Number(digits(arg)) - 1]
  if (!repoPattern.test(repo) || repo.endsWith('/..') || repo.endsWith('/.'))
    throw new Notice('شمارهٔ پروژه را از /projects انتخاب کن.')
  const path =
    cmd === '/ci'
      ? '/actions/runs?per_page=4'
      : cmd === '/issues'
        ? '/issues?state=open&per_page=6'
        : '/commits?per_page=4'
  const r = await request('https://api.github.com/repos/' + repo + path, {
    headers: { 'User-Agent': 'Raha-AI-Bridge', Accept: 'application/vnd.github+json' },
  })
  if (!r.ok) throw new Notice('این مخزن عمومی در دسترس نیست یا محدودیت گیت‌هاب فعال است.')
  const data = await r.json()
  return (
    repo +
    '\n' +
    ((data.workflow_runs || data)
      .map((x) =>
        [x.name || x.title || x.commit?.message?.split('\n')[0], x.conclusion || x.status, x.html_url]
          .filter(Boolean)
          .join(' · '),
      )
      .join('\n') || 'موردی یافت نشد.')
  )
}
export function roomKey(s, name) {
  const keys = s.get('roomKeys', [])
  let found = keys.find((x) => x.name === name)
  if (!found) {
    found = { name, id: randomUUID() }
    s.set('roomKeys', [...keys, found])
  }
  return found.id
}
export function conversation(s, t) {
  if (t.startsWith('/openroom ')) {
    const item = s.get('roomKeys', []).find((x) => x.id === t.slice(10))
    if (!item || !rooms(s).includes(item.name)) return 'این گفتگو حذف شده است. /rooms'
    if (s.queued()) return 'تا اتمام صف صبر کن.'
    s.set('room', item.name)
    return 'گفتگوی فعال · ' + item.name
  }
  const list = rooms(s)
  if (t === '/rooms')
    return list.map((x, i) => (x === current(s) ? '● ' : '') + (i + 1) + ' · ' + x).join('\n')
  if (t.startsWith('/room ')) {
    if (s.queued()) return 'تا اتمام صف صبر کن.'
    const name = t.slice(6).trim()
    const numeric = digits(name)
    if (/^[0-9]+$/.test(numeric) && !list[Number(numeric) - 1]) return 'شمارهٔ گفتگو موجود نیست.'
    const room = list[Number(numeric) - 1] || name
    if (!list.includes(room)) {
      if (list.length >= 20 || !room || room.length > 60 || /[\r\n]/.test(room))
        return 'حداکثر ۲۰ گفتگو با نام حداکثر ۶۰ نویسه.'
      list.push(room)
      s.set('rooms', list)
    }
    s.set('room', room)
    return 'گفتگوی فعال · ' + room
  }
  if (t === '/drop') {
    if (s.queued() || current(s) === 'اصلی') return 'حذف فقط برای گفتگوی فرعی با صف خالی ممکن است.'
    const chars = s.get('characters', {})
    delete chars['room:' + current(s)]
    s.set('characters', chars)
    s.set(
      'roomKeys',
      s.get('roomKeys', []).filter((x) => x.name !== current(s)),
    )
    s.forget('room:' + current(s))
    s.set(
      'rooms',
      list.filter((n) => n !== current(s)),
    )
    s.set('room', 'اصلی')
    return 'گفتگو حذف شد.'
  }
}
