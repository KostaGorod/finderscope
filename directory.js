const symbols = {
  next: 'M9 6l6 6-6 6',
  file: 'M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6M9 16h4',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
  card: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM2 9h20M6 15h4',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  diagram: 'M9 3h6v5H9zM2 16h6v5H2zM16 16h6v5h-6zM12 8v4M5 16v-4h14v4',
  graph: 'M3 3v17h18M7 14l4-5 4 3 6-7',
  terminal: 'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',
  branch: 'M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M8 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0M20 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0M6 7v10M18 7q0 6-6 6t-6 4',
  store: 'M3 10l2-6h14l2 6q-3 4-6 0-3 4-6 0-3 4-6 0ZM5 12v8h14v-8M10 20v-5h4v5',
  shield: 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5ZM9 12l2 2 4-5',
  admin: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  chat: 'M3 4h18v13H9l-6 4ZM7 9h10M7 13h6',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  draw: 'M3 17 17 3l4 4L7 21H3ZM14 6l4 4M12 21h9',
  receipt: 'M5 2l3 2 4-2 4 2 3-2v20l-3-2-4 2-4-2-3 2ZM9 9h6M9 14h4',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 15v2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  close: 'M6 6l12 12M18 6 6 18',
  out: 'M6 18 18 6M7 6h11v11',
  star: 'M12 2l3.1 6.5 7.1 1-5.1 5 1.2 7L12 18l-6.3 3.5 1.2-7-5.1-5 7.1-1Z',
  scope: 'M2.8 19.1L12 9.9L16.2 14.1L7 23.3ZM1 13.1L7.4 6.7L9.5 8.8L3.1 15.2ZM4.6 13.8L6.3 15.6M8.1 10.3L9.9 12M20 1.5q.5 2.5 3 3-2.5.5-3 3-.5-2.5-3-3 2.5-.5 3-3Z',
  copy: 'M9 9h11v12H9zM15 9V3H4v12h5',
  share: 'M12 15V3M7 8l5-5 5 5M5 12v9h14v-9',
  first: 'M5 3h14M12 21V8M6 14l6-6 6 6',
  folder: 'M2 7V6a2 2 0 0 1 2-2h5l2.5 3H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
  edit: 'M11 3H5v18h14v-8 M9 15l1-4 9-9 3 3-9 9Z M16 5l3 3',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  server: 'M3 4h18v6H3zM3 14h18v6H3zM7 7h1M7 17h1',
  code: 'M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 3l-4 18',
  cloud: 'M6 19a5 5 0 0 1-1-9.9A7 7 0 0 1 18.6 10 4.5 4.5 0 0 1 18 19Z'
}
function serviceIcon({ title, path, icon }) {
  if (icon) return icon
  if (/signoz|grafana/i.test(title)) return 'graph'
  if (/pdf/i.test(title)) return 'file'
  if (/paperless/i.test(title)) return 'archive'
  if (/excalidraw|design|draft/i.test(title)) return 'draw'
  if (/argo|tailscale/i.test(title)) return 'diagram'
  if (/store|shop/i.test(title)) return 'store'
  if (/admin|dashboard/i.test(title)) return 'admin'
  if (/zero trust|vault/i.test(title)) return 'shield'
  if (/chat/i.test(title)) return 'chat'
  if (/invoice|billing/i.test(title)) return 'receipt'
  if (/speedtest|uptime/i.test(title)) return 'clock'
  if (/terminal|ssh/i.test(title)) return 'terminal'
  if (/git|code/i.test(title)) return 'branch'
  return folderIcons[path[0]]
}

const feedback = document.querySelector('#feedback')
const view = document.querySelector('#view')
const nav = document.querySelector('nav')
const input = document.querySelector('input')
const clear = document.querySelector('#clear')
const toolbar = document.querySelector('#toolbar')
const editor = document.querySelector('#editor')
const byId = new Map(apps.map(app => [app.id, app]))
let editing = false

