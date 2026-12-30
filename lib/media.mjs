import { Notice, request } from './accounts.mjs'
import { vault } from './muse.mjs'
const methods = {
  photo: 'sendPhoto',
  audio: 'sendAudio',
  document: 'sendDocument',
  voice: 'sendVoice',
  video: 'sendVideo',
  animation: 'sendAnimation',
  sticker: 'sendSticker',
  video_note: 'sendVideoNote',
}
export function validateFile(f) {
  if (
    !Object.hasOwn(methods, f.type) ||
    !Buffer.isBuffer(f.bytes) ||
    !f.bytes.length ||
    f.bytes.length > 50 * 1024 * 1024
  )
    throw new Notice('پیوست معتبر نیست.')
}
export async function upload(token, id, f, signal) {
  validateFile(f)
  const data = new FormData()
  data.append('chat_id', String(id))
  data.append(f.type, new Blob([f.bytes], { type: f.mime || 'application/octet-stream' }), f.name)
  if (f.caption) data.append('caption', f.caption)
  if (token === 'vault') token = await vault()
  const r = await request('https://api.telegram.org/bot' + token + '/' + methods[f.type], {
    method: 'POST',
    body: data,
    signal: AbortSignal.any([signal, AbortSignal.timeout(130000)]),
  })
  if (!r.ok || !(await r.json()).ok) throw new Notice('تلگرام فایل را نپذیرفت.')
}
export function rtl(s) {
  return s
    .split('\n')
    .map((x) => (/[\u0590-\u08ff]/.test(x) && !x.startsWith('\u200f') ? '\u200f' + x : x))
    .join('\n')
}
