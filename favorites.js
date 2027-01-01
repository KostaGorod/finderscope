const legacyKey = 'my-apps.favorites.v1'
const cacheKey = 'my-apps.favorites.v2'
const resumeKey = 'my-apps.resume'
const pendingKey = cacheKey + '.pending'
const validIds = new Set(apps.map(a => a.id))
const initial = apps.filter(a => a.favorite).sort((a, b) => a.favorite - b.favorite).map(a => a.id)
const importPanel = document.querySelector('#import')
const syncPanel = document.querySelector('#sync')
let persistent = true

function readSaved(key) {
  try {
    return JSON.parse(localStorage.getItem(key))
  } catch {
    return null
  }
}

function save(key, value) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    persistent = false
  }
}

function savedList(key) {
  const ids = readSaved(key)
  return Array.isArray(ids) ? [...new Set(ids.filter(id => validIds.has(id)))] : null
}

function savedChanges() {
  const changes = readSaved(pendingKey)
  if (!Array.isArray(changes)) return new Map()
  return new Map(changes.filter(pair => Array.isArray(pair) && validIds.has(pair[0]) && [true, false, 'first'].includes(pair[1])))
}

let legacy = savedList(legacyKey)
let pending = savedChanges()
let favorites = withChanges(legacy ?? savedList(cacheKey) ?? initial)
let syncing = false
let refreshRequested = false
let extras = []

function withChanges(ids) {
  let result = [...ids]
  for (const [id, change] of pending) {
    if (change === true && result.includes(id)) continue
    result = result.filter(other => other !== id)
    if (change === 'first') result.unshift(id)
    else if (change) result.push(id)
  }
  return result
}

// A change is true to add, false to remove, or 'first' to move to the front.
function queueFavorite(id, change) {
  pending.delete(id)
  pending.set(id, change)
  save(pendingKey, [...pending])
  favorites = withChanges(favorites)
}

function toggleFavorite(id) {
  queueFavorite(id, !favorites.includes(id))
  syncFavorites()
}

function changeFavorite(id, change) {
  const shown = favorites
  queueFavorite(id, change)
  const next = favorites
  favorites = shown
  showFavorites(next)
  syncFavorites()
}

function showFavorites(ids) {
  if (ids.join() === favorites.join()) return
  favorites = ids
  if (editing || input.value.trim() || location.hash) {
    for (const button of view.querySelectorAll('[data-favorite]'))
      button.setAttribute('aria-pressed', ids.includes(button.dataset.favorite))
    return
  }
  const focused = document.activeElement
  const previous = focused.closest('.favorites a')?.href
  const onEdit = focused.closest('.bar button')
  render()
  if (previous || onEdit) {
    const link = Array.from(view.querySelectorAll('.favorites a')).find(a => a.href === previous)
    const target = link || view.querySelector('.bar button')
    target?.focus({ preventScroll: true })
  }
}

function syncStatus(message, state = '', action, onClick) {
  if (syncPanel.className === state && syncPanel.querySelector('span')?.textContent === message &&
      syncPanel.querySelector('button')?.textContent === action) return
  syncPanel.className = state
  const label = el('span', message)
  if (state === 'synced') label.className = 'sr-only'
  syncPanel.replaceChildren(label)
  if (action) {
    const button = el('button', action)
    button.onclick = onClick
    syncPanel.append(button)
  }
}

function offerImport(ids) {
  extras = ids
  const names = ids.map(id => {
    const app = byId.get(id)
    return app.title + ' (' + app.path.join(' › ') + ')'
  })
  const choices = el('div')
  const add = el('button', ids.length === 1 ? 'Add favorite' : 'Add favorites')
  const keep = el('button', 'Keep account list')
  add.onclick = () => decideImport(true)
  keep.onclick = () => decideImport(false)
  choices.append(add, keep)
  importPanel.hidden = false
  importPanel.replaceChildren(el('strong', 'Add favorites from this device?'), el('span', names.join(', ')), choices)
}

function decideImport(add) {
  if (add) {
    const next = new Set(favorites)
    for (const id of extras) {
      pending.set(id, true)
      next.add(id)
    }
    save(pendingKey, [...pending])
    showFavorites([...next])
  }
  legacy = null
  extras = []
  importPanel.hidden = true
  save(legacyKey, null)
  syncFavorites()
}

class SessionExpired extends Error {}
class AccessDenied extends Error {}

let renewed = false

