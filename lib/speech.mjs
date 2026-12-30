import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { Notice } from './accounts.mjs'
import { base } from './paths.mjs'
export async function speech(mode, input, signal, s) {
  const python = join(base, '.voice', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      RAHA_SPEECH_SPEED: String(s?.get('voiceSpeed', 155) || 155),
      RAHA_SPEECH_WORDS: s?.get('voiceWords', '') || '',
      RAHA_WHISPER: process.env.RAHA_WHISPER || s?.get('speechModel', 'small') || 'small',
    }
    delete env.TELEGRAM_BOT_TOKEN
    const child = execFile(
      process.env.RAHA_PYTHON ||
        (existsSync(python) ? python : process.platform === 'win32' ? 'python' : 'python3'),
      ['-I', join(base, 'voice', 'local.py'), mode],
      { env, windowsHide: true, encoding: 'buffer', signal, timeout: 240000, maxBuffer: 15 * 1024 * 1024 },
      (error, output) => {
        if (error || !output.length)
          return reject(new Notice('پردازش صدا انجام نشد. نصب افزونهٔ محلی صدا و مدل فارسی را بررسی کن.'))
        resolve(
          mode === 'stt'
            ? output.toString().trim()
            : { type: 'voice', name: 'raha.mp3', mime: 'audio/mpeg', bytes: output },
        )
      },
    )
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}
