import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test(
  'panel requires local session and correct origin; no secrets in status',
  { timeout: 15000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'test-raha-'))
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL('../app.mjs', import.meta.url)), '--no-browser'],
      {
        env: {
          ...process.env,
          HOME: dir,
          LOCALAPPDATA: dir,
          RAHA_HOME: dir,
          RAHA_VAULT: '0',
          TELEGRAM_BOT_TOKEN: '',
        },
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    )
    t.after(async () => {
      if (child.exitCode === null) {
        const exit = once(child, 'exit')
        child.kill()
        await exit
      }
      rmSync(dir, { recursive: true, force: true })
    })
    const output = await Promise.race([
      once(child.stdout, 'data').then(([buf]) => buf.toString()),
      once(child, 'exit').then(() => {
        throw Error('Stop Raha before running panel tests.')
      }),
    ])
    const url = new URL(output.match(/http:\/\/\S+/)[0])
    const send = (key, origin, cmd) =>
      fetch(url.origin + '/control', {
        method: 'POST',
        headers: { 'X-Raha': key, Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd }),
      })
    const key = url.hash.slice(1)
    assert.equal((await send('bad', url.origin, 'state')).status, 403)
    assert.equal((await send(key, 'https://example.com', 'state')).status, 403)
    const status = await (await send(key, url.origin, 'state')).json()
    assert.equal(status.connected, false)
    assert.equal(status.token, undefined)
    assert.equal((await fetch(url.origin + '/auth/callback?state=fake')).status, 400)
    const login = await (await send(key, url.origin, 'login')).json()
    assert.equal(new URL(login.url).origin, 'https://auth.openai.com')
    assert.ok(!login.url.includes(key))
  },
)
