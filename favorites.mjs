export async function favoritesApi(request, db, owner, catalog, defaults, version) {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
  const fail = status => new Response(null, { status, headers })
  if (request.method === 'GET') {
    const row = await db.prepare('SELECT revision, ids FROM favorites WHERE owner = ?').bind(owner).first()
    const ids = row ? JSON.parse(row.ids).filter(id => catalog.includes(id)) : defaults
    return Response.json({ revision: row?.revision ?? 0, ids, version }, { headers })
  }
  if (request.method !== 'PUT') return fail(405)
  if (request.headers.get('Origin') !== new URL(request.url).origin) return fail(403)
  if (request.headers.get('Content-Type') !== 'application/json') return fail(415)
  const size = Number(request.headers.get('Content-Length'))
  if (size > 32768) return fail(413)
  if (!request.body) return fail(400)
  const decoder = new TextDecoder()
  let total = 0
  let json = ''
  for await (const chunk of request.body) {
    total += chunk.byteLength
    if (total > 32768) return fail(413)
    json += decoder.decode(chunk, { stream: true })
  }
  let body
  try {
    body = JSON.parse(json + decoder.decode())
  } catch {
    return fail(400)
  }
  if (!body || !Number.isSafeInteger(body.revision) || body.revision < 0 ||
      !Array.isArray(body.ids) || body.ids.length > catalog.length ||
      body.ids.some(id => !catalog.includes(id)) || new Set(body.ids).size !== body.ids.length)
    return fail(400)
  if (body.version !== version) return fail(412)
  const ids = JSON.stringify(body.ids)
  const statement = body.revision === 0
    ? db.prepare('INSERT OR IGNORE INTO favorites (owner, revision, ids) VALUES (?, 1, ?)').bind(owner, ids)
    : db.prepare('UPDATE favorites SET revision = revision + 1, ids = ? WHERE owner = ? AND revision = ?')
      .bind(ids, owner, body.revision)
  const result = await statement.run()
  return fail(result.meta.changes === 1 ? 204 : 409)
}
