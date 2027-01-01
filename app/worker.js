// Keeps one list in D1 and lets devices and agents sync with it. The page itself is the plain files in public/.
import { apply, describe, empty, undo } from './public/list.js'

const tables = [
  'CREATE TABLE IF NOT EXISTS list (id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL, content TEXT NOT NULL, seen TEXT NOT NULL, public INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS keys (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, used INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL, undo TEXT)',
  'CREATE TABLE IF NOT EXISTS attempts (at INTEGER NOT NULL)'
]
const cookie = '__Host-finderscope'
const minute = 60000
const shortest = 12
const ready = new WeakSet()

class Refused extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const refuse = (status, message) => { throw new Refused(status, message) }
const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } })
const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('')
const hash = async text => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
const secret = () => hex(crypto.getRandomValues(new Uint8Array(32)))

async function prepare(db) {
  if (ready.has(db)) return
  await db.batch([...tables.map(sql => db.prepare(sql)),
    db.prepare('INSERT OR IGNORE INTO list VALUES (1, 0, ?, ?, 0)').bind(JSON.stringify(empty()), '[]')])
  ready.add(db)
}

async function body(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) refuse(415, 'Send JSON')
  const text = await request.text()
  if (text.length > 1_500_000) refuse(413, 'That is too much at once')
  try {
    return JSON.parse(text) ?? {}
  } catch {
    refuse(400, 'That is not valid JSON')
  }
}

const label = value => typeof value === 'string' && value.trim() ? value.trim().slice(0, 60) : refuse(400, 'Enter a name')

// Who is asking: the owner on a signed-in device, an agent with a key, or a visitor.
async function identify(request, env, ctx, db) {
  if (env.OWNER_EMAIL && ctx.access) {
    const identity = await ctx.access.getIdentity()
    if (identity?.email?.toLowerCase() === env.OWNER_EMAIL.toLowerCase()) return { role: 'owner', name: 'You' }
  }
  const bearer = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1]
  const session = request.headers.get('Cookie')?.match(new RegExp('(?:^|; )' + cookie + '=([a-f0-9]{64})(?:;|$)'))?.[1]
  const token = bearer ?? session
  const row = token && await db.prepare('SELECT id, kind, name, used FROM keys WHERE hash = ? AND kind = ?').bind(await hash(token), bearer ? 'agent' : 'device').first()
  if (bearer && !row) refuse(401, 'That key does not work. It may have been removed')
  if (!row) return { role: 'visitor' }
  if (Date.now() - row.used > 60 * minute) await db.prepare('UPDATE keys SET used = ? WHERE id = ?').bind(Date.now(), row.id).run()
  return { role: row.kind === 'agent' ? 'agent' : 'owner', name: row.name, id: row.id }
}

const current = db => db.prepare('SELECT revision, content, seen, public FROM list WHERE id = 1').first()

async function change(db, who, changes) {
  if (!Array.isArray(changes) || !changes.length || changes.length > 500 || changes.some(c => typeof c?.id !== 'string' || !c.id || c.id.length > 64 || !c.op))
    refuse(400, 'Send changes as [{ "id": "...", "op": { ... } }]')
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await current(db)
    let list = JSON.parse(row.content)
    // A device that lost the reply sends the same changes again. Make each one only once.
    const seen = JSON.parse(row.seen)
    const refused = []
    const log = []
    for (const { id, op } of changes) {
      if (seen.includes(id)) continue
      try {
        const next = apply(list, op)
        const back = JSON.stringify(undo(list, op))
        log.push([describe(list, op).slice(0, 200), back.length < 200_000 ? back : null])
        list = next
      } catch (error) {
        refused.push({ id, error: error.message })
      }
      seen.push(id)
    }
    if (!log.length) return { revision: row.revision, list, refused, made: [] }
    const revision = row.revision + 1
    const saved = await db.prepare('UPDATE list SET revision = ?, content = ?, seen = ? WHERE id = 1 AND revision = ?')
      .bind(revision, JSON.stringify(list), JSON.stringify(seen.slice(-500)), row.revision).run()
    if (!saved.meta.changes) continue
    const written = await db.batch([...log.map(([what, back]) => db.prepare('INSERT INTO history (at, who, what, undo) VALUES (?, ?, ?, ?)').bind(Date.now(), who.name, what, back)),
      db.prepare('DELETE FROM history WHERE id <= (SELECT MAX(id) FROM history) - 200')])
    return { revision, list, refused, made: log.map(([what], i) => ({ id: written[i].meta.last_row_id, what })) }
  }
  refuse(503, 'The list is busy. Try again')
}

