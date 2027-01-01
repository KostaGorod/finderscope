import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { build } from './publish.mjs'

const config = { directory: { host: 'apps.example.com' }, owner: 'owner@example.com' }
const origin = 'https://' + config.directory.host
const catalog = { apps: ['a', 'b', 'c'].map(id => ({
  id, name: id, tags: ['Monitoring'], url: 'https://' + id + '.example.com', favorite: id === 'a' ? 1 : 0
})) }
const source = build(config, catalog)
const worker = (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'))
  const env = { FAVORITES: { prepare(sql) {
    const stmt = db.prepare(sql)
    return { bind: (...args) => ({ first: () => stmt.get(...args), run: () => ({ meta: stmt.run(...args) }) }) }
  } } }
  const call = (data, headers = {}, email = config.owner) => {
    const body = JSON.stringify(data)
    const options = body ? { method: 'PUT', body, headers: {
      origin, 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)), ...headers
    } } : {}
    const ctx = email ? { access: { getIdentity: async () => ({ email }) } } : {}
    return worker.fetch(new Request(origin + '/api/favorites', options), env, ctx)
  }
  return { call, read: async () => (await call()).json() }
}

test('first save preserves an intentionally empty list across devices', async t => {
  const { call, read } = fixture(t)
  const initial = await read()
  assert.deepEqual(initial.ids, ['a'])
  assert.equal((await call({ ...initial, ids: [] })).status, 204)
  assert.equal((await call(initial)).status, 409)
  assert.deepEqual(await read(), { ...initial, ids: [], revision: 1 })
  assert.match((await call()).headers.get('cache-control'), /no-store/)
})

test('a stale device cannot overwrite another device’s edit', async t => {
  const { call, read } = fixture(t)
  await call(await read())
  const stale = await read()
  assert.equal((await call({ ...stale, ids: ['a', 'c'] })).status, 204)
  assert.equal((await call({ ...stale, ids: ['b'] })).status, 409)
  const latest = await read()
  assert.equal((await call({ ...latest, ids: [...latest.ids, 'b'] })).status, 204)
  assert.deepEqual((await read()).ids, ['a', 'c', 'b'])
})

test('favorites require the owner, same-origin writes and valid catalog IDs', async t => {
  const { call, read } = fixture(t)
  const initial = await read()
  for (const email of [null, 'other@example.com']) {
    assert.equal((await call(undefined, {}, email)).status, 403)
    assert.equal((await call(initial, {}, email)).status, 403)
  }
  assert.equal((await call(initial, { origin: 'https://other.example.com' })).status, 403)
  assert.equal((await call(initial, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await call(initial, { 'content-length': '65536' })).status, 413)
  assert.equal((await call({ ...initial, extra: 'x'.repeat(32768) }, { 'content-length': '' })).status, 413)
  assert.equal((await call({ ...initial, version: 'old' })).status, 412)
  for (const ids of [['a', 'a'], ['unknown'], null]) assert.equal((await call({ ...initial, ids })).status, 400)
  assert.deepEqual(await read(), initial)
  assert.equal((await call(initial, { 'content-length': '' })).status, 204)
})
