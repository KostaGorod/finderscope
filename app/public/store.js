// Keeps the list on this device. When the page has a server, it also sends changes there and fetches others'.
import { apply, check, empty, newId, undo } from './list.js'

const listKey = 'finderscope.list'
const syncKey = 'finderscope.sync'

export class Store extends EventTarget {
  list = empty()
  examples = empty()
  server = false
  // 'owner' can change the list, 'visitor' can only look, '' has to sign in first.
  role = 'owner'
  open = false
  status = 'saved' // or 'synced', 'offline', 'failing'
  problem = ''
  saving = true
  #running = null
  #again = false

  async start() {
    const get = async file => {
      const response = await fetch(file)
      if (!response.ok) throw Error(file)
      return response.json()
    }
    this.server = (await get('site.json').catch(() => ({}))).server === true || localStorage.getItem(syncKey) !== null
    if (!this.server) this.examples = check(await get('examples.json').catch(empty))
    this.reload()
    window.addEventListener('storage', event => {
      if (event.key !== null && event.key !== listKey && event.key !== syncKey) return
      this.reload()
      this.#tell()
    })
    if (!this.server) return
    this.status = 'offline'
    // Show what is saved here at once. Wait for the server only when there is nothing to show.
    const first = this.sync()
    if (!this.#state().base) await first
    for (const type of ['online', 'focus']) window.addEventListener(type, () => this.sync())
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.sync() })
    setInterval(() => { if (!document.hidden) this.sync() }, 20000)
  }

  get waiting() {
    return this.server ? this.#state().pending.length : 0
  }

  #tell() {
    this.dispatchEvent(new Event('change'))
  }

  #read(key) {
    let text = null
    try {
      text = localStorage.getItem(key)
      return text && JSON.parse(text)
    } catch {
      this.#setAside(key, text)
      return null
    }
  }

  // Never lose something this version can't read.
  #setAside(key, text) {
    try {
      if (text) localStorage.setItem(key + '.unreadable', text)
    } catch {}
  }

  #write(key, value) {
    try {
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify(value))
      this.saving = true
    } catch {
      this.saving = false
    }
  }

  // The last list from the server, and the changes it hasn't confirmed yet.
  #state() {
    const state = this.saving ? this.#read(syncKey) : this.memory
    return state && Array.isArray(state.pending) ? state : { revision: null, base: null, role: '', open: false, pending: [] }
  }

  #keep(state) {
    this.memory = state
    this.#write(syncKey, state)
    this.reload()
  }

  reload() {
    if (!this.server) {
      const list = this.saving ? this.#read(listKey) : this.list
      try {
        this.list = list ? check(list) : this.examples
      } catch {
        this.#setAside(listKey, JSON.stringify(list))
        this.list = this.examples
      }
      return
    }
    const { base, pending, role, open } = this.#state()
    this.role = role
    this.open = open
    this.list = pending.reduce((list, { op }) => {
      try {
        return apply(list, op)
      } catch {
        return list
      }
    }, base ?? empty())
  }

  // Makes one change and returns the change that takes it back. Throws a readable message if it can't.
  commit(op) {
    this.reload() // Another tab may have changed the list.
    const back = undo(this.list, op)
    const next = apply(this.list, op)
    if (this.server) {
      const state = this.#state()
      this.#keep({ ...state, pending: [...state.pending, { id: newId(), op }] })
      this.sync()
    } else {
      this.list = next
      this.#write(listKey, next)
    }
    this.#tell()
    return back
  }

  async request(method, path, data) {
    const response = await fetch(path, {
      method, cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(15000),
      ...(data && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    })
    const answer = await response.json().catch(() => null)
    if (response.ok && answer) return answer
    throw Object.assign(Error(answer?.error ?? 'The server did not answer properly'), { status: response.status })
  }

  sync() {
    if (this.#running) {
      this.#again = true
      return this.#running
    }
    return this.#running = this.#exchange().finally(() => {
      this.#running = null
      if (this.#again) {
        this.#again = false
        this.sync()
      }
    })
  }

  async #exchange() {
    const sent = this.#state()
    const batch = sent.pending.slice(0, 100)
    const before = JSON.stringify([this.status, this.problem, this.role, this.open, this.list])
    try {
      const answer = batch.length ? await this.request('POST', 'api/changes', { changes: batch })
        : await this.request('GET', 'api/list' + (sent.base ? '?since=' + sent.revision : ''))
      const now = this.#state()
      const done = new Set(batch.map(({ id }) => id))
      const pending = now.pending.filter(({ id }) => !done.has(id))
      this.#keep({ revision: answer.revision, base: answer.list ? check(answer.list) : now.base, role: answer.role, open: answer.public, pending })
      this.status = 'synced'
      this.problem = answer.refused?.length ? 'One change could not be saved: ' + answer.refused[0].error : ''
      if (pending.length) this.#again = true
    } catch (error) {
      if (error.status === 401) {
        // Signed out here or removed from another device. Keep only changes that were never sent.
        this.#keep({ revision: null, base: null, role: '', open: false, pending: this.#state().pending })
        this.status = 'synced'
        this.problem = ''
        // A public page still shows its list to someone who isn't signed in.
        if (batch.length) await this.#look()
      } else {
        this.status = error.status ? 'failing' : 'offline'
        this.problem = error.status ? error.message : ''
      }
    }
    if (JSON.stringify([this.status, this.problem, this.role, this.open, this.list]) !== before) this.#tell()
  }

  async #look() {
    try {
      const answer = await this.request('GET', 'api/list')
      this.#keep({ ...this.#state(), revision: answer.revision, base: check(answer.list), role: answer.role, open: answer.public })
    } catch {}
  }

  async signIn(password, name) {
    await this.request('POST', 'api/sign-in', { password, name })
    await this.#running
    this.#keep({ ...this.#state(), revision: null, base: null })
    await this.sync()
    this.#tell()
  }

  async signOut() {
    await this.request('POST', 'api/sign-out', {})
    this.#keep({ revision: null, base: null, role: '', open: false, pending: [] })
    await this.sync()
    this.#tell()
  }
}
