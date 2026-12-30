import { unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'
import { mkdtempSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { base } from './paths.mjs'
import { Notice } from './accounts.mjs'
export function office(bytes) {
  try {
    let size = 0,
      count = 0
    const parts = unzipSync(bytes, {
      filter: (f) => {
        if (++count > 4000) throw Error()
        if (
          !/^(word\/(document|header\d+|footer\d+)|xl\/(sharedStrings|worksheets\/sheet\d+)|ppt\/slides\/slide\d+)\.xml$/.test(
            f.name,
          )
        )
          return false
        size += f.originalSize
        if (size > 12 * 1024 * 1024) throw Error()
        return true
      },
    })
    const shared = [],
      result = []
    let chars = 0
    for (const name of Object.keys(parts).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
      const xml = new TextDecoder('utf-8', { fatal: true }).decode(parts[name])
      if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error()
      const table = name.startsWith('xl/'),
        dict = name.endsWith('sharedStrings.xml')
      const out = []
      let grab = false,
        buffer = '',
        type = '',
        ref = ''
      const append = (v) => {
        chars += v.length
        if (chars > 128000) throw Error()
        out.push(v)
      }
      const parser = new SaxesParser()
      parser.on('opentag', (t) => {
        const tag = t.name.split(':').pop()
        if (tag === 'c' || tag === 'si') {
          buffer = ''
          type = t.attributes.t
          ref = t.attributes.r
        }
        if (tag === 't' || (table && tag === 'v')) grab = true
        if (tag === 'tab') append('\t')
        if (tag === 'br') append('\n')
      })
      parser.on('text', (v) => {
        if (grab) {
          if (table) buffer += v
          else append(v)
        }
      })
      parser.on('closetag', (t) => {
        const tag = t.name.split(':').pop()
        if (tag === 't' || tag === 'v') grab = false
        if (dict && tag === 'si') shared.push(buffer)
        if (!dict && table && tag === 'c')
          append((ref ? ref + '=' : '') + (type === 's' ? (shared[Number(buffer)] ?? '') : buffer) + '\t')
        if (['p', 'row', 'tr'].includes(tag)) append('\n')
      })
      parser.write(xml).close()
      const text = out.join('').trim()
      if (!dict && text) result.push('[' + name + ']\n' + text)
    }
    if (!result.length) throw Error()
    return result.join('\n')
  } catch {
    throw new Notice(
      'فایل آفیس قابل خواندن نیست. فایل بدون رمز DOCX، XLSX یا PPTX با حداکثر ۱۲ مگابایت محتوای XML و ۱۲۸ هزار نویسه بفرست.',
    )
  }
}
function dimensions(b) {
  if (b.length < 24) throw Error()
  if (b.readUInt32BE(0) === 0x89504e47) return b.readUInt32BE(16) * b.readUInt32BE(20)
  if (b.readUInt16BE(0) !== 0xffd8) throw Error()
  let i = 2
  while (i + 10 < b.length && b[i] === 255) {
    const marker = b[i + 1]
    if ([192, 193, 194, 195].includes(marker)) return b.readUInt16BE(i + 5) * b.readUInt16BE(i + 7)
    i += 2 + b.readUInt16BE(i + 2)
  }
  throw Error()
}
export async function ocr(bytes, langs, signal, factory, timeout = 110000) {
  const controller = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
  let worker, langPath
  try {
    const pixels = dimensions(bytes)
    if (!pixels || pixels > 16e6) throw Error()
    signal.throwIfAborted()
    const load = createRequire(join(base, 'package.json'))
    const { createWorker } = load('tesseract.js')
    const codes = langs === 'eng' ? ['eng'] : langs === 'fas' ? ['fas'] : ['fas', 'eng']
    langPath = mkdtempSync(join(tmpdir(), 'raha-ocr-'))
    for (const code of codes) {
      const file = code + '.traineddata.gz'
      copyFileSync(join(load('@tesseract.js-data/' + code).langPath, file), join(langPath, file))
    }
    controller.throwIfAborted()
    const aborted = new Promise((_, reject) =>
      controller.addEventListener('abort', () => reject(controller.reason), { once: true }),
    )
    const loading = Promise.resolve(
      (factory || createWorker)(codes.join('+'), 1, {
        langPath,
        cacheMethod: 'none',
        errorHandler: () => {},
      }),
    )
    try {
      worker = await Promise.race([loading, aborted])
    } catch (e) {
      loading.then((w) => w.terminate()).catch(() => {})
      throw e
    }
    controller.throwIfAborted()
    const { data } = await Promise.race([worker.recognize(bytes), aborted])
    const text = data.text.trim()
    if (!text) throw Error()
    return text.slice(0, 50000)
  } catch {
    controller.throwIfAborted()
    throw new Notice(
      'خواندن تصویر انجام نشد. بستهٔ کامل رها و عکس خوانای PNG یا JPEG زیر ۱۶ مگاپیکسل لازم است.',
    )
  } finally {
    await worker?.terminate().catch(() => {})
    if (langPath) rmSync(langPath, { force: true, recursive: true })
  }
}
