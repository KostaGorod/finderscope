// The demo has no server. The list and the stars stay in this browser.
const listKey = 'finderscope-demo.apps'
const starsKey = 'finderscope-demo.stars'
const stored = key => {
  try {
    return JSON.parse(localStorage.getItem(key))
  } catch {
    return null
  }
}
const webAddress = text => {
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : 'https://' + text)
  return ['https:', 'http:'].includes(url?.protocol) && url.hostname ? url.href : null
}

function savedApps(examples) {
  const text = value => typeof value === 'string' && value.trim() !== ''
  const list = stored(listKey)
  if (!Array.isArray(list)) return examples
  return list.filter(app => app && text(app.id) && text(app.title) && text(app.search) && typeof app.info === 'string' &&
    text(app.url) && webAddress(app.url) && Array.isArray(app.path) && app.path.length && app.path.every(text))
}

// Stands in for /api/favorites, so the page runs the same sync code as the real one.
window.fetch = async (path, options = {}) => {
  const saved = stored(starsKey) ?? { revision: 0, ids: initial }
  const ids = saved.ids.filter(id => byId.has(id))
  if (options.method !== 'PUT') return Response.json({ revision: saved.revision, ids, version: catalogVersion })
  const body = JSON.parse(options.body)
  if (body.revision !== saved.revision) return new Response(null, { status: 409 })
  try {
    localStorage.setItem(starsKey, JSON.stringify({ revision: saved.revision + 1, ids: body.ids }))
  } catch {
    return new Response(null, { status: 507 })
  }
  return new Response(null, { status: 204 })
}
