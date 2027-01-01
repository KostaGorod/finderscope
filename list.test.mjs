import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { apply, check, describe, empty, pathOf, undo, webAddress } from './app/public/list.js'

const list = check({
  version: 1,
  folders: [{ id: 'f1', name: 'Work', icon: 'code' }, { id: 'f2', name: 'Docs', parent: 'f1' }, { id: 'f3', name: 'Home' }],
  apps: [{ id: 'a', name: 'A', url: 'https://a.example.com/', folder: 'f1' }, { id: 'b', name: 'B', url: 'https://b.example.com/', folder: 'f2', note: 'Notes' },
    { id: 'c', name: 'C', url: 'http://192.0.2.1:8080/', folder: 'f3' }, { id: 'd', name: 'D', url: 'https://d.example.com/' }],
  favorites: ['c', 'a', 'b']
})

test('every change can be undone exactly, and never touches the original', () => {
  const before = JSON.stringify(list)
  for (const [op, expected] of [
    [{ type: 'app.add', app: { id: 'e', name: 'E', url: 'https://e.example.com/', note: '' } }, l => l.apps.at(-1).name === 'E' && !('note' in l.apps.at(-1))],
    [{ type: 'app.edit', id: 'b', set: { name: 'B2', note: null, icon: 'star', folder: null } }, l => l.apps[1].name === 'B2' && !l.apps[1].folder && !l.apps[1].note],
    [{ type: 'app.remove', id: 'a' }, l => l.apps.length === 3 && l.favorites.join() === 'c,b'],
    [{ type: 'folder.add', folder: { id: 'f4', name: 'Docs' } }, l => l.folders.length === 4],
    [{ type: 'folder.edit', id: 'f3', set: { name: 'House', parent: 'f2' } }, l => pathOf(l, 'f3').map(f => f.name).join() === 'Work,Docs,House'],
    [{ type: 'folder.move', id: 'f3', before: 'f1' }, l => l.folders[0].id === 'f3'],
    [{ type: 'folder.remove', id: 'f1', to: 'f3' }, l => l.apps[0].folder === 'f3' && l.folders[0].parent === 'f3'],
    [{ type: 'folder.remove', id: 'f1' }, l => !l.apps[0].folder && !l.folders[0].parent],
    [{ type: 'folder.clear', id: 'f1' }, l => l.apps.map(a => a.id).join() === 'c,d' && l.favorites.join() === 'c' && l.folders.length === 1],
    [{ type: 'star', id: 'd' }, l => l.favorites.join() === 'c,a,b,d'],
    [{ type: 'star', id: 'b', before: 'c' }, l => l.favorites.join() === 'b,c,a'],
    [{ type: 'star', id: 'c' }, l => l.favorites.join() === 'a,b,c'],
    [{ type: 'unstar', id: 'a' }, l => l.favorites.join() === 'c,b'],
    [{ type: 'replace', list: empty() }, l => !l.apps.length],
    [{ type: 'batch', ops: [{ type: 'folder.add', folder: { id: 'n', name: 'New' } }, { type: 'app.edit', id: 'd', set: { folder: 'n' } }] }, l => l.apps[3].folder === 'n'],
    [{ type: 'batch', ops: [{ type: 'star', id: 'd', before: 'c' }, { type: 'folder.move', id: 'f1' }, { type: 'app.remove', id: 'a' }] }, l => l.favorites.join() === 'd,c,b']
  ]) {
    const name = JSON.stringify(op)
    const next = apply(list, op)
    assert.ok(expected(next), name)
    assert.deepEqual(apply(next, undo(list, op)), list, 'undo ' + name)
    assert.doesNotMatch(describe(list, op), /something|undefined/, name)
    assert.equal(JSON.stringify(list), before, name)
  }
})

test('undoing one change keeps changes made after it', () => {
  const op = { type: 'app.remove', id: 'a' }
  const later = apply(apply(list, op), { type: 'app.edit', id: 'b', set: { name: 'Later' } })
  const back = apply(later, undo(list, op))
  assert.equal(back.apps.find(a => a.id === 'b').name, 'Later')
  assert.equal(back.favorites.join(), 'c,a,b')
})

test('broken changes are refused with a readable message', () => {
  for (const [op, message] of [
    [{ type: 'app.add', app: { id: 'e', name: ' ', url: 'https://e.example.com/' } }, /Empty name/],
    [{ type: 'app.add', app: { id: 'e', name: 'E' } }, /Enter a web address/],
    [{ type: 'app.add', app: { id: 'e', name: 'E', url: 'javascript:alert(1)' } }, /Enter a web address/],
    [{ type: 'app.add', app: { id: 'a', name: 'E', url: 'https://e.example.com/' } }, /share the id/],
    [{ type: 'app.edit', id: 'a', set: { folder: 'gone' } }, /is missing/],
    [{ type: 'app.edit', id: 'gone', set: {} }, /no longer in the list/],
    [{ type: 'folder.add', folder: { id: 'x', name: 'work' } }, /already a folder/],
    [{ type: 'folder.edit', id: 'f1', set: { parent: 'f2' } }, /inside itself/],
    [{ type: 'folder.remove', id: 'f1', to: 'f1' }, /is missing/],
    [{ type: 'star', id: 'gone' }, /no longer/], [{ type: 'constructor' }, /Unknown change/],
    [{ type: 'replace', list: { version: 2 } }, /not a Finderscope list/],
    [{ type: 'replace', list: { ...list, extra: 1 } }, /Unknown field/]
  ]) assert.throws(() => apply(list, op), message, JSON.stringify(op))
})

test('typed addresses become full ones, and only web addresses pass', () => {
  for (const [typed, url] of [['example.com', 'https://example.com/'], [' http://nas.local:5000/x ', 'http://nas.local:5000/x'],
    ['localhost:3000', 'http://localhost:3000/'], ['192.168.1.5', 'http://192.168.1.5/'], ['10.example.com', 'https://10.example.com/'], ['javascript:alert(1)', null], ['data:text/html,x', null], ['https://u:p@example.com', null], ['', null]])
    assert.equal(webAddress(typed), url, typed)
})

test('the examples are a valid list', () => {
  const examples = check(JSON.parse(readFileSync(new URL('app/public/examples.json', import.meta.url))))
  assert.ok(examples.apps.length > 20 && examples.favorites.length >= 4)
})
