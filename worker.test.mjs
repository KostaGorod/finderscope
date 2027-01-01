import assert from 'node:assert/strict'
import test from 'node:test'
import worker from './app/worker.js'
import { database } from './database.mjs'

const origin = 'https://start.example.com'
const password = 'correct horse battery'

function server(env = {}) {
  env = { DB: database(), PASSWORD: password, ...env }
  const call = async (method, path, { data, cookie, key, name, from = origin, ip = '192.0.2.1', ctx = {} } = {}) => {
    const headers = { 'CF-Connecting-IP': ip, ...(method !== 'GET' && { Origin: from, 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }),
      ...(key && { Authorization: 'Bearer ' + key }), ...(name && { 'X-Name': name }) }
    const response = await worker.fetch(new Request(origin + path, { method, headers, body: data && JSON.stringify(data) }), env, ctx)
    return { status: response.status, data: await response.json(), cookie: response.headers.get('Set-Cookie')?.split(';')[0] }
  }
  const unlock = async () => (await call('POST', '/api/unlock', { data: { password } })).cookie
  return { call, unlock, env }
}
const app = (id, name = id) => ({ type: 'app.add', app: { id, name, url: 'https://' + id + '.example.com/' } })
const send = (...ops) => ({ changes: ops.map((op, i) => ({ id: Math.random() + '-' + i, op })) })

test('anyone can look but not change anything, and a hidden page shows nothing', async () => {
  const { call } = server()
  await call('POST', '/api/changes', { key: password, data: send(app('a')) })
  const open = await call('GET', '/api/list')
  assert.deepEqual([open.status, open.data.edit, open.data.list.apps.length], [200, false, 1])
  for (const [method, path, data] of [['POST', '/api/changes', send(app('b'))], ['GET', '/api/history'], ['POST', '/api/hidden', { hidden: false }]])
    assert.equal((await call(method, path, { data })).status, 401, path)
  await call('POST', '/api/hidden', { key: password, data: { hidden: true } })
  const closed = await call('GET', '/api/list')
  assert.deepEqual([closed.status, 'list' in closed.data], [401, false])
  assert.equal((await call('GET', '/api/list', { key: password })).data.list.apps.length, 1)
})

test('changes made at the same moment are all kept', async () => {
  const { call, unlock } = server()
  const cookie = await unlock()
  await Promise.all([...'abcdef'].map((id, i) => call('POST', '/api/changes', { ...(i % 2 ? { cookie } : { key: password }), data: send(app(id)) })))
  const { data } = await call('GET', '/api/list', { cookie })
  assert.equal(data.list.apps.map(a => a.id).sort().join(''), 'abcdef')
  assert.deepEqual([(await call('GET', '/api/list?since=' + data.revision)).data.list, data.edit], [undefined, true])
})

test('a repeated change is made once, and a broken one does not block the others', async () => {
  const { call } = server()
  const data = { changes: [{ id: '1', op: app('a') }, { id: '2', op: { type: 'star', id: 'gone' } }, { id: '3', op: { type: 'star', id: 'a' } }] }
  const first = await call('POST', '/api/changes', { key: password, data })
  assert.deepEqual(first.data.refused.map(r => r.id), ['2'])
  await call('POST', '/api/changes', { key: password, data: send({ type: 'unstar', id: 'a' }) })
  const again = await call('POST', '/api/changes', { key: password, data })
  assert.deepEqual([again.data.list.favorites, again.data.refused], [[], []])
})

test('the history says who changed what, and each change can be undone', async () => {
  const { call } = server()
  const { data: { made } } = await call('POST', '/api/changes', { key: password, name: 'Claude', data: send(app('a', 'Tool')) })
  const [entry] = (await call('GET', '/api/history', { key: password })).data.history
  assert.deepEqual([entry.who, entry.what, made], ['Claude', 'Added Tool', [{ id: entry.id, what: 'Added Tool' }]])
  assert.equal((await call('POST', '/api/changes', { key: password, data: send(entry.undo) })).data.list.apps.length, 0)
})

test('guessing is slowed without locking out the owner, and other sites cannot use the cookie', async () => {
  const { call, unlock, env } = server()
  const cookie = await unlock()
  assert.ok(!cookie.includes(password))
  assert.equal((await call('POST', '/api/changes', { cookie, from: 'https://evil.example.com', data: send(app('a')) })).status, 403)
  for (let i = 0; i < 10; i++)
    assert.equal((await (i % 2 ? call('POST', '/api/unlock', { ip: '198.51.100.9', data: { password: 'guess' + i } }) : call('GET', '/api/list', { ip: '198.51.100.9', key: 'guess' + i }))).status, 403)
  for (const options of [{ key: password }, { key: 'guess' }]) assert.equal((await call('GET', '/api/list', { ip: '198.51.100.9', ...options })).status, 429)
  assert.equal((await call('GET', '/api/list', { key: password })).data.edit, true)
  env.PASSWORD = 'another long password'
  assert.equal((await call('GET', '/api/list', { cookie })).data.edit, false)
})

test('it stays closed without a good password, and lets only the owner edit through Cloudflare Access', async () => {
  for (const PASSWORD of [undefined, '', 'short']) {
    const { call } = server({ PASSWORD })
    assert.equal((await call('GET', '/api/list')).status, 503)
    assert.equal((await call('POST', '/api/unlock', { data: { password: PASSWORD ?? '' } })).status, 503)
  }
  const { call } = server({ PASSWORD: undefined, OWNER_EMAIL: 'owner@example.com' })
  const ctx = email => ({ access: { getIdentity: async () => ({ email }) } })
  assert.equal((await call('GET', '/api/list', { ctx: ctx('owner@example.com') })).data.edit, true)
  assert.equal((await call('GET', '/api/list', { ctx: ctx('other@example.com') })).data.edit, false)
  assert.equal((await call('GET', '/api/list', { ctx: ctx('other@example.com'), key: 'undefined' })).status, 403)
  assert.equal((await call('GET', '/api/list')).status, 503)
})
