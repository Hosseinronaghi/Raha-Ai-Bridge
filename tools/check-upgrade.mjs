// Use an unmodified previous store module, in an isolated test directory.
import { Store } from '../lib/store.mjs'
import { pathToFileURL } from 'node:url'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
const { Store: Legacy } = await import(pathToFileURL(resolve(process.argv[2])).href)
const dir = mkdtempSync(join(tmpdir(), 'raha-upgrade-'))
let old, db, fresh
const pass = 'TEST-ONLY-PRIVATE'
try {
  old = new Legacy(dir)
  old.set('owner', 42)
  old.set('telegram', { id: 24, token: 'test' })
  old.set('choice', { engine: 'custom', model: 'demo' })
  old.set('provider:custom', { base: 'https://example.invalid/v1', key: 'test', names: ['demo'] })
  old.set('options', [{ id: 'demo', label: 'test' }])
  old.set('notes', 'only here')
  old.set('persona', 'private')
  old.set('listen', true)
  old.set('rtl', false)
  old.remember('hello', 'world')
  const backup = old.backup(pass)
  old.db.close()
  old = null
  for (let i = 0; i < 2; i++) {
    db = new Store(dir)
    assert.equal(db.get('owner'), 42)
    assert.equal(db.get('listen'), true)
    assert.equal(db.get('rtl'), false)
    assert.equal(db.get('notes'), 'only here')
    assert.equal(db.get('provider:custom').key, 'test')
    assert.equal(db.history().length, 2)
    assert.equal(db.history()[1].content, 'world')
    db.activate('hermes', 'grok-4.6', [])
    assert.deepEqual(db.history(), [])
    assert.equal(db.get('persona'), null)
    db.activate('custom', 'demo', [{ id: 'demo' }])
    assert.equal(db.get('persona'), 'private')
    db.db.close()
    db = null
  }
  fresh = new Store()
  assert.equal(fresh.restore(pass, backup, 'archive'), 'archive')
  assert.equal(fresh.archive(fresh.get('archives')[0].id).notes, 'only here')
  fresh.activate('hermes', 'grok-4.6', [])
  assert.deepEqual(fresh.history(), [])
  assert.equal(fresh.get('notes'), null)
  console.log('PASS 1.0.0 upgrade, second launch, service isolation and legacy archive')
} finally {
  for (const s of [old, db, fresh]) s?.db.close()
  rmSync(dir, { recursive: true, force: true })
}
