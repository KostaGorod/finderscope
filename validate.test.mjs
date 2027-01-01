import assert from 'node:assert/strict'
import test from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { discover } from './inventory.mjs'
import { validate, validateInventory } from './validate.mjs'

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url)))
const config = read('example/config.json')
const app = { name: 'Grafana', url: 'https://grafana.example.com', tags: ['Monitoring'] }
const check = change => validate(config, { apps: [{ ...app, ...change }] })

test('the committed catalog and a minimal new app are valid', () => {
  assert.deepEqual(validate(config, read('example/catalog.json')), [])
  assert.deepEqual(check({}), [])
})

test('each mistake names the entry and the problem', () => {
  for (const [change, message] of [
    [{ tags: ['Monitorng'] }, /^Grafana: unknown tag "Monitorng"/], [{ tags: [] }, /at least one tag/],
    [{ url: 'grafana.example.com' }, /full https/], [{ url: 'http://example.com' }, /full https/],
    [{ url: 'https://example.com/?token=x' }, /"\?token="/], [{ url: 'https://u:p@example.com' }, /login/],
    [{ url: 'https://api.example.com' }, /API/], [{ url: 'https://example.com/api/v1' }, /API/],
    [{ url: ['https://example.com'] }, /full https/], [{ url: ' https://example.com' }, /full https/],
    [{ url: 'https://' + config.directory.host }, /itself/], [{ favorite: true }, /positive/], [{ favorite: '1' }, /positive/],
    [{ favourite: 1 }, /unknown field "favourite"/], [{ favorite: 0 }, /positive/], [{ folder: 'A//B' }, /empty part/],
    [{ id: '' }, /id must be non-empty/], [{ remove: true }, /unknown field "remove"/],
    [{ name: '' }, /name must be/]
  ]) assert.match(check(change).join('\n'), message, JSON.stringify(change))
})

test('duplicates and broken entries are reported', () => {
  const twice = validate(config, { apps: [app, { ...app, name: 'Copy', url: app.url + '/' }] })
  assert.deepEqual(twice, ['Copy: same url as Grafana'])
  assert.match(validate(config, { apps: [app, { ...app, url: 'https://example.com', id: app.url }] }).join(), /same name.*same id/)
  assert.deepEqual(validate(config, {}), ['"apps" must be a list'])
  assert.deepEqual(validate(config, { apps: [] }), ['"apps" is empty'])
  assert.deepEqual(validate(config, { apps: [null] }), ['Entry 1: must be an object'])
})

test('the inventory needs a list of text for every known source', () => {
  const inventory = read('example/inventory.json')
  assert.deepEqual(validateInventory(inventory), [])
  assert.deepEqual(validateInventory({ ...inventory, dns: {}, extra: [] }), ['extra: unknown source', 'dns: must be a list of text'])
  assert.equal(validateInventory(null).length, 14)
})

test('discovery reads every page of Access applications and ignores old bookmarks', async () => {
  const apps = Array.from({ length: 101 }, (_, i) => ({ type: i < 99 ? 'bookmark' : 'self_hosted', domain: 'app' + i }))
  const request = async ({ path, query }) => {
    if (path.endsWith('/access/apps')) return { success: true, result: apps.slice((query.page - 1) * 100, query.page * 100),
      result_info: { total_count: 101, total_pages: 2 } }
    return { success: true, result: path.endsWith('/r2/buckets') ? { buckets: [] } : [] }
  }
  assert.deepEqual((await discover({ request }, 'a', 'a', {}, null)).access, ['app100', 'app99'])
})

test('only encrypted files are committed in private/', () => {
  const files = readdirSync(new URL('private', import.meta.url))
  assert.deepEqual(files.sort(), ['catalog.sops', 'config.sops', 'inventory.sops'])
  for (const file of files) {
    const { data, sops, ...rest } = read('private/' + file)
    assert.match(data, /^ENC\[AES256_GCM,data:[A-Za-z0-9+/=]+,iv:[^,]+,tag:[^,]+,type:str\]$/, file)
    assert.ok(sops.age.length, file)
    assert.deepEqual(rest, {}, file)
  }
})
