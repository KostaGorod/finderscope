import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { build, buildTag, publish } from './publish.mjs'
import { validate } from './validate.mjs'

export function client(config, token, send = fetch) {
  const base = '/accounts/' + config.account
  return { async request({ method, path, query, body }) {
    const url = new URL('https://api.cloudflare.com/client/v4' + path)
    if (url.pathname !== '/client/v4' + path ||
        !(path.startsWith(base + '/') || path === '/zones' || path.startsWith('/zones/')))
      throw Error('Unexpected request path')
    if (method !== 'GET') {
      if (!(method === 'PUT' && path === base + '/workers/scripts/' + config.directory.worker && body instanceof FormData))
        throw Error('Unexpected write')
    }
    url.search = new URLSearchParams(query)
    const headers = { Authorization: 'Bearer ' + token }
    const r = await send(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(30000) })
    if (!r.ok) throw Error('Cloudflare HTTP ' + r.status)
    return r.json()
  } }
}

export async function deploy(api, config, catalog, apply, send = publish) {
  const source = build(config, catalog)
  const tag = buildTag(config, source)
  const before = await send(api, config, source, tag, false)
  if (!apply) return { apps: catalog.apps.length, tag, pending: before.pending }
  if (before.pending) await send(api, config, source, tag, true)
  const after = await send(api, config, source, tag, false)
  if (after.pending !== false || after.tag !== tag) throw Error('Worker verification failed')
  return { apps: catalog.apps.length, tag, pending: false }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length && args[0] !== '--dry-run')) {
    console.error('Usage: node deploy.mjs [--dry-run]')
    process.exit(2)
  }
  const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
  const config = read('config.json')
  const catalog = read('catalog.json')
  const token = process.env.CLOUDFLARE_API_TOKEN
  const errors = validate(config, catalog)
  if (!token) errors.push('Set CLOUDFLARE_API_TOKEN')
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exit(1)
  }
  console.log(JSON.stringify(await deploy(client(config, token), config, catalog, !args.length)))
}