async function signIn(request, env, db) {
  const { password, name } = await body(request)
  if (typeof password !== 'string') refuse(400, 'Enter the password')
  const now = Date.now()
  await db.prepare('DELETE FROM attempts WHERE at < ?').bind(now - minute).run()
  if ((await db.prepare('SELECT COUNT(*) AS n FROM attempts').first()).n >= 10) refuse(429, 'Too many attempts. Wait a minute')
  await db.prepare('INSERT INTO attempts VALUES (?)').bind(now).run()
  if (await hash(password) !== await hash(env.OWNER_PASSWORD)) refuse(403, 'That password is not right')
  const token = secret()
  await db.batch([db.prepare('DELETE FROM attempts'), db.prepare("INSERT INTO keys VALUES (?, 'device', ?, ?, ?, ?)")
    .bind(secret().slice(0, 16), label(name), await hash(token), now, now)])
  return json({}, 200, { 'Set-Cookie': `${cookie}=${token}; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict` })
}

async function api(request, env, ctx, url) {
  const db = env.DB
  const route = request.method + ' ' + url.pathname
  const byAccess = Boolean(env.OWNER_EMAIL && ctx.access)
  if (!byAccess && !(env.OWNER_PASSWORD?.length >= shortest)) refuse(503, `Set the OWNER_PASSWORD secret to at least ${shortest} characters`)
  await prepare(db)
  const who = await identify(request, env, ctx, db)
  // Browsers say where a request came from. Another site must not act with the owner's cookie.
  if (request.method !== 'GET' && !request.headers.has('Authorization') && request.headers.get('Origin') !== url.origin) refuse(403, 'Wrong origin')
  if (route === 'POST /api/sign-in') {
    if (byAccess) refuse(400, 'Sign in with Cloudflare Access')
    return signIn(request, env, db)
  }
  if (route === 'GET /api/list') {
    const row = await current(db)
    if (who.role === 'visitor' && !row.public) refuse(401, 'Sign in to see this page')
    const same = url.searchParams.get('since') === String(row.revision)
    return json({ revision: row.revision, role: who.role, public: Boolean(row.public), ...(same ? {} : { list: JSON.parse(row.content) }) })
  }
  if (who.role === 'visitor') refuse(401, 'Sign in first')
  if (route === 'POST /api/changes') {
    const row = await change(db, who, (await body(request)).changes)
    return json({ ...row, role: who.role, public: Boolean((await current(db)).public) })
  }
  if (route === 'GET /api/history')
    return json({ history: (await db.prepare('SELECT id, at, who, what, undo FROM history ORDER BY id DESC LIMIT 50').all()).results.map(row => ({ ...row, undo: row.undo && JSON.parse(row.undo) })) })
  if (who.role !== 'owner') refuse(403, 'Only the owner can do that')
  if (route === 'GET /api/keys')
    return json({ keys: (await db.prepare('SELECT id, kind, name, created, used FROM keys ORDER BY used DESC').all()).results.map(key => ({ ...key, here: key.id === who.id })) })
  if (route === 'POST /api/keys') {
    const name = label((await body(request)).name)
    const key = 'fs_' + secret()
    await db.prepare("INSERT INTO keys VALUES (?, 'agent', ?, ?, ?, 0)").bind(secret().slice(0, 16), name, await hash(key), Date.now()).run()
    return json({ key, name }, 201)
  }
  if (request.method === 'DELETE' && /^\/api\/keys\/[a-f0-9]{16}$/.test(url.pathname)) {
    await db.prepare('DELETE FROM keys WHERE id = ?').bind(url.pathname.slice(-16)).run()
    return json({})
  }
  if (route === 'POST /api/sign-out') {
    if (who.id) await db.prepare('DELETE FROM keys WHERE id = ?').bind(who.id).run()
    return json({}, 200, { 'Set-Cookie': `${cookie}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` })
  }
  if (route === 'POST /api/sharing') {
    const open = (await body(request)).public
    if (typeof open !== 'boolean') refuse(400, 'Say true or false')
    await db.prepare('UPDATE list SET public = ? WHERE id = 1').bind(Number(open)).run()
    return json({ public: open })
  }
  refuse(404, 'There is nothing here')
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (url.pathname === '/site.json') return json({ server: true })
    try {
      if (url.pathname.startsWith('/api/')) return await api(request, env, ctx, url)
      return env.ASSETS.fetch(request)
    } catch (error) {
      if (error instanceof Refused) return json({ error: error.message }, error.status)
      console.error(error)
      return json({ error: 'Something went wrong. Try again' }, 500)
    }
  }
}