function el(tag, text, className) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function icon(name, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  for (const [k, v] of Object.entries({
    viewBox: '0 0 24 24', 'aria-hidden': 'true', class: className,
    fill: 'none',
    stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
  })) svg.setAttribute(k, v)
  path.setAttribute('d', symbols[name] || symbols.cloud)
  svg.append(path)
  return svg
}

function count(n) {
  return n + (n === 1 ? ' app' : ' apps')
}

function heading(title, detail, action) {
  const bar = el('div', '', 'bar')
  bar.append(el('h2', title))
  if (action) {
    const button = el('button', detail)
    button.onclick = action
    bar.append(button)
  } else if (detail) bar.append(el('span', detail))
  view.append(bar)
}

function empty(title, hint) {
  const box = el('div', '', 'empty')
  box.append(icon('scope'), el('strong', title), el('p', hint))
  view.append(box)
  return box
}

function item(app, tile = false, fullPath = false) {
  const { id, path, title, info, tail } = app
  const a = el('a')
  a.href = app.url
  a.dataset.app = id
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  const external = el('span', 'Opens in a new tab', 'sr-only')
  const short = path.at(-1) === 'Simulators' ? path.at(-2) : path.at(-1)
  const detail = fullPath ? path.join(' › ') : tile ? short : info
  const description = [detail, tail && 'Tailscale'].filter(Boolean).join(' · ')
  const text = el('span')
  const glyph = icon(serviceIcon(app), 'icon')
  const arrow = icon('out', 'out')
  const label = el('strong', title)
  const hint = el('small', description, tail ? 'network' : '')
  if (tile) {
    text.append(glyph, arrow)
    a.append(text, label, hint, external)
    return a
  }
  text.append(label)
  if (description) text.append(hint)
  const row = el('div', '', 'row')
  const star = el('button')
  if (editing) {
    star.className = 'toggle'
    star.append(glyph, text)
  } else {
    a.append(glyph, text, arrow, external)
    row.append(a)
  }
  star.append(icon('star', 'star'))
  star.dataset.favorite = id
  star.setAttribute('aria-label', 'Favorite ' + title + ' in ' + path.join(', '))
  star.setAttribute('aria-pressed', favorites.includes(id))
  star.onclick = () => {
    toggleFavorite(id)
    star.setAttribute('aria-pressed', favorites.includes(id))
    star.classList.toggle('starred', favorites.includes(id))
  }
  row.append(star)
  return row
}

function list(items, fullPath) {
  const rows = el('div', '', 'list')
  for (const app of items.sort((a, b) => a.title.localeCompare(b.title) || a.path.join().localeCompare(b.path.join())))
    rows.append(item(app, false, fullPath))
  view.append(rows)
}

function route(path) {
  return '#' + path.map(encodeURIComponent).join('/')
}

function openFolder(path) {
  history.pushState({ depth: (history.state?.depth || 0) + 1 }, '', route(path))
  reset()
}

function ascend(path, levels = 1) {
  const depth = history.state?.depth || 0
  if (levels <= depth) {
    history.go(-levels)
  } else {
    history.replaceState({ depth: 0 }, '', route(path.slice(0, -levels)))
    reset()
  }
}

