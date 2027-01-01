import assert from 'node:assert/strict'
import test from 'node:test'
import worker from './app/worker.js'
import { database } from './database.mjs'

const origin = 'https://start.example.com'
const password = 'correct horse battery'

function server(env = {}) {
  env = { DB: database(), OWNER_PASSWORD: password, ...env }
  const call = async (method, path, { data, cookie, key, from = origin, ctx = {} } = {}) => {
    const headers = { ...(method !== 'GET' && { Origin: from, 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }), ...(key && { Authorization: 'Bearer ' + key }) }
    const response = await worker.fetch(new Request(origin + path, { method, headers, body: data && JSON.stringify(data) }), env, ctx)
    return { status: response.status, data: await response.json(), cookie: response.headers.get('Set-Cookie')?.split(';')[0] }
  }
  const signIn = async name => (await call('POST', '/api/sign-in', { data: { password, name } })).cookie
  return { call, signIn, env }
}
const app = (id, name = id) => ({ type: 'app.add', app: { id, name, url: 'https://' + id + '.example.com/' } })
const send = (...ops) => ({ changes: ops.map((op, i) => ({ id: op.change ?? Math.random() + '-' + i, op })) })

test('a private page shows nothing to visitors, and a public one only lets them look', async () => {
  const { call, signIn } = server()
  const cookie = await signIn('Phone')
  await call('POST', '/api/changes', { cookie, data: send(app('a')) })
  const hidden = await call('GET', '/api/list')
  assert.deepEqual([hidden.status, 'list' in hidden.data], [401, false])
  assert.equal((await call('POST', '/api/sharing', { cookie, data: { public: true } })).status, 200)
  const open = await call('GET', '/api/list')
  assert.deepEqual([open.status, open.data.role, open.data.list.apps.length], [200, 'visitor', 1])
  for (const [method, path, data] of [['POST', '/api/changes', send(app('b'))], ['GET', '/api/history'], ['GET', '/api/keys'], ['POST', '/api/keys', { name: 'x' }],
    ['DELETE', '/api/keys/' + 'a'.repeat(16)], ['POST', '/api/sharing', { public: false }], ['POST', '/api/sign-out', {}]])
    assert.equal((await call(method, path, { data })).status, 401, method + path)
  assert.equal((await call('GET', '/api/list')).data.list.apps.length, 1)
})

test('two devices changing things at once both keep their changes', async () => {
  const { call, signIn } = server()
  const [one, two] = [await signIn('Phone'), await signIn('Laptop')]
  await Promise.all([...'abcdef'].map((id, i) => call('POST', '/api/changes', { cookie: i % 2 ? one : two, data: send(app(id)) })))
  const { data } = await call('GET', '/api/list', { cookie: one })
  assert.equal(data.list.apps.map(a => a.id).sort().join(''), 'abcdef')
  assert.deepEqual([(await call('GET', '/api/list?since=' + data.revision, { cookie: two })).data.list, data.role], [undefined, 'owner'])
})

test('a repeated change is made once, and a broken one does not block the others', async () => {
  const { call, signIn } = server()
  const cookie = await signIn('Phone')
  const data = { changes: [{ id: '1', op: app('a') }, { id: '2', op: { type: 'star', id: 'gone' } }, { id: '3', op: { type: 'star', id: 'a' } }] }
  const first = await call('POST', '/api/changes', { cookie, data })
  assert.deepEqual(first.data.refused.map(r => r.id), ['2'])
  await call('POST', '/api/changes', { cookie, data: send({ type: 'unstar', id: 'a' }) })
  const again = await call('POST', '/api/changes', { cookie, data })
  assert.deepEqual([again.data.list.favorites, again.data.refused], [[], []])
})

test('an agent key changes the list, shows up in the history, can be undone and removed', async () => {
  const { call, signIn } = server()
  const cookie = await signIn('Phone')
  const { key } = (await call('POST', '/api/keys', { cookie, data: { name: 'Claude' } })).data
  const { data: { made } } = await call('POST', '/api/changes', { key, from: 'https://elsewhere.example.com', data: send(app('a', 'Tool')) })
  for (const [method, path, data] of [['POST', '/api/keys', { name: 'x' }], ['GET', '/api/keys'], ['POST', '/api/sharing', { public: true }]])
    assert.equal((await call(method, path, { key, data })).status, 403, path)
  const [entry] = (await call('GET', '/api/history', { cookie })).data.history
  assert.deepEqual([entry.who, entry.what, made], ['Claude', 'Added Tool', [{ id: entry.id, what: 'Added Tool' }]])
  assert.equal((await call('POST', '/api/changes', { cookie, data: send(entry.undo) })).data.list.apps.length, 0)
  const keys = (await call('GET', '/api/keys', { cookie })).data.keys
  assert.ok(!JSON.stringify(keys).includes(key) && keys.find(k => k.name === 'Phone').here)
  await call('DELETE', '/api/keys/' + keys.find(k => k.name === 'Claude').id, { cookie })
  assert.equal((await call('GET', '/api/list', { key })).status, 401)
})

test('signing in needs the password, slows guessing, and other sites cannot use the cookie', async () => {
  const { call, signIn } = server()
  const cookie = await signIn('Phone')
  assert.equal((await call('POST', '/api/changes', { cookie, from: 'https://evil.example.com', data: send(app('a')) })).status, 403)
  for (let i = 0; i < 10; i++) assert.equal((await call('POST', '/api/sign-in', { data: { password: 'guess' + i, name: 'x' } })).status, 403)
  assert.equal((await call('POST', '/api/sign-in', { data: { password, name: 'x' } })).status, 429)
  assert.equal((await call('GET', '/api/list', { cookie })).status, 200)
  await call('POST', '/api/sign-out', { cookie, data: {} })
  assert.equal((await call('GET', '/api/list', { cookie })).status, 401)
})

test('it stays closed without a good password, and accepts only the owner from Cloudflare Access', async () => {
  for (const OWNER_PASSWORD of [undefined, '', 'short']) {
    const { call } = server({ OWNER_PASSWORD })
    assert.equal((await call('GET', '/api/list')).status, 503)
    assert.equal((await call('POST', '/api/sign-in', { data: { password: OWNER_PASSWORD ?? '', name: 'x' } })).status, 503)
  }
  const { call } = server({ OWNER_PASSWORD: undefined, OWNER_EMAIL: 'owner@example.com' })
  const ctx = email => ({ access: { getIdentity: async () => ({ email }) } })
  assert.equal((await call('GET', '/api/list', { ctx: ctx('owner@example.com') })).data.role, 'owner')
  assert.equal((await call('GET', '/api/list', { ctx: ctx('other@example.com') })).status, 401)
  assert.equal((await call('GET', '/api/list')).status, 503)
})
