import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { validate } from './validate.mjs'

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url)))
const config = read('config.json')
const app = { name: 'Grafana', url: 'https://grafana.example.com', tags: ['Monitoring'] }
const check = change => validate(config, { apps: [{ ...app, ...change }] })

test('the committed catalog and a minimal new app are valid', () => {
  assert.deepEqual(validate(config, read('catalog.json')), [])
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