function render() {
  editor.hidden = !editing
  const q = input.value.trim().toLowerCase()
  clear.hidden = !input.value
  nav.replaceChildren()
  view.replaceChildren()
  if (editing || q) {
    const matches = apps.filter(a => {
      const terms = [a.title, a.search, ...a.path].join(' ').toLowerCase()
      return q.split(/\s+/).every(word => terms.includes(word))
    })
    feedback.textContent = matches.length ? count(matches.length) + ' found' : 'No apps found. Try a name or folder.'
    if (!editing) heading('Search results', count(matches.length))
    if (!matches.length) {
      const box = empty('Nothing in sight', 'No apps match. Try a name or folder.')
      const retry = el('button', 'Reset search', 'reset-search')
      retry.onclick = () => clear.click()
      box.append(retry)
    }
    list(matches, true)
    return
  }
  feedback.textContent = ''
  let path = []
  try {
    path = location.hash.slice(1).split('/').filter(Boolean).map(decodeURIComponent)
  } catch {}
  const inside = apps.filter(a => path.every((part, i) => part === a.path[i]))
  if (!inside.length && path.length) {
    history.replaceState(null, '', '#')
    reset()
    return
  }
  if (!path.length) {
    heading('Favorites', 'Edit', () => {
      editing = true
      render()
      input.focus()
    })
    const grid = el('div', '', 'grid favorites')
    for (const id of favorites) grid.append(item(byId.get(id), true))
    if (favorites.length) view.append(grid)
    else empty('No favorites yet', 'Tap Edit to star the apps you use most.')
  } else {
    for (const [i, title] of ['Home', ...path.slice(0, -1)].entries()) {
      const link = el('a', title)
      link.href = route(path.slice(0, i))
      link.onclick = event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        ascend(path, path.length - i)
      }
      nav.append(link, el('span', '›'))
    }
    nav.append(el('span', path.at(-1)))
    heading(path.at(-1), 'Back', () => ascend(path))
  }
  const groups = new Map()
  for (const app of inside) {
    const name = app.path[path.length]
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(app)
  }
  const direct = groups.get(undefined)
  groups.delete(undefined)
  if (groups.size) {
    if (!path.length) heading('Folders', count(apps.length))
    const folders = el('div', '', 'folders')
    const order = [...Object.keys(folderIcons), 'Production', 'Staging', 'Development', 'Design', 'Repositories']
    const rank = name => order.includes(name) ? order.indexOf(name) : Infinity
    for (const [name, children] of [...groups].sort(([a], [b]) => rank(a) - rank(b))) {
      const button = el('button')
      button.setAttribute('aria-label', name + ', ' + count(children.length))
      button.append(icon(!path.length && folderIcons[name] || 'folder', 'folder'), el('strong', name), el('small', String(children.length)), icon('next', 'next'))
      button.onclick = () => openFolder([...path, name])
      folders.append(button)
    }
    view.append(folders)
  }
  if (direct) {
    if (groups.size) heading('Apps')
    list(direct, false)
  }
}

const depth = () => location.hash.slice(1).split('/').filter(Boolean).length
let level = depth()

