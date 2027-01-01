import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { favoritesApi } from './favorites.mjs'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const hash = (data, format) => createHash('sha256').update(data).digest(format)

export function entries(catalog) {
  return catalog.apps.map(({ url, name, label, id = url, tags, folder, favorite, icon }) => {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.username || u.password) throw Error('Check the URL for ' + name)
    const path = (folder || tags[0]).split('/')
    if (path.some(p => !p.trim())) throw Error('Empty folder for ' + name)
    const [title, ...info] = name.split(' · ')
    return { id, url, path, title: label || title, info: label ? '' : info.join(' · '),
      search: [name, ...tags, u.hostname].join(' '), tail: tags.includes('Tailscale'), favorite, icon }
  })
}

async function serve(request, env, ctx, host, owner, page, headers, catalog, defaults, version) {
  const url = new URL(request.url)
  const error = (status, text) => new Response(text, { status, headers: { 'Cache-Control': 'no-store' } })
  if (url.hostname !== host || !ctx.access) return error(403, 'Access required')
  try {
    const identity = await ctx.access.getIdentity()
    if (identity?.email !== owner) return error(403, 'Access required')
  } catch {
    return error(503, 'Unable to verify your sign-in. Try again.')
  }
  if (url.pathname === '/api/favorites') {
    try {
      return await favoritesApi(request, env.FAVORITES, owner, catalog, defaults, version)
    } catch {
      return error(503, 'Favorites unavailable')
    }
  }
  if (url.pathname !== '/') return error(404, 'Not found')
  if (!['GET', 'HEAD'].includes(request.method)) return error(405, 'Method not allowed')
  return new Response(request.method === 'HEAD' ? null : page, { headers })
}

// The demo passes its own script and style. The real page uses neither.
export function render(config, catalog, demo) {
  const apps = entries(catalog)
  const ids = apps.map(a => a.id)
  const defaults = apps.filter(a => a.favorite).sort((a, b) => a.favorite - b.favorite).map(a => a.id)
  const version = hash(JSON.stringify([ids, defaults]), 'hex').slice(0, 24)
  const data = JSON.stringify(apps).replaceAll('<', '\\u003c')
  const script = (demo ? demo.before + '\nconst apps = savedApps(' + data + ')\n' : 'const apps = ' + data + '\n') +
    'const folderIcons = ' + JSON.stringify(config.folders ?? {}).replaceAll('<', '\\u003c') + '\n' + 'const catalogVersion = ' + JSON.stringify(version) + '\n' +
    read('favorites.js') + '\n' + read('directory.js') + (demo ? '\n' + demo.after : '')
  const style = read('directory.css').replace('HEADING_FONT', () => read('heading-font.txt').replace(/\s/g, '')) + (demo?.style ?? '')
  const page = read('directory.html').replace('/* style */', () => style).replace('/* script */', () => script)
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
      "connect-src 'self'; img-src data:; font-src data:; script-src 'sha256-" + hash(script, 'base64') + "'; style-src 'sha256-" + hash(style, 'base64') + "'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow'
  }
  return { page, headers, ids, defaults, version }
}

export function build(config, catalog) {
  const { page, headers, ids, defaults, version } = render(config, catalog)
  const args = [config.directory.host, config.owner, page, headers, ids, defaults, version]
    .map(a => JSON.stringify(a)).join(',')
  return favoritesApi.toString() + '\n' + serve.toString() + '\nexport default { fetch(request, env, ctx) { return serve(request,env,ctx,' + args + ') } }'
}

export async function publish(cloudflare, config, source, tag, apply) {
  const { worker, host, application } = config.directory
  async function request(path, method = 'GET', body) {
    const r = await cloudflare.request({ method, path: '/accounts/' + config.account + path, body })
    if (!r.success || !r.result) throw Error(method + ' failed for ' + path + ' ' + JSON.stringify(r.errors))
    return r.result
  }
  const only = (rules, type) => rules?.length === 1 && Object.keys(rules[0]).join() === type
  const app = await request('/access/apps/' + application)
  const policy = app.policies?.[0]
  if (app.domain !== host || app.type !== 'self_hosted' || app.allowed_idps?.length !== 1 ||
      app.allowed_idps[0] !== config.idp || app.policies?.length !== 1 || policy.id !== config.policy ||
      !policy.reusable || policy.decision !== 'allow' || app.options_preflight_bypass ||
      !only(policy.include, 'email') || policy.include[0].email.email !== config.owner ||
      !only(policy.require, 'login_method') || policy.require[0].login_method.id !== config.idp || policy.exclude?.length)
    throw Error('Directory Access policy changed')
  const path = '/workers/scripts/' + worker
  const subdomain = await request(path + '/subdomain')
  const routes = (await request('/workers/domains')).filter(d => d.service === worker)
  if (subdomain.enabled !== false || subdomain.previews_enabled !== false || routes.length !== 1 ||
      routes[0].hostname !== host || !routes[0].enabled || routes[0].environment !== 'production')
    throw Error('Directory routing changed')
  const live = (await request('/workers/scripts')).find(s => s.id === worker)
  if (!live) throw Error('Missing directory Worker')
  const settings = await request(path + '/settings')
  const bindings = settings.bindings || []
  const bound = bindings.length === 1 && bindings[0].type === 'd1' && bindings[0].name === 'FAVORITES'
    && bindings[0].id === config.directory.database
  if (bindings.length && !bound) throw Error('Unexpected directory bindings')
  const pending = !live.tags?.includes(tag) || !bound
  if (!apply || !pending) return { pending, tag, deployed: false }
  const database = await request('/d1/database/' + config.directory.database)
  if (database.uuid !== config.directory.database || database.name !== 'launcher-favorites')
    throw Error('Check the favorites database')
  const form = new FormData()
  form.append('metadata', JSON.stringify({ main_module: 'worker.js', compatibility_date: '2026-10-01',
    bindings: [{ type: 'd1', name: 'FAVORITES', id: database.uuid }], tags: [tag] }))
  form.append('worker.js', new Blob([source], { type: 'application/javascript+module' }), 'worker.js')
  const result = await request(path, 'PUT', form)
  return { deployed: true, tag, version: result.deployment_id }
}

export function buildTag(config, source) {
  return 'catalog-' + hash(source + config.directory.database, 'hex').slice(0, 32)
}
