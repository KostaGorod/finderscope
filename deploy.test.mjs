import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { client, deploy } from './deploy.mjs'

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url)))
const config = read('example/config.json')
const catalog = read('example/catalog.json')

test('the only write the transport allows is uploading the directory Worker', async () => {
  const sent = []
  const api = client(config, 'test', async (url, { method }) => {
    sent.push(method + ' ' + url.pathname.split('/').at(-1))
    return { ok: true, json: async () => ({ success: true }) }
  })
  const base = '/accounts/' + config.account
  const worker = base + '/workers/scripts/' + config.directory.worker
  for (const request of [
    { method: 'POST', path: base + '/access/apps', body: { type: 'bookmark' } },
    { method: 'PUT', path: base + '/access/apps/' + config.directory.application, body: new FormData() },
    { method: 'DELETE', path: base + '/access/apps/' + config.directory.application },
    { method: 'DELETE', path: worker }, { method: 'PUT', path: worker, body: {} },
    { method: 'PUT', path: base + '/workers/scripts/other', body: new FormData() }
  ]) await assert.rejects(api.request(request), /Unexpected write/)
  await assert.rejects(api.request({ method: 'GET', path: '/accounts/other/access/apps' }), /Unexpected request/)
  assert.deepEqual(sent, [])
  await api.request({ method: 'PUT', path: worker, body: new FormData() })
  assert.deepEqual(sent, ['PUT ' + config.directory.worker])
})

test('a changed page is published once and verified against its build tag', async () => {
  const calls = []
  const result = await deploy({}, config, catalog, true, async (api, config, source, tag, apply) => {
    calls.push(apply)
    return { pending: calls.length === 1, tag }
  })
  assert.deepEqual(calls, [false, true, false])
  assert.equal(result.apps, catalog.apps.length)
  assert.match(result.tag, /^catalog-[a-f0-9]{32}$/)
})

test('a dry run never publishes, and a wrong live tag fails', async () => {
  const send = async (api, config, source, tag, apply) => {
    assert.equal(apply, false)
    return { pending: true, tag }
  }
  assert.equal((await deploy({}, config, catalog, false, send)).pending, true)
  await assert.rejects(deploy({}, config, catalog, true, async () => ({ pending: false, tag: 'wrong' })), /verification failed/)
})
