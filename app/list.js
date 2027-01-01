// The list, and every way to change it. Shared by the page, and later by sync and agents.
//
// { version: 1,
//   folders: [{ id, name, icon?, parent? }],
//   apps: [{ id, name, url, note?, icon?, folder? }],
//   favorites: [app id] }
//
// Folders and favorites keep their order. An app without a folder sits on the home screen.

const appFields = ['name', 'url', 'note', 'icon', 'folder']
const folderFields = ['name', 'icon', 'parent']

const fail = message => { throw Error(message) }
export const empty = () => ({ version: 1, folders: [], apps: [], favorites: [] })
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), n => n.toString(16).padStart(2, '0')).join('')

// Turns what someone typed into a full address, or null.
export function webAddress(text) {
  const typed = text.trim()
  // Addresses on the local network rarely have a certificate.
  const scheme = /^(localhost|[^/:]+\.(local|lan|internal)|\d+(\.\d+){3})(?=[:/]|$)/i.test(typed) ? 'http://' : 'https://'
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(typed) ? typed : scheme + typed)
  return ['https:', 'http:'].includes(url?.protocol) && !url.username && !url.password ? url.href : null
}

// The folder itself and every folder inside it.
export function inside(list, id) {
  const ids = new Set([id])
  for (let size = 0; size !== ids.size;) {
    size = ids.size
    for (const folder of list.folders) if (ids.has(folder.parent)) ids.add(folder.id)
  }
  return ids
}

// Names from the top folder down.
export function pathOf(list, id) {
  const path = []
  for (let folder; (folder = list.folders.find(f => f.id === id)) && path.length < 20; id = folder.parent) path.unshift(folder)
  return path
}

export function check(list) {
  if (list?.version !== 1) fail('This is not a Finderscope list')
  for (const key of ['folders', 'apps', 'favorites']) if (!Array.isArray(list[key])) fail('The list has no ' + key)
  if (list.apps.length > 2000 || list.folders.length > 500) fail('The list is too long')
  const extra = Object.keys(list).find(key => !['version', 'folders', 'apps', 'favorites'].includes(key))
  if (extra) fail('Unknown field: ' + extra)
  const seen = new Set()
  const item = (value, fields, kind) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Broken ' + kind)
    const what = kind + ' ' + JSON.stringify(value.name ?? value.id ?? '')
    for (const [key, text] of Object.entries(value)) {
      if (key !== 'id' && !fields.includes(key)) fail('Unknown field in ' + what + ': ' + key)
      if (typeof text !== 'string' || !text.trim()) fail('Empty ' + key + ' in ' + what)
      if (text.length > (key === 'url' ? 2000 : key === 'note' ? 200 : 80)) fail('The ' + key + ' is too long in ' + what)
    }
    if (!value.id) fail('Missing id in ' + what)
    if (!value.name) fail('Enter a name')
    if (seen.has(value.id)) fail('Two items share the id ' + value.id)
    seen.add(value.id)
  }
  for (const folder of list.folders) item(folder, folderFields, 'folder')
  const folders = new Set(seen)
  const names = new Set()
  for (const folder of list.folders) {
    if (folder.parent && !folders.has(folder.parent)) fail('The folder around "' + folder.name + '" is missing')
    if (folder.parent && inside(list, folder.id).has(folder.parent)) fail('A folder cannot be inside itself')
    const name = (folder.parent ?? '') + '/' + folder.name.toLowerCase()
    if (names.has(name)) fail('There is already a folder named "' + folder.name + '" there')
    names.add(name)
  }
  for (const app of list.apps) {
    item(app, appFields, 'app')
    if (!app.url || webAddress(app.url) !== app.url) fail('Enter a web address, such as example.com')
    if (app.folder && !folders.has(app.folder)) fail('The folder of "' + app.name + '" is missing')
  }
  const apps = new Set(list.apps.map(app => app.id))
  if (new Set(list.favorites).size !== list.favorites.length || list.favorites.some(id => !apps.has(id))) fail('The favorites are broken')
  return list
}

const find = (items, id) => items.find(item => item.id === id) ?? fail('That item is no longer in the list')
const without = (items, test) => items.filter(item => !test(item))
function place(items, item, before) {
  const at = items.findIndex(other => (other.id ?? other) === before)
  items.splice(at < 0 ? items.length : at, 0, item)
}
function pick(source, id, fields) {
  const result = { id }
  for (const key of fields) if (source[key] != null && source[key] !== '') result[key] = source[key]
  return result
}

