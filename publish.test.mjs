import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { build, entries, publish } from './publish.mjs'

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url)))
const config = read('example/config.json')
const catalog = read('example/catalog.json')
const { host, worker } = config.directory
const request = new Request('https://' + host)
const identity = email => ({ access: { getIdentity: async () => ({ email }) } })
const load = async data => (await import('data:text/javascript;base64,' + Buffer.from(build(config, data)).toString('base64'))).default

test('every app appears once, without a link back to the directory', () => {
  const items = entries(catalog)
  assert.equal(items.length, catalog.apps.length)
  assert.equal(new Set(items.map(a => a.id)).size, items.length)
  assert.ok(items.every(a => a.path.length && new URL(a.url).hostname !== host))
  for (const a of catalog.apps) assert.equal(items.find(i => i.url === a.url).tail, a.tags.includes('Tailscale'))
})

test('a new app needs no id or folder, and an id keeps its stars when the URL changes', () => {
  const app = { name: 'Example', url: 'https://example.com', tags: ['Monitoring'] }
  const first = () => entries({ apps: [app] })[0]
  assert.deepEqual([first().id, first().path], ['https://example.com', ['Monitoring']])
  app.folder = 'One/Two/Three'
  app.id = app.url
  app.url = 'https://example.org'
  assert.deepEqual([first().id, first().path], ['https://example.com', ['One', 'Two', 'Three']])
})

test('anonymous, spoofed, wrong identity and alternate hostname requests receive no directory', async () => {
  const app = await load(catalog)
  const spoofed = new Request(request, { headers: { 'Cf-Access-Authenticated-User-Email': config.owner } })
  for (const [req, ctx] of [[request, {}], [spoofed, {}], [request, identity('other@example.com')],
    [new Request('https://other.example.com'), identity(config.owner)]]) {
    const response = await app.fetch(req, {}, ctx)
    assert.equal(response.status, 403)
    assert.equal(await response.text(), 'Access required')
  }
  assert.equal((await app.fetch(request, {}, { access: {} })).status, 503)
})

test('the private response escapes catalog text and omits the owner identity', async () => {
  const data = structuredClone(catalog)
  data.apps[0].name = '</script><script>alert(1)'
  const app = await load(data)
  const response = await app.fetch(request, {}, identity(config.owner))
  assert.equal(response.status, 200)
  assert.match(response.headers.get('cache-control'), /no-store/)
  assert.match(response.headers.get('content-security-policy'), /script-src 'sha256-/)
  const html = await response.text()
  assert.ok(html.includes(data.apps[0].url))
  assert.equal(html.match(/<\/script>/g).length, 1)
  assert.ok(!html.includes(config.owner))
})

const routes = [{ service: worker, hostname: host, environment: 'production', enabled: true }]
const live = () => ({
  app: { domain: host, type: 'self_hosted', allowed_idps: [config.idp], policies: [{
    id: config.policy, reusable: true, decision: 'allow', include: [{ email: { email: config.owner } }],
    require: [{ login_method: { id: config.idp } }], exclude: [] }] },
  subdomain: { enabled: false, previews_enabled: false }, routes: structuredClone(routes),
  binding: { type: 'd1', name: 'FAVORITES', id: config.directory.database }
})
const check = state => {
  const queue = [state.app, state.subdomain, state.routes, [{ id: worker, tags: ['same'] }], { bindings: [state.binding] }]
  const api = { request: async ({ method }) => {
    assert.equal(method, 'GET')
    return { success: true, result: queue.shift() }
  } }
  return publish(api, config, '', 'same', true)
}

test('publishing skips identical releases', async () => {
  assert.deepEqual(await check(live()), { pending: false, deployed: false, tag: 'same' })
})

test('a wider login rule, another route or an unexpected binding blocks publishing', async () => {
  for (const [change, message] of [
    [s => s.app.allowed_idps.push('other'), /policy/],
    [s => s.app.policies.push({}), /policy/],
    [s => s.app.policies[0].include.push({ everyone: {} }), /policy/],
    [s => { s.app.policies[0].include = [{ everyone: {} }] }, /policy/],
    [s => { s.app.policies[0].include[0].email.email = 'other@example.com' }, /policy/],
    [s => { s.app.policies[0].require = [] }, /policy/],
    [s => { s.app.policies[0].require[0].login_method.id = 'other' }, /policy/],
    [s => { s.subdomain.enabled = true }, /routing/],
    [s => s.routes.push({ ...routes[0], hostname: 'other.example.com' }), /routing/],
    [s => { s.binding.id = 'unexpected' }, /bindings/]
  ]) {
    const state = live()
    change(state)
    await assert.rejects(check(state), message, change.toString())
  }
})
