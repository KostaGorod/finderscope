export async function discover(cloudflare, accountId, account, sources, baseline) {
  if (accountId !== account) throw Error('Wrong account')
  const get = async (endpoint, query = {}) => {
    const path = endpoint.startsWith('/zones') ? endpoint : '/accounts/' + account + endpoint
    const r = await cloudflare.request({ method: 'GET', path, query })
    if (!r.success || !r.result) throw Error('Failed inventory: ' + endpoint)
    if (r.result_info?.total_count > r.result.length || r.result_info?.total_pages > 1 || r.result_info?.cursor)
      throw Error('Incomplete inventory: ' + endpoint)
    return r.result
  }
  sources.pages = (await get('/pages/projects')).flatMap(p => p.domains.map(host => p.name + ' ' + host))
  sources.workers = (await get('/workers/scripts')).map(w => w.id)
  sources.domains = (await get('/workers/domains')).map(d => d.service + ' ' + d.hostname)
  sources.d1 = (await get('/d1/database')).map(d => d.name)
  sources.r2 = (await get('/r2/buckets')).buckets.map(b => b.name)
  const access = []
  for (let page = 1; ; page++) {
    const r = await cloudflare.request({ method: 'GET', path: '/accounts/' + account + '/access/apps', query: { page, per_page: 100 } })
    if (!r.success || !r.result) throw Error('Failed inventory: /access/apps')
    access.push(...r.result)
    if (r.result.length < 100 || access.length >= (r.result_info?.total_count ?? Infinity)) break
    if (page >= 20) throw Error('Incomplete inventory: /access/apps')
  }
  sources.access = access.filter(a => a.type === 'self_hosted').map(a => a.domain)
  sources.tunnels = []
  for (const t of await get('/cfd_tunnel', { is_deleted: false })) {
    const ingress = (await get('/cfd_tunnel/' + t.id + '/configurations')).config?.ingress || []
    for (const i of ingress) if (i.hostname) sources.tunnels.push(t.name + ' ' + i.hostname.toLowerCase() + (i.path || ''))
  }
  sources.dns = []
  sources.routes = []
  for (const z of await get('/zones', { per_page: 50, 'account.id': account })) {
    for (const d of await get('/zones/' + z.id + '/dns_records', { per_page: 500 })) {
      if (['A', 'AAAA', 'CNAME'].includes(d.type)) sources.dns.push(d.name)
    }
    for (const r of await get('/zones/' + z.id + '/workers/routes')) sources.routes.push(r.pattern + ' ' + r.script)
  }
  const delta = {}
  for (const [key, items] of Object.entries(sources)) {
    sources[key] = [...new Set(items)].sort()
    const prior = baseline?.[key] || []
    const added = sources[key].filter(v => !prior.includes(v))
    const removed = prior.filter(v => !sources[key].includes(v))
    if (added.length || removed.length) delta[key] = { added, removed }
  }
  return baseline ? delta : sources
}