const changes = {
  'app.add': (list, { app, before }) => place(list.apps, pick(app, app.id, appFields), before),
  'app.edit': (list, { id, set }) => {
    const app = find(list.apps, id)
    list.apps[list.apps.indexOf(app)] = pick({ ...app, ...set }, id, appFields)
  },
  'app.remove': (list, { id }) => {
    find(list.apps, id)
    list.apps = without(list.apps, app => app.id === id)
    list.favorites = without(list.favorites, other => other === id)
  },
  'folder.add': (list, { folder, before }) => place(list.folders, pick(folder, folder.id, folderFields), before),
  'folder.edit': (list, { id, set }) => {
    const folder = find(list.folders, id)
    list.folders[list.folders.indexOf(folder)] = pick({ ...folder, ...set }, id, folderFields)
  },
  'folder.move': (list, { id, before }) => {
    const folder = find(list.folders, id)
    list.folders = without(list.folders, other => other === folder)
    place(list.folders, folder, before)
  },
  // Moves what was inside to another folder, or to the home screen when `to` is empty.
  'folder.remove': (list, { id, to }) => {
    find(list.folders, id)
    list.folders = without(list.folders, folder => folder.id === id)
      .map(folder => folder.parent === id ? pick({ ...folder, parent: to }, folder.id, folderFields) : folder)
    list.apps = list.apps.map(app => app.folder === id ? pick({ ...app, folder: to }, app.id, appFields) : app)
  },
  // Removes the folder and everything in it.
  'folder.clear': (list, { id }) => {
    find(list.folders, id)
    const gone = inside(list, id)
    const apps = new Set(list.apps.filter(app => gone.has(app.folder)).map(app => app.id))
    list.folders = without(list.folders, folder => gone.has(folder.id))
    list.apps = without(list.apps, app => apps.has(app.id))
    list.favorites = without(list.favorites, app => apps.has(app))
  },
  star: (list, { id, before }) => {
    find(list.apps, id)
    list.favorites = without(list.favorites, other => other === id)
    place(list.favorites, id, before)
  },
  unstar: (list, { id }) => { list.favorites = without(list.favorites, other => other === id) },
  replace: (list, op) => Object.assign(list, structuredClone(op.list)),
  batch: (list, { ops }) => { for (const op of ops) change(list, op) }
}

function change(list, op) {
  if (!Object.hasOwn(changes, op?.type)) fail('Unknown change: ' + op?.type)
  changes[op.type](list, op)
}

// Returns a changed copy, or throws a message a person can read.
export function apply(list, op) {
  const next = structuredClone(list)
  change(next, op)
  return check(next)
}

// The change that puts things back after `op`.
export function undo(list, op) {
  const next = apply(list, op)
  if (op.type === 'replace' || op.type === 'batch') return { type: 'replace', list }
  const ops = []
  const restore = (key, type) => {
    const left = new Map(next[key].map(item => [item.id, item]))
    for (let i = list[key].length - 1; i >= 0; i--) {
      const item = list[key][i]
      const now = left.get(item.id)
      if (!now) ops.push({ type: type + '.add', [type]: item, before: list[key][i + 1]?.id })
      else if (JSON.stringify(now) !== JSON.stringify(item))
        ops.push({ type: type + '.edit', id: item.id, set: Object.fromEntries((type === 'app' ? appFields : folderFields).map(f => [f, item[f] ?? null])) })
    }
    const before = new Set(list[key].map(item => item.id))
    for (const item of next[key]) if (!before.has(item.id)) ops.push({ type: type + '.remove', id: item.id })
  }
  restore('folders', 'folder')
  restore('apps', 'app')
  if (op.type === 'folder.move') ops.push({ type: 'folder.move', id: op.id, before: list.folders[list.folders.findIndex(f => f.id === op.id) + 1]?.id })
  if (next.favorites.join() !== list.favorites.join()) {
    for (const id of next.favorites) if (!list.favorites.includes(id)) ops.push({ type: 'unstar', id })
    for (let i = list.favorites.length - 1; i >= 0; i--)
      if (list.favorites[i] === op.id || !next.favorites.includes(list.favorites[i]))
        ops.push({ type: 'star', id: list.favorites[i], before: list.favorites[i + 1] })
  }
  return { type: 'batch', ops }
}
