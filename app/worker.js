// Keeps one list in D1. Anyone can look at it unless it's hidden. Changing it takes the password.
// The page itself is the plain files in public/.
import { apply, describe, empty, undo } from './public/list.js'

const tables = [
  'CREATE TABLE IF NOT EXISTS list (id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL, content TEXT NOT NULL, seen TEXT NOT NULL, hidden INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, who TEXT NOT NULL, what TEXT NOT NULL, undo TEXT)',
  'CREATE TABLE IF NOT EXISTS attempts (at INTEGER NOT NULL, ip TEXT NOT NULL)'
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

const pass = password => hash('finderscope ' + password)

// Wrong guesses are limited per address, so nobody can lock out the owner.
async function checkPassword(password, request, env, db) {
  const ip = request.headers.get('CF-Connecting-IP') ?? ''
  const now = Date.now()
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?').bind(ip, now - minute).first()
  if (n >= 10) refuse(429, 'Too many wrong passwords. Wait a minute')
  if (env.PASSWORD && await pass(password) === await pass(env.PASSWORD)) return
  await db.batch([db.prepare('DELETE FROM attempts WHERE at < ?').bind(now - minute), db.prepare('INSERT INTO attempts VALUES (?, ?)').bind(now, ip)])
  refuse(403, 'That password is not right')
}

// Returns a name for the history when this person may change the list, or null when they may only look.
async function editor(request, env, ctx, db) {
  if (env.OWNER_EMAIL && ctx.access) {
    const identity = await ctx.access.getIdentity()
    if (identity?.email?.toLowerCase() === env.OWNER_EMAIL.toLowerCase()) return 'You'
  }
  const given = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1]
  if (given) {
    await checkPassword(given, request, env, db)
    return request.headers.get('X-Name')?.trim().slice(0, 60) || 'Agent'
  }
  const saved = request.headers.get('Cookie')?.match(new RegExp('(?:^|; )' + cookie + '=([a-f0-9]{64})(?:;|$)'))?.[1]
  return saved && env.PASSWORD && await hash(saved) === await hash(await pass(env.PASSWORD)) ? 'You' : null
}

const current = db => db.prepare('SELECT revision, content, seen, hidden FROM list WHERE id = 1').first()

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
    const written = await db.batch([...log.map(([what, back]) => db.prepare('INSERT INTO history (at, who, what, undo) VALUES (?, ?, ?, ?)').bind(Date.now(), who, what, back)),
      db.prepare('DELETE FROM history WHERE id <= (SELECT MAX(id) FROM history) - 200')])
    return { revision, list, refused, made: log.map(([what], i) => ({ id: written[i].meta.last_row_id, what })) }
  }
  refuse(503, 'The list is busy. Try again')
}

async function api(request, env, ctx, url) {
  const db = env.DB
  const route = request.method + ' ' + url.pathname
  if (!(env.OWNER_EMAIL && ctx.access) && !(env.PASSWORD?.length >= shortest)) refuse(503, `Set the PASSWORD secret to at least ${shortest} characters`)
  await prepare(db)
  const who = await editor(request, env, ctx, db)
  // Browsers say where a request came from. Another site must not act with the owner's cookie.
  if (request.method !== 'GET' && !request.headers.has('Authorization') && request.headers.get('Origin') !== url.origin) refuse(403, 'Wrong origin')
  if (route === 'POST /api/unlock') {
    const { password } = await body(request)
    if (typeof password !== 'string') refuse(400, 'Enter the password')
    await checkPassword(password, request, env, db)
    return json({}, 200, { 'Set-Cookie': `${cookie}=${await pass(password)}; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict` })
  }
  if (route === 'POST /api/lock') return json({}, 200, { 'Set-Cookie': `${cookie}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` })
  if (route === 'GET /api/list') {
    const row = await current(db)
    if (!who && row.hidden) refuse(401, 'This page is hidden')
    const same = url.searchParams.get('since') === String(row.revision)
    return json({ revision: row.revision, edit: Boolean(who), hidden: Boolean(row.hidden), ...(same ? {} : { list: JSON.parse(row.content) }) })
  }
  if (!who) refuse(401, 'Enter the password to change this page')
  if (route === 'POST /api/changes') {
    const answer = await change(db, who, (await body(request)).changes)
    return json({ ...answer, edit: true, hidden: Boolean((await current(db)).hidden) })
  }
  if (route === 'GET /api/history')
    return json({ history: (await db.prepare('SELECT id, at, who, what, undo FROM history ORDER BY id DESC LIMIT 50').all()).results.map(row => ({ ...row, undo: row.undo && JSON.parse(row.undo) })) })
  if (route === 'POST /api/hidden') {
    const { hidden } = await body(request)
    if (typeof hidden !== 'boolean') refuse(400, 'Say true or false')
    await db.prepare('UPDATE list SET hidden = ? WHERE id = 1').bind(Number(hidden)).run()
    return json({ hidden })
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
