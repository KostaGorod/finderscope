#!/usr/bin/env node
// Lets an agent or a script read and change a Finderscope list. Needs Node 22.9 or later and nothing else.
import { readFileSync, realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { apply, newId, pathOf, webAddress } from './public/list.js'

const help = `Usage: node agent.mjs <command>

  list                          Show folders and apps
  get                           Print the whole list as JSON
  add <address>                 Add an app. --name --folder --note --icon --star
  edit <app>                    Change an app. --name --address --folder --note --icon
  remove <app>                  Remove an app
  star <app>, unstar <app>      Add to or remove from favorites. star --first puts it first
  folder <path>                 Create a folder, such as Work/Tools. --icon
  rename <path> <name>          Rename a folder
  remove-folder <path>          Remove a folder. Its apps move up one level
  change <file>                 Send changes from a JSON file, or - for standard input
  history                       Show recent changes
  undo <number>                 Take back a change from the history

Name an app by its name or id, and a folder by its path. Missing folders are created.
Use an empty value, such as --note "", to clear something.
Set FINDERSCOPE_URL and FINDERSCOPE_KEY. The owner creates the key under Sharing and devices.`

const stop = message => { throw Object.assign(Error(message), { expected: true }) }

async function request(method, path, data) {
  const { FINDERSCOPE_URL: url, FINDERSCOPE_KEY: key } = process.env
  if (!url || !key) stop('Set FINDERSCOPE_URL and FINDERSCOPE_KEY')
  const address = new URL('/api/' + path, url)
  if (address.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(address.hostname)) stop('FINDERSCOPE_URL must start with https://')
  const response = await fetch(address, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: data && JSON.stringify(data) })
  const answer = await response.json().catch(() => null)
  if (!response.ok || !answer) stop(answer?.error ?? 'The server answered ' + response.status)
  return answer
}

const where = (list, id) => pathOf(list, id).map(folder => folder.name).join('/')
function findApp(list, text) {
  const same = list.apps.filter(app => app.id === text)
  const found = same.length ? same : list.apps.filter(app => app.name.toLowerCase() === text?.toLowerCase())
  if (!found.length) stop('No app named "' + (text ?? '') + '"')
  if (found.length > 1) stop('Several apps have that name. Use an id: ' + found.map(app => app.id + ' (' + (where(list, app.folder) || 'Home') + ')').join(', '))
  return found[0]
}
const findFolder = (list, path) => list.folders.find(folder => where(list, folder.id).toLowerCase() === path?.toLowerCase()) ?? stop('No folder "' + (path ?? '') + '"')

// Adds whatever part of the path is missing to `ops`, and returns the id of the last folder.
function folderAt(list, path, ops) {
  let parent
  for (const name of path.split('/').map(part => part.trim()).filter(Boolean)) {
    let folder = list.folders.find(f => f.parent === parent && f.name.toLowerCase() === name.toLowerCase())
    if (!folder) {
      folder = { id: newId(), name, ...(parent && { parent }) }
      ops.push({ type: 'folder.add', folder })
      list = apply(list, ops.at(-1))
    }
    parent = folder.id
  }
  return parent
}

export function plan(list, command, args, options) {
  const ops = []
  const address = text => webAddress(text ?? '') ?? stop('Give a web address, such as example.com')
  const set = () => {
    const values = {}
    for (const key of ['name', 'note', 'icon']) if (options[key] !== undefined) values[key] = options[key]
    if (options.address !== undefined) values.url = address(options.address)
    if (options.folder !== undefined) values.folder = folderAt(list, options.folder, ops) ?? null
    return values
  }
  if (command === 'add') {
    const url = address(args[0])
    const app = { id: newId(), name: new URL(url).hostname.replace(/^www\./, ''), ...set(), url }
    ops.push({ type: 'app.add', app })
    if (options.star) ops.push({ type: 'star', id: app.id })
  } else if (command === 'edit') {
    const { id } = findApp(list, args[0])
    const values = set()
    if (!Object.keys(values).length) stop('Say what to change, such as --name')
    ops.push({ type: 'app.edit', id, set: values })
  } else if (command === 'remove') ops.push({ type: 'app.remove', id: findApp(list, args[0]).id })
  else if (command === 'star') ops.push({ type: 'star', id: findApp(list, args[0]).id, before: options.first ? list.favorites[0] : undefined })
  else if (command === 'unstar') ops.push({ type: 'unstar', id: findApp(list, args[0]).id })
  else if (command === 'folder') {
    const id = folderAt(list, args[0] ?? '', ops) ?? stop('Give a folder, such as Work/Tools')
    if (options.icon !== undefined) ops.push({ type: 'folder.edit', id, set: { icon: options.icon } })
    if (!ops.length) stop('That folder is already there')
  } else if (command === 'rename') ops.push({ type: 'folder.edit', id: findFolder(list, args[0]).id, set: { name: args[1] ?? stop('Give the new name') } })
  else if (command === 'remove-folder') {
    const folder = findFolder(list, args[0])
    ops.push({ type: 'folder.remove', id: folder.id, to: folder.parent })
  } else stop('Unknown command: ' + command + '\n\n' + help)
  return ops
}

async function send(ops) {
  const op = ops.length === 1 ? ops[0] : { type: 'batch', ops }
  const answer = await request('POST', 'changes', { changes: [{ id: newId(), op }] })
  if (answer.refused.length) stop(answer.refused[0].error)
  const [{ id, what }] = answer.made
  console.log(what + '. To take it back: undo ' + id)
}

async function main() {
  const { values, positionals: [command, ...args] } = parseArgs({ allowPositionals: true, options: {
    ...Object.fromEntries(['name', 'address', 'folder', 'note', 'icon'].map(key => [key, { type: 'string' }])),
    star: { type: 'boolean' }, first: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } })
  if (!command || values.help || command === 'help') return console.log(help)
  if (command === 'history') {
    for (const { id, at, who, what } of (await request('GET', 'history')).history) console.log([id, new Date(at).toISOString(), who, what].join('\t'))
  } else if (command === 'undo') {
    const entry = (await request('GET', 'history')).history.find(({ id }) => String(id) === args[0]) ?? stop('That number is not in the recent history')
    await send([entry.undo ?? stop('That change is too big to take back')])
  } else if (command === 'change') {
    const ops = JSON.parse(readFileSync(args[0] === '-' ? 0 : args[0] ?? stop('Give a file'), 'utf8'))
    await send([ops].flat())
  } else {
    const { list } = await request('GET', 'list')
    if (command === 'get') console.log(JSON.stringify(list, null, 2))
    else if (command === 'list') {
      const lines = app => '  ' + [app.name, app.url, app.id, ...(list.favorites.includes(app.id) ? ['favorite'] : [])].join('\t')
      for (const folder of [undefined, ...list.folders.map(f => f.id)]) {
        const apps = list.apps.filter(app => app.folder === folder)
        if (folder || apps.length) console.log([where(list, folder) || 'Home', ...apps.map(lines)].join('\n'))
      }
    } else await send(plan(list, command, args, values))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.expected || error.code?.startsWith('ERR_PARSE_ARGS') ? error.message : 'Failed: ' + (error.cause?.code ?? error.message))
    process.exitCode = 1
  })
}
