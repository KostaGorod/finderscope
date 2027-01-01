import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const fields = ['name', 'url', 'tags', 'folder', 'label', 'favorite', 'id', 'icon']

// Returns one readable message per problem.
export function validate(config, catalog) {
  if (!Array.isArray(catalog?.apps)) return ['"apps" must be a list']
  if (!catalog.apps.length) return ['"apps" is empty']
  const errors = []
  const seen = new Map()
  const text = value => typeof value === 'string' && value.trim() === value && value !== ''
  for (const [i, app] of catalog.apps.entries()) {
    const title = app?.name || 'Entry ' + (i + 1)
    const fail = message => errors.push(title + ': ' + message)
    if (!app || typeof app !== 'object' || Array.isArray(app)) {
      fail('must be an object')
      continue
    }
    const once = (key, value) => {
      if (seen.has(key + value)) fail('same ' + key + ' as ' + seen.get(key + value))
      else seen.set(key + value, title)
    }
    for (const key of Object.keys(app)) if (!fields.includes(key)) fail('unknown field "' + key + '"')
    for (const key of ['folder', 'label', 'id', 'icon']) if (key in app && !text(app[key])) fail(key + ' must be non-empty text')
    if (text(app.folder) && app.folder.split('/').some(part => !part.trim())) fail('folder has an empty part')
    if ('favorite' in app && !(Number.isFinite(app.favorite) && app.favorite > 0)) fail('favorite must be a positive number without quotes')
    if (text(app.name)) once('name and folder', app.name + ' in ' + app.folder)
    else fail('name must be non-empty text without spaces around it')
    if (!Array.isArray(app.tags) || !app.tags.length) fail('needs at least one tag')
    else for (const tag of app.tags)
      if (!config.tags.includes(tag)) fail('unknown tag "' + tag + '". Use one of: ' + config.tags.join(', '))
    const url = text(app.url) ? URL.parse(app.url) : null
    if (url?.protocol !== 'https:') {
      fail('url must be a full https:// address')
      continue
    }
    once('url', url.href)
    if (url.hostname === config.directory.host) fail('is this page itself')
    once('id', app.id ?? app.url)
    if (url.username || url.password || url.hash) fail('url must not contain a login or #fragment')
    for (const key of url.searchParams.keys())
      if (!['project', 'tab'].includes(key)) fail('url must not contain "?' + key + '="')
    if (/^api[.-]/.test(url.hostname) || /^\/api(\/|$)/.test(url.pathname))
      fail('looks like an API. List only pages people open')
  }
  return errors
}

const sources = ['talos', 'argocd', 'tailscale', 'compute', 'sql', 'pages', 'workers', 'domains', 'd1', 'r2',
  'access', 'tunnels', 'dns', 'routes']

export function validateInventory(inventory) {
  const names = Object.keys(inventory ?? {})
  return [...names.filter(name => !sources.includes(name)).map(name => name + ': unknown source'),
    ...sources.filter(name => !Array.isArray(inventory?.[name]) || inventory[name].some(v => typeof v !== 'string'))
      .map(name => name + ': must be a list of text')]
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
  const escape = text => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
  let errors
  try {
    errors = validate(read('example/config.json'), read('example/catalog.json'))
  } catch (error) {
    errors = ['Not valid JSON. ' + error.message]
  }
  for (const error of errors)
    console.log(process.env.GITHUB_ACTIONS ? '::error file=example/catalog.json::' + escape(error) : 'example/catalog.json: ' + error)
  if (errors.length) process.exitCode = 1
  else console.log('example/catalog.json is valid')
}