function restoreView() {
  try {
    const state = JSON.parse(sessionStorage.getItem(resumeKey))
    sessionStorage.removeItem(resumeKey)
    if (!state || Date.now() - state.time > 600000) return
    renewed = true
    editing = state.editing
    input.value = state.query
    if (location.hash !== state.hash) history.replaceState(null, '', location.pathname + state.hash)
    requestAnimationFrame(() => {
      window.scrollTo(0, state.scroll)
      if (state.star) Array.from(view.querySelectorAll('[data-favorite]'))
        .find(button => button.dataset.favorite === state.star)?.focus({ preventScroll: true })
    })
  } catch {}
}

function resumeAccess(automatic) {
  if (pending.size && !persistent) {
    if (!automatic) window.open(location.href, '_blank', 'noopener,noreferrer')
    return false
  }
  if (automatic && (renewed || document.hidden)) return false
  try {
    sessionStorage.setItem(resumeKey, JSON.stringify({
      time: Date.now(), editing, query: input.value, hash: location.hash,
      scroll: scrollY, star: document.activeElement.dataset.favorite
    }))
  } catch {
    if (automatic) return false
  }
  renewed = true
  location.reload()
  return true
}

async function api(options) {
  const response = await fetch('/api/favorites', {
    cache: 'no-store', credentials: 'same-origin', redirect: 'manual', signal: AbortSignal.timeout(10000), ...options
  })
  if (response.type === 'opaqueredirect' || response.status === 401) throw new SessionExpired()
  if (response.status === 403) throw new AccessDenied()
  return response
}

function retrySync() {
  syncStatus('Retrying…', 'saving')
  syncFavorites()
}

async function syncFavorites() {
  if (syncing) {
    refreshRequested = true
    return
  }
  syncing = true
  if (pending.size && !syncPanel.classList.contains('waiting'))
    syncStatus('Saving favorites…', 'saving')
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      refreshRequested = false
      const response = await api()
      if (!response.ok) throw Error('Read failed')
      const remote = await response.json()
      if (remote.version !== catalogVersion) {
        syncStatus('The app list has changed', 'waiting', 'Reload', () => resumeAccess(false))
        return
      }
      const seed = !remote.revision && legacy !== null
      const ids = withChanges(seed ? legacy : remote.ids)
      if (seed || pending.size) {
        const batch = new Map(pending)
        const result = await api({
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: remote.revision, ids, version: catalogVersion })
        })
        if (result.status === 409 || result.status === 412) continue
        if (!result.ok) throw Error('Save failed')
        for (const [id, value] of batch) {
          if (pending.get(id) === value) pending.delete(id)
        }
        save(pendingKey, pending.size ? [...pending] : null)
      }
      save(cacheKey, ids)
      if (pending.size || refreshRequested) continue
      showFavorites(ids)
      const missing = seed ? [] : legacy?.filter(id => !ids.includes(id)) || []
      if (missing.length) {
        if (missing.join() !== extras.join()) offerImport(missing)
      } else {
        legacy = null
        extras = []
        importPanel.hidden = true
        save(legacyKey, null)
      }
      renewed = false
      syncStatus('Favorites synced', 'synced')
      return
    }
    throw Error('Busy')
  } catch (error) {
    const localOnly = pending.size && !persistent
    if (error instanceof SessionExpired) {
      if (resumeAccess(true)) return
      const message = localOnly ? 'Keep this tab open. Resume access, then return here.'
        : pending.size ? 'Saved here. Resume with Cloudflare Access.' : 'Resume with Cloudflare Access.'
      syncStatus(message, 'waiting', 'Resume', () => resumeAccess(false))
    } else if (error instanceof AccessDenied) {
      const status = localOnly ? 'Keep this tab open. ' : pending.size ? 'Saved here. ' : ''
      syncStatus(status + 'Access denied. Check your Google account.', 'waiting', 'Check access', retrySync)
    } else {
      const message = localOnly ? 'Unsaved changes. Keep this tab open.'
        : pending.size ? 'Saved here · Waiting to sync' : 'Unable to check favorites'
      syncStatus(message, 'waiting', 'Retry', retrySync)
    }
  } finally {
    syncing = false
  }
}

function startFavorites() {
  syncStatus('Checking favorites…', 'checking')
  syncFavorites()
  window.addEventListener('online', syncFavorites)
  window.addEventListener('focus', syncFavorites)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncFavorites()
  })
  window.addEventListener('storage', event => {
    if (event.key === legacyKey && !event.newValue) legacy = null
    if (event.key === pendingKey || event.key === legacyKey) {
      pending = savedChanges()
      syncFavorites()
    }
  })
  setInterval(() => {
    if (!document.hidden && navigator.onLine) syncFavorites()
  }, 30000)
}