// Folders come into focus from the side you moved toward.
function arrive() {
  const from = Math.sign(depth() - level) * 14
  level = depth()
  if (from && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    view.animate([{ opacity: 0, filter: 'blur(3px)', translate: from + 'px 0' }, { opacity: 1, filter: 'blur(0)', translate: '0 0' }],
      { duration: 240, easing: 'cubic-bezier(.16, 1, .3, 1)' })
}

function reset() {
  input.value = ''
  editing = false
  input.blur()
  render()
  arrive()
  window.scrollTo(0, 0)
  const title = view.querySelector('h2')
  if (title) {
    title.tabIndex = -1
    title.focus({ preventScroll: true })
  }
}

const search = document.querySelector('#search')
const pinned = () => [toolbar, search].find(part => getComputedStyle(part).position === 'sticky')

function revealFocus() {
  const active = document.activeElement
  if (!view.contains(active) || !active.matches(':focus-visible')) return
  const box = active.getBoundingClientRect()
  const top = Math.max(0, pinned()?.getBoundingClientRect().bottom ?? 0) + 6
  if (box.top < top) window.scrollBy(0, box.top - top)
  else if (box.bottom > innerHeight - 6) window.scrollBy(0, box.bottom - innerHeight + 6)
}

function doneEditing() {
  reset()
  view.querySelector('.bar button')?.focus({ preventScroll: true })
}

editor.querySelector('button').onclick = doneEditing
view.addEventListener('focusin', revealFocus)
new ResizeObserver(() => {
  const bar = pinned()
  const offset = bar ? bar.offsetHeight + (parseFloat(getComputedStyle(bar).top) || 0) : 0
  document.documentElement.style.scrollPaddingTop = offset + 8 + 'px'
  revealFocus()
}).observe(toolbar)
window.addEventListener('scroll', () =>
  search.classList.toggle('scrolled', pinned() === search && scrollY > search.parentElement.offsetTop + 60), { passive: true })

const menu = document.querySelector('#menu')
let hold
let armed = false

function openMenu(link, point) {
  const app = byId.get(link.dataset.app)
  const starred = favorites.includes(app.id)
  const here = !input.value.trim() && location.hash === (app.path.length ? route(app.path) : '')
  const head = el('div', '', 'about')
  head.append(el('strong', app.title), el('small', new URL(app.url).hostname))
  const open = el('a')
  open.href = app.url
  open.target = '_blank'
  open.rel = 'noopener noreferrer'
  open.append(icon('out'), el('span', 'Open'))
  open.onclick = () => menu.close()
  const action = (symbol, text, run) => {
    const button = el('button')
    button.append(icon(symbol), el('span', text))
    button.onclick = () => run(button)
    return button
  }
  const then = run => () => {
    menu.close()
    run()
  }
  const items = [open, action('copy', 'Copy link', async button => {
    let text = 'Link copied'
    try {
      await navigator.clipboard.writeText(app.url)
    } catch {
      text = 'Could not copy'
    }
    button.querySelector('span').textContent = feedback.textContent = text
    setTimeout(() => button.isConnected && menu.close(), 800)
  })]
  if (navigator.share)
    items.push(action('share', 'Share', then(() => navigator.share({ title: app.title, url: app.url }).catch(() => {}))))
  items.push(action('star', starred ? 'Remove from favorites' : 'Add to favorites', then(() => changeFavorite(app.id, !starred))))
  if (starred && favorites[0] !== app.id) items.push(action('first', 'Move to first', then(() => changeFavorite(app.id, 'first'))))
  if (!here) items.push(action('folder', 'Go to ' + app.path.at(-1), then(() => openFolder(app.path))))
  menu.setAttribute('aria-label', 'Actions for ' + app.title)
  menu.replaceChildren(head, ...items)
  armed = false
  menu.showModal()
  const box = link.getBoundingClientRect()
  const [width, height] = [menu.offsetWidth, menu.offsetHeight]
  const top = point ? point.y : box.bottom + 8 + height < innerHeight ? box.bottom + 8 : box.top - height - 8
  menu.style.left = Math.max(10, Math.min(point ? point.x : box.left, innerWidth - width - 10)) + 'px'
  menu.style.top = Math.max(10, Math.min(top, innerHeight - height - 10)) + 'px'
}

const release = () => clearTimeout(hold?.timer)
view.addEventListener('pointerdown', event => {
  release()
  hold = null
  const link = event.target.closest('a[data-app]')
  if (!link || event.pointerType === 'mouse' || !event.isPrimary) return
  hold = { x: event.clientX, y: event.clientY, timer: setTimeout(() => {
    if (menu.open || !link.isConnected) return
    navigator.vibrate?.(10)
    openMenu(link)
  }, 450) }
})
view.addEventListener('pointermove', event => {
  if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) release()
})
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, release)
view.addEventListener('contextmenu', event => {
  const link = event.target.closest('a[data-app]')
  if (!link) return
  event.preventDefault()
  release()
  // Long presses and the keyboard open it beside the app, a mouse opens it at the pointer.
  if (!menu.open) openMenu(link, event.pointerType === 'mouse' && event.button === 2 ? { x: event.clientX, y: event.clientY } : null)
})
// Lifting the finger after a hold must not open the app or close the menu.
view.addEventListener('click', event => {
  if (menu.open) event.preventDefault()
}, true)
menu.addEventListener('pointerdown', () => { armed = true })
menu.addEventListener('click', event => {
  if (armed && event.target === menu) menu.close()
})
window.addEventListener('resize', () => menu.close())

document.querySelector('h1 img').src = document.querySelector('link[rel=icon]').href
document.querySelector('#private').prepend(icon('lock'))
input.before(icon('search'))
clear.append(icon('close'))
clear.onclick = () => {
  input.value = ''
  render()
  input.focus()
}
input.oninput = render
history.scrollRestoration = 'manual'
window.addEventListener('popstate', reset)
window.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || menu.open) return
  if (editing && !input.value) doneEditing()
  else clear.click()
})
restoreView()
render()
startFavorites()
