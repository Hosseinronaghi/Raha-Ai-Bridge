import { randomUUID } from 'node:crypto'
import { join, resolve, basename } from 'node:path'
import {
  mkdirSync,
  readdirSync,
  lstatSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { Notice } from './accounts.mjs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
export const scratch = (dir) => resolve(process.env.RAHA_MUSE_DIR || join(dir, 'muse'))
export function folders(root, reset = false) {
  let expired = 0
  for (const name of ['requests', 'replies', 'claims', 'media', 'failed', 'outbound', 'outbox']) {
    const path = join(root, name === 'outbox' ? '' : 'queue', name)
    mkdirSync(path, { recursive: true, mode: 0o700 })
    if (lstatSync(path).isSymbolicLink()) throw Error('Invalid Muse directory')
    if (name === 'outbox') continue
    const queue = name === 'failed' || name === 'outbound'
    const items = []
    for (const f of readdirSync(path)) {
      if (!(queue ? /^[a-z0-9_-]{1,90}\.json$/i : /^[a-f0-9-]{36}\.[a-z0-9.]+$/i).test(f)) continue
      const p = join(path, f)
      let st
      try {
        st = lstatSync(p)
      } catch {
        continue
      }
      if (st.isFile()) items.push({ p, time: st.mtimeMs, size: st.size })
    }
    let bytes = 0
    const ttl = name === 'failed' ? 12 * 3600e3 : 86400e3
    const limit = (name === 'failed' ? 8 : 32) * 1024 * 1024
    for (const item of items.sort((a, b) => b.time - a.time)) {
      if ((reset && !queue) || Date.now() - item.time > ttl || (queue && bytes + item.size > limit)) {
        rmSync(item.p, { force: true })
        if (name === 'outbound') expired++
      } else bytes += item.size
    }
  }
  return expired
}
export function attachment(root, a) {
  const name = a.file_path
  if (
    typeof name !== 'string' ||
    !name ||
    name !== basename(name) ||
    /[\\/:<>\x00-\x1f"]/.test(name) ||
    name.startsWith('.') ||
    /^(config|state|history|cancelled|daemon|storage)\./i.test(name) ||
    /\.(key|env|pem|db|claim)$/i.test(name)
  )
    throw new Notice('نام پیوست مجاز نیست.')
  const folder = join(root, 'outbox'),
    path = join(folder, name)
  if (lstatSync(folder).isSymbolicLink() || !existsSync(path)) throw new Notice('پیوست پیدا نشد.')
  const info = lstatSync(path)
  if (!info.isFile() || info.nlink !== 1 || info.size > 50 * 1024 * 1024)
    throw new Notice('نوع یا حجم پیوست مجاز نیست.')
  return {
    name,
    bytes: readFileSync(path),
    type: a.type || 'document',
    caption: String(a.caption || '').slice(0, 900),
  }
}
export async function muse(root, msg, history, file, signal, context) {
  folders(root)
  const id = randomUUID(),
    q = join(root, 'queue')
  const req = join(q, 'requests', id + '.json'),
    rep = join(q, 'replies', id + '.json'),
    claim = join(q, 'claims', id + '.claim')
  const media = join(q, 'media', id + '.bin')
  try {
    if (file) writeFileSync(media, file.bytes, { mode: 0o600, flag: 'wx' })
    const data = {
      id,
      chat_id: msg.owner,
      user_id: msg.owner,
      message_id: msg.message_id,
      text: msg.text,
      reply_to: msg.reply,
      history: history.map((m) => ({ role: m.role, text: m.content })),
      context,
      media: file
        ? {
            kind: msg.doc?.kind,
            path: media,
            mime_type: file.mime,
            file_name: msg.doc?.name,
            bytes: file.bytes.length,
          }
        : null,
      created_at: new Date().toISOString(),
    }
    writeFileSync(req + '.tmp', JSON.stringify(data), { mode: 0o600, flag: 'wx' })
    renameSync(req + '.tmp', req)
    const end = Date.now() + 1800000
    while (!existsSync(rep)) {
      if (Date.now() > end) throw new Notice('زمان پاسخ Muse تمام شد. اجرای worker را بررسی کن.')
      await delay(500, null, { signal })
    }
    const stat = lstatSync(rep)
    if (!stat.isFile() || stat.size > 1024 * 1024) throw new Notice('پاسخ Muse نامعتبر است.')
    const reply = JSON.parse(readFileSync(rep, 'utf8'))
    if (reply.chat_id != null && reply.chat_id !== msg.owner)
      throw new Notice('مقصد پاسخ با درخواست یکسان نیست.')
    if (reply.attachments && (!Array.isArray(reply.attachments) || reply.attachments.length > 5))
      throw new Notice('فهرست پیوست نامعتبر است.')
    const files = (reply.attachments || []).map((a) => attachment(root, a))
    if ((reply.text != null && typeof reply.text !== 'string') || (!files.length && !reply.text?.trim()))
      throw new Notice('پاسخ Muse معتبر نیست.')
    return { text: reply.text || '', files }
  } finally {
    for (const p of [req, rep, claim, media, req + '.tmp']) rmSync(p, { force: true })
  }
}
let cached
export async function vault() {
  if (cached && cached.until > Date.now()) return cached.token
  const code =
    "import sys; sys.path.insert(0,'/opt/muse/skills/custom-connector-setup/bin'); from dynamic_credentials import dynamic_credential_entry; print(dynamic_credential_entry(sys.argv[1])['surrogate'])"
  const { stdout } = await promisify(execFile)(
    'python3',
    ['-I', '-c', code, process.env.BRIDGE_CREDENTIAL || 'custom.telegram-bridge'],
    { timeout: 12000 },
  )
  const token = stdout.trim()
  if (!/^hsurr:[\w:.-]+$/.test(token)) throw new Notice('دسترسی به گاوصندوق Muse برقرار نشد.')
  cached = { token, until: Date.now() + 50000 }
  return token
}
