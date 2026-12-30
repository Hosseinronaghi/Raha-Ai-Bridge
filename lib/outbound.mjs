import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { lstatSync, readFileSync, readdirSync, renameSync, rmSync, existsSync } from 'node:fs'
import { scratch, attachment, folders } from './muse.mjs'
import { upload, validateFile } from './media.mjs'
// Only enabled for the locally configured Muse engine. Stage a file once before I/O.
// An ambiguous network result cannot trigger automatic resending of earlier parts.
export async function outbound(bridge) {
  if (bridge.sendingOut || bridge.choice.engine !== 'muse' || !bridge.owner || !bridge.bot.token) return
  const root = scratch(bridge.store.dir),
    owner = bridge.owner,
    token = bridge.bot.token
  const q = join(root, 'queue')
  const expired = folders(root)
  if (expired) bridge.store.event('expired', 'muse', expired)
  const name = readdirSync(join(q, 'outbound'))
    .sort()
    .find((f) => /^[a-z0-9_-]{1,90}\.json$/i.test(f))
  if (!name) return
  const orig = join(q, 'outbound', name),
    failed = join(q, 'failed', name)
  if (existsSync(failed)) {
    renameSync(orig, join(q, 'failed', 'duplicate-' + randomUUID() + '.json'))
    bridge.lastError = 'نام تکراری در صف Muse جدا شد.'
    bridge.store.event('duplicate', 'muse')
    return
  }
  bridge.sendingOut = true
  try {
    renameSync(orig, failed)
    const st = lstatSync(failed)
    if (!st.isFile() || st.size > 1024 * 1024) throw Error()
    if (Date.now() - st.mtimeMs > 86400e3) {
      rmSync(failed)
      bridge.store.event('expired', 'muse', 1)
      return
    }
    const v = JSON.parse(readFileSync(failed, 'utf8'))
    if (v.chat_id !== owner || !Array.isArray(v.attachments || []) || (v.attachments || []).length > 5)
      throw Error()
    const files = (v.attachments || []).map((a) => attachment(root, a))
    if (!files.length && !v.text) throw Error()
    files.forEach(validateFile)
    bridge.outControl = new AbortController()
    const sig = AbortSignal.any([
      bridge.outControl.signal,
      bridge.poller?.signal || AbortSignal.timeout(120000),
      AbortSignal.timeout(120000),
    ])
    if (v.text) await bridge.send(v.text, sig, owner)
    sig.throwIfAborted()
    for (const f of files) {
      if (bridge.bot.token !== token || bridge.owner !== owner || bridge.choice.engine !== 'muse')
        throw Error()
      await upload(token, owner, f, sig)
    }
    rmSync(failed)
  } catch {
    bridge.lastError = 'درخواست خروجی Muse تحویل نشد. پوشهٔ failed را بررسی کن.'
  } finally {
    bridge.outControl = null
    bridge.sendingOut = false
  }
}
