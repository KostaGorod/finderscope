import { check, empty, inside, newId, pathOf, webAddress } from './list.js'
import { Store } from './store.js'
import { choices, icon } from './icons.js'

const hintKey = 'finderscope.hint'
const $ = selector => document.querySelector(selector)
const [view, nav, input, menu, form, toast, notice] =
  ['#view', 'nav', 'input', '#menu', '#form', '#toast', '#notice'].map(selector => $(selector))

const store = new Store()
let list = empty()
let mode = ''        // '', 'favorites' or 'folders' while arranging
let previewing = false // the owner is looking at what visitors see
let visitor = false  // this person can't change the list

// Builds an element: h('a.row', { href }, child, 'text')
function h(name, props, ...children) {
  const [tag, ...classes] = name.split('.')
  const node = document.createElement(tag)
  if (classes.length) node.className = classes.join(' ')
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key in node) node[key] = value
    else node.setAttribute(key, value)
  }
  node.append(...children.filter(child => child != null && child !== false))
  return node
}
const button = (name, symbol, text, onclick) => h('button' + name, { type: 'button', onclick }, symbol && icon(symbol), text && h('span', null, text))
const iconButton = (symbol, label, onclick, name = '') => h('button.plain' + name, { type: 'button', onclick, 'aria-label': label, title: label }, icon(symbol))
const count = n => n + (n === 1 ? ' app' : ' apps')
const byName = (a, b) => a.name.localeCompare(b.name)
const appOf = id => list.apps.find(app => app.id === id)
const folderOf = id => list.folders.find(folder => folder.id === id)
const current = () => {
  const id = decodeURIComponent(location.hash.slice(1))
  return folderOf(id) ? id : undefined
}
const symbolOf = app => app.icon ?? folderOf(app.folder)?.icon ?? 'globe'

// ── Saving ──

// Makes one change, shows it and offers to take it back. Returns what went wrong, if anything.
function commit(op, message) {
  let back
  try {
    back = store.commit(op)
  } catch (error) {
    return error.message
  }
  if (message) say(message, () => commit(back) ?? say('Undone'))
}

const attempt = (op, message) => {
  const problem = commit(op, message)
  if (problem) {
    refresh()
    say(problem)
  }
}

let fading
function say(message, back) {
  clearTimeout(fading)
  toast.replaceChildren(h('span', null, message), ...(back ? [button('', null, 'Undo', () => {
    hush()
    back()
  })] : []))
  toast.classList.add('shown')
  fading = setTimeout(hush, back ? 8000 : 3000)
}
function hush() {
  clearTimeout(fading)
  toast.classList.remove('shown')
  toast.replaceChildren()
}

// ── Drawing ──

const appLink = (app, ...children) => h('a', { href: app.url, target: '_blank', rel: 'noopener noreferrer', 'data-app': app.id }, ...children,
  h('span.sr-only', null, 'Opens in a new tab'))

function tile(app) {
  return appLink(app, h('span.top', null, icon(symbolOf(app), 'icon'), icon('out', 'out')),
    h('strong', null, app.name), h('small', null, folderOf(app.folder)?.name ?? new URL(app.url).hostname))
}

function row(app, where) {
  const starred = list.favorites.includes(app.id)
  const detail = where ? pathOf(list, app.folder).map(f => f.name).join(' › ') || 'Home' : app.note
  return h('div.row', null,
    appLink(app, icon(symbolOf(app), 'icon'), h('span.text', null, h('strong', null, app.name), detail && h('small', null, detail)), icon('out', 'out')),
    !visitor && h('button.star' + (starred ? '.on' : ''), {
      type: 'button', 'aria-label': 'Favorite ' + app.name, 'aria-pressed': String(starred),
      onclick: () => {
        attempt({ type: starred ? 'unstar' : 'star', id: app.id })
        const again = [...view.querySelectorAll('.row')].find(r => r.querySelector('a').dataset.app === app.id)?.querySelector('.star')
        again?.focus({ preventScroll: true })
        if (!starred) again?.classList.add('pop')
      }
    }, icon('star')))
}

function heading(title, ...actions) {
  view.append(h('div.bar', null, h('h2', null, title), ...actions))
}
const textButton = (text, onclick, label) => h('button.text', { type: 'button', onclick, 'aria-label': label ?? text }, text)
const blank = (title, hint, ...actions) => h('div.empty', null, icon('scope'), h('strong', null, title), h('p', null, hint), ...actions)
const appList = (apps, where) => h('div.list', null, ...apps.toSorted(byName).map(app => row(app, where)))

function render() {
  const query = input.value.trim().toLowerCase()
  const here = current()
  visitor = previewing || store.role !== 'owner'
  if (query || visitor) mode = ''
  drawActions()
  nav.replaceChildren()
  view.replaceChildren()
  drawStatus()
  $('#search').hidden = !store.role
  if (!store.role) return view.append(blank(store.status === 'synced' ? 'This page is private' : 'Can’t reach the server',
    store.status === 'synced' ? 'Sign in with the owner’s password to see it.' : store.problem || 'Check your connection. It will try again by itself.',
    store.status === 'synced' && button('.solid', 'key', 'Sign in', signIn)))
  if (query) return drawResults(query)
  const folders = list.folders.filter(folder => folder.parent === here)
  const apps = list.apps.filter(app => app.folder === here)

  if (here) {
    const path = pathOf(list, here)
    for (const [id, name] of [['', 'Home'], ...path.slice(0, -1).map(f => [f.id, f.name])])
      nav.append(h('a', { href: '#' + encodeURIComponent(id) }, name), h('span', { 'aria-hidden': 'true' }, '›'))
    nav.append(h('span', { 'aria-current': 'page' }, path.at(-1).name))
    heading(path.at(-1).name, !visitor && iconButton('more', 'Actions for ' + path.at(-1).name, event => openMenu(folderMenu(folderOf(here)), event.currentTarget), '.dots'))
  } else if (!list.apps.length && !list.folders.length) {
    view.append(blank('Nothing here yet', visitor ? 'The owner hasn’t added any apps.' : 'Add the first app you want to find again.',
      !visitor && button('.solid', 'plus', 'Add app', () => appForm())))
    return
  } else if (list.favorites.length || !visitor) {
    const arranging = mode === 'favorites'
    heading('Favorites', !visitor && list.favorites.length > 1 && textButton(arranging ? 'Done' : 'Arrange', () => arrange('favorites'), arranging ? 'Done' : 'Arrange favorites'))
    const favorites = list.favorites.map(appOf)
    if (arranging) view.append(sorter(favorites, symbolOf, (id, before) => ({ type: 'star', id, before }),
      app => iconButton('close', 'Remove ' + app.name + ' from favorites', () => attempt({ type: 'unstar', id: app.id }, app.name + ' removed from favorites'))))
    else if (favorites.length) view.append(h('div.grid', null, ...favorites.map(tile)))
    else view.append(blank('No favorites yet', 'Tap the star next to an app to keep it here.'))
  }

  if (folders.length) {
    const arranging = mode === 'folders'
    heading('Folders', visitor ? !here && h('span', null, count(list.apps.length)) : textButton(arranging ? 'Done' : 'Edit', () => arrange('folders'), arranging ? 'Done' : 'Edit folders'))
    if (arranging) view.append(sorter(folders, folder => folder.icon ?? 'folder', (id, before) => ({ type: 'folder.move', id, before }),
      folder => iconButton('edit', 'Edit ' + folder.name, () => folderForm(folder))),
    button('.add', 'plus', 'New folder', () => folderForm(null, here)))
    else view.append(h('div.folders', null, ...folders.map(folder => {
      const inner = inside(list, folder.id)
      const size = list.apps.filter(app => inner.has(app.folder)).length
      return h('a', { href: '#' + encodeURIComponent(folder.id), 'data-folder': folder.id, 'aria-label': folder.name + ', ' + count(size) },
        icon(folder.icon ?? 'folder', 'folder'), h('strong', null, folder.name), h('small', null, String(size)), icon('next', 'next'))
    })))
  }
  if (apps.length) {
    if (folders.length || !here) heading('Apps')
    view.append(appList(apps))
  } else if (here && !folders.length)
    view.append(blank('This folder is empty', visitor ? 'There’s nothing to open here.' : 'Add an app, or move one here.',
      !visitor && button('.solid', 'plus', 'Add app', () => appForm(null, here))))
}

function drawResults(query) {
  const words = query.split(/\s+/)
  const found = list.apps.filter(app => {
    const text = [app.name, app.note, new URL(app.url).hostname, ...pathOf(list, app.folder).map(f => f.name)].join(' ').toLowerCase()
    return words.every(word => text.includes(word))
  })
  heading('Search results', h('span', { role: 'status' }, count(found.length)))
  if (found.length) view.append(appList(found, true))
  else view.append(blank('Nothing in sight', 'No apps match. Try a name or folder.', button('.quiet', null, 'Clear search', clearSearch)))
}

function drawActions() {
  $('#actions').replaceChildren(...(previewing ? [button('.quiet', 'eye', 'Stop preview', () => preview(false))]
    : visitor ? [store.role && iconButton('key', 'Owner sign-in', signIn)].filter(Boolean)
    : [iconButton('plus', 'Add app', () => appForm(null, current()), '.accent'), iconButton('more', 'Menu', event => openMenu(mainMenu(), event.currentTarget), '.dots')]))
}

function preview(on) {
  previewing = on
  notice.hidden = true
  render()
  say(on ? 'This is what a visitor sees. They can’t change anything.' : 'You can edit again')
}

function arrange(what) {
  mode = mode === what ? '' : what
  render()
  const again = view.querySelector(`[aria-label="${mode ? 'Done' : what === 'folders' ? 'Edit folders' : 'Arrange favorites'}"]`)
  again?.focus({ preventScroll: true })
}

function clearSearch() {
  input.value = ''
  render()
  input.focus()
}

// ── Arranging: drag the handle, or focus it and press the arrow keys ──

function sorter(items, symbol, move, action) {
  const box = h('div.sorter')
  const save = (id, focus) => {
    const rows = [...box.children]
    const before = rows[rows.findIndex(r => r.dataset.id === id) + 1]?.dataset.id
    attempt(move(id, before))
    if (focus) [...view.querySelectorAll('.sorter > *')].find(r => r.dataset.id === id)?.querySelector('.grip').focus()
  }
  for (const item of items) {
    const grip = h('button.plain.grip', { type: 'button', 'aria-label': 'Move ' + item.name, title: 'Drag, or use the arrow keys' }, icon('grip'))
    const line = h('div', { 'data-id': item.id }, grip, icon(symbol(item), 'icon'), h('strong', null, item.name), action(item))
    grip.onkeydown = event => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]
      if (!step) return
      event.preventDefault()
      const other = step < 0 ? line.previousElementSibling : line.nextElementSibling
      if (!other) return
      if (step < 0) other.before(line)
      else other.after(line)
      save(item.id, true)
    }
    grip.onpointerdown = event => {
      if (event.button) return
      event.preventDefault()
      grip.setPointerCapture(event.pointerId)
      line.classList.add('moving')
      let start = event.clientY + scrollY
      let moved = false
      grip.onpointermove = ({ clientY }) => {
        if (clientY < 70) scrollBy(0, -10)
        else if (clientY > innerHeight - 50) scrollBy(0, 10)
        const y = clientY + scrollY
        // Only the neighbors move in the page, so the finger never loses the dragged row.
        for (let other; ;) {
          const offset = y - start
          if (offset > 0 && (other = line.nextElementSibling) && offset > other.offsetHeight / 2) {
            start += other.offsetHeight
            line.before(other)
          } else if (offset < 0 && (other = line.previousElementSibling) && -offset > other.offsetHeight / 2) {
            start -= other.offsetHeight
            line.after(other)
          } else break
          moved = true
        }
        line.style.translate = '0 ' + (y - start) + 'px'
      }
      const stop = () => {
        grip.onpointermove = grip.onpointerup = grip.onpointercancel = null
        line.classList.remove('moving')
        line.style.translate = ''
        if (moved) save(item.id)
      }
      grip.onpointerup = grip.onpointercancel = stop
    }
    box.append(line)
  }
  return box
}

// ── Menus ──

const mainMenu = () => ({
  title: 'Finderscope', detail: store.server ? { synced: 'Synced', offline: 'Offline', failing: 'Not syncing' }[store.status] : 'Saved on this device',
  items: [
    ['folder', 'New folder', () => folderForm(null, current())],
    ['download', 'Export list', exportList],
    ['upload', 'Import list', importList],
    ['eye', 'Preview as a visitor', () => preview(true)],
    store.server && ['clock', 'Recent changes', showHistory],
    store.server && ['people', 'Sharing and devices', showSharing],
    list.apps.length || list.folders.length ? ['trash', 'Start with an empty list', () => attempt({ type: 'replace', list: empty() }, 'List emptied')] : null,
    store.examples.apps.length ? ['star', 'Bring back examples', () => attempt({ type: 'replace', list: store.examples }, 'Examples are back')] : null,
    ['code', 'Get the code', 'https://github.com/KostaGorod/finderscope']
  ]
})

function appMenu(app) {
  const starred = list.favorites.includes(app.id)
  return {
    title: app.name, detail: new URL(app.url).hostname,
    items: [
      ['out', 'Open', app.url],
      ['copy', 'Copy link', () => navigator.clipboard.writeText(app.url).then(() => say('Link copied'), () => say('Could not copy the link'))],
      navigator.share && ['share', 'Share', () => navigator.share({ title: app.name, url: app.url }).catch(() => {})],
      !visitor && ['star', starred ? 'Remove from favorites' : 'Add to favorites',
        () => attempt({ type: starred ? 'unstar' : 'star', id: app.id }, app.name + (starred ? ' removed from favorites' : ' added to favorites'))],
      !visitor && starred && list.favorites[0] !== app.id && ['first', 'Move to first', () => attempt({ type: 'star', id: app.id, before: list.favorites[0] }, app.name + ' is now first')],
      app.folder && app.folder !== current() && ['folder', 'Go to ' + folderOf(app.folder).name, () => go(app.folder)],
      !visitor && ['edit', 'Edit', () => appForm(app)],
      !visitor && ['trash', 'Remove', () => attempt({ type: 'app.remove', id: app.id }, app.name + ' removed')]
    ]
  }
}

const folderMenu = folder => ({
  title: folder.name, detail: 'Folder',
  items: [
    folder.id !== current() && ['next', 'Open', () => go(folder.id)],
    ['plus', 'Add app here', () => appForm(null, folder.id)],
    ['folder', 'New folder inside', () => folderForm(null, folder.id)],
    ['edit', 'Rename or change icon', () => folderForm(folder)],
    ['trash', 'Remove', () => removeFolder(folder)]
  ]
})

// Opens at `place`: a point for the mouse, or the element it belongs to.
function openMenu({ title, detail, items }, place) {
  menu.setAttribute('aria-label', 'Actions for ' + title)
  menu.replaceChildren(h('div.about', null, h('strong', null, title), h('small', null, detail)), ...items.filter(Boolean).map(([symbol, text, run]) =>
    typeof run === 'string'
      ? h('a', { href: run, target: '_blank', rel: 'noopener noreferrer', onclick: () => menu.close() }, icon(symbol), h('span', null, text))
      : button('', symbol, text, () => {
        menu.close()
        run()
      })))
  armed = false
  menu.showModal()
  const box = place instanceof Element ? place.getBoundingClientRect() : null
  const { offsetWidth: width, offsetHeight: height } = menu
  const top = !box ? place.y : box.bottom + 8 + height < innerHeight ? box.bottom + 8 : box.top - height - 8
  const left = !box ? place.x : box.left + width > innerWidth - 10 ? box.right - width : box.left
  menu.style.left = Math.max(10, Math.min(left, innerWidth - width - 10)) + 'px'
  menu.style.top = Math.max(10, Math.min(top, innerHeight - height - 10)) + 'px'
}

let armed = false
let hold
const release = () => clearTimeout(hold?.timer)
const target = event => event.target.closest('[data-app], [data-folder]')
function openFor(link, place = link) {
  if (link.dataset.app) openMenu(appMenu(appOf(link.dataset.app)), place)
  else if (!visitor) openMenu(folderMenu(folderOf(link.dataset.folder)), place)
}
view.addEventListener('pointerdown', event => {
  release()
  const link = target(event)
  hold = link && event.pointerType !== 'mouse' && event.isPrimary && { x: event.clientX, y: event.clientY, timer: setTimeout(() => {
    if (menu.open || !link.isConnected) return
    navigator.vibrate?.(10)
    openFor(link)
  }, 450) }
})
view.addEventListener('pointermove', event => {
  if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) release()
})
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, release)
view.addEventListener('contextmenu', event => {
  const link = target(event)
  if (!link || (visitor && link.dataset.folder)) return
  event.preventDefault()
  release()
  if (!menu.open) openFor(link, event.pointerType === 'mouse' && event.button === 2 ? { x: event.clientX, y: event.clientY } : link)
})
// Lifting the finger after a hold must not open the app or close the menu.
view.addEventListener('click', event => { if (menu.open) event.preventDefault() }, true)
menu.addEventListener('pointerdown', () => { armed = true })
menu.addEventListener('click', event => { if (armed && event.target === menu) menu.close() })
window.addEventListener('resize', () => menu.close())

// ── Forms ──

// `submit` returns what went wrong, or nothing when it worked.
function openForm(title, fields, action, submit) {
  const problem = h('p.problem', { role: 'alert' })
  const body = h('form', { noValidate: true, onsubmit: async event => {
    event.preventDefault()
    let wrong
    try {
      wrong = submit()
      if (wrong instanceof Promise) wrong = await wrong
    } catch (error) {
      wrong = error.status ? error.message : 'Can’t reach the server. Check your connection.'
    }
    if (wrong) return void (problem.textContent = wrong)
    form.close()
    if (stale) refresh()
  } }, h('h2', { id: 'form-title' }, title), ...fields, problem,
  h('div.choices', null, button('.quiet', null, 'Cancel', () => form.close()), h('button.solid', { type: 'submit' }, action)))
  form.setAttribute('aria-labelledby', 'form-title')
  form.replaceChildren(body)
  form.showModal()
}
const labelled = (text, field) => {
  field.setAttribute('aria-label', text)
  return h('label', null, h('span', null, text), field)
}
const textField = (value, props) => h('input', { type: 'text', autocomplete: 'off', value: value ?? '', ...props })

function folderSelect(value, top, skip = new Set()) {
  const options = [new Option(top, '')]
  const walk = (parent, depth) => {
    for (const folder of list.folders) {
      if (folder.parent !== parent || skip.has(folder.id)) continue
      options.push(new Option('\u2003'.repeat(depth) + folder.name, folder.id))
      walk(folder.id, depth + 1)
    }
  }
  walk(undefined, 0)
  const select = h('select', null, ...options)
  select.value = value ?? ''
  return select
}

function iconPicker(value, automatic) {
  const box = h('fieldset.icons', null, h('legend', null, 'Icon'), h('div', null, ...['', ...choices].map(name =>
    h('label', { title: name || automatic }, h('input', { type: 'radio', name: 'icon', value: name, checked: name === (value ?? ''), 'aria-label': name || automatic }),
      name ? icon(name) : h('span', null, 'Auto')))))
  return { box, get value() { return box.querySelector(':checked').value || null } }
}

function appForm(app, folder = app?.folder) {
  const name = textField(app?.name, { maxLength: 80 })
  const url = textField(app?.url, { inputMode: 'url', placeholder: 'example.com', autocapitalize: 'none', spellcheck: false })
  const note = textField(app?.note, { maxLength: 200, placeholder: 'Optional' })
  const where = folderSelect(folder, 'Home screen')
  where.append(new Option('New folder…', '+'))
  const fresh = textField('', { maxLength: 80, 'aria-label': 'New folder name', placeholder: 'New folder name', hidden: true })
  where.onchange = () => {
    fresh.hidden = where.value !== '+'
    if (!fresh.hidden) fresh.focus()
  }
  const picker = iconPicker(app?.icon, 'Same as its folder')
  openForm(app ? 'Edit app' : 'Add an app', [labelled('Web address', url), labelled('Name', name), labelled('Folder', where), fresh, labelled('Note', note), picker.box],
    app ? 'Save' : 'Add', () => {
      const address = webAddress(url.value)
      if (!address) return url.focus(), 'Enter a web address, such as example.com'
      const ops = []
      let place = where.value || null
      if (place === '+') {
        if (!fresh.value.trim()) return fresh.focus(), 'Name the new folder'
        place = newId()
        ops.push({ type: 'folder.add', folder: { id: place, name: fresh.value.trim() } })
      }
      const set = { name: name.value.trim() || new URL(address).hostname.replace(/^www\./, ''), url: address, note: note.value.trim(), folder: place, icon: picker.value }
      ops.push(app ? { type: 'app.edit', id: app.id, set } : { type: 'app.add', app: { id: newId(), ...set } })
      return commit(ops.length > 1 ? { type: 'batch', ops } : ops[0], set.name + (app ? ' saved' : ' added'))
    })
}

function folderForm(folder, parent = folder?.parent) {
  const name = textField(folder?.name, { maxLength: 80 })
  const where = folderSelect(parent, 'Home screen', folder ? inside(list, folder.id) : undefined)
  const picker = iconPicker(folder?.icon, 'Plain folder')
  openForm(folder ? 'Edit folder' : 'New folder', [labelled('Name', name), labelled('Inside', where), picker.box], folder ? 'Save' : 'Create', () => {
    const set = { name: name.value.trim(), parent: where.value || null, icon: picker.value }
    if (!set.name) return name.focus(), 'Enter a name'
    return commit(folder ? { type: 'folder.edit', id: folder.id, set } : { type: 'folder.add', folder: { id: newId(), ...set } },
      set.name + (folder ? ' saved' : ' created'))
  })
}

function removeFolder(folder) {
  const gone = inside(list, folder.id)
  const size = list.apps.filter(app => gone.has(app.folder)).length
  const finish = op => {
    const problem = commit(op, folder.name + ' removed')
    if (!problem && !current() && location.hash) go(folder.parent)
    return problem
  }
  if (!size && gone.size === 1) return void finish({ type: 'folder.remove', id: folder.id, to: folder.parent })
  const where = folderSelect(folder.parent, 'Home screen', gone)
  const all = h('input', { type: 'checkbox' })
  all.onchange = () => { where.disabled = all.checked }
  openForm('Remove ' + folder.name + '?', [labelled('Move what’s inside to', where), h('label.check', null, all, h('span', null, 'Remove everything inside too (' + count(size) + ')'))],
    'Remove', () => finish(all.checked ? { type: 'folder.clear', id: folder.id } : { type: 'folder.remove', id: folder.id, to: where.value || undefined }))
}

// ── Sync, sharing and agents ──

function drawStatus() {
  const waiting = store.waiting
  const text = !store.saving ? 'This browser isn’t saving changes. Export your list before you close the page.'
    : store.problem ? store.problem
    : store.server && store.role && store.status === 'offline' ? (waiting ? (waiting === 1 ? '1 change' : waiting + ' changes') + ' saved here. Will sync when you’re back online.' : 'Offline. Showing the last saved list.') : ''
  const line = $('#status')
  if (line.textContent !== text) line.textContent = text
  line.hidden = !text
}

const device = () => {
  const has = (pairs, other) => pairs.find(([pattern]) => pattern.test(navigator.userAgent))?.[1] ?? other
  return has([[/Edg\//, 'Edge'], [/Firefox\//, 'Firefox'], [/Chrome\/|CriOS/, 'Chrome'], [/Safari\//, 'Safari']], 'Browser') + ' on ' +
    has([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Mac OS/, 'Mac'], [/Windows/, 'Windows'], [/Linux/, 'Linux']], 'this device')
}
const ago = time => {
  if (!time) return 'never used'
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const minutes = Math.round((time - Date.now()) / 60000)
  return minutes > -1 ? 'just now' : minutes > -60 ? format.format(minutes, 'minute') : minutes > -1440 ? format.format(Math.round(minutes / 60), 'hour') : format.format(Math.round(minutes / 1440), 'day')
}

function signIn() {
  const password = h('input', { type: 'password', autocomplete: 'current-password' })
  const name = textField(device(), { maxLength: 60 })
  openForm('Sign in', [labelled('Owner’s password', password), labelled('Name for this device', name)], 'Sign in', async () => {
    if (!password.value) return password.focus(), 'Enter the password'
    await store.signIn(password.value, name.value.trim() || device())
  })
}

// A window with a list in it. `fill` returns what to show and runs again after each change.
async function openPanel(title, fill) {
  const body = h('div.panel')
  const problem = h('p.problem', { role: 'alert' })
  const draw = async () => {
    try {
      const content = await fill(draw)
      problem.textContent = ''
      body.replaceChildren(...content.filter(Boolean))
    } catch (error) {
      problem.textContent = error.status ? error.message : 'Can’t reach the server. Check your connection.'
    }
  }
  form.setAttribute('aria-labelledby', 'form-title')
  form.replaceChildren(h('div.sheet', null, h('div.bar', null, h('h2', { id: 'form-title' }, title), iconButton('close', 'Close', () => form.close())), body, problem))
  form.showModal()
  await draw()
}
const entry = (title, detail, action) => h('div.entry', null, h('div', null, h('strong', null, title), h('small', null, detail)), action)

const showHistory = () => openPanel('Recent changes', async draw => {
  const { history } = await store.request('GET', 'api/history')
  return history.length ? history.map(({ what, who, at, undo }) => entry(what, who + ', ' + ago(at), undo && textButton('Undo', async () => {
    const wrong = commit(undo)
    if (wrong) say(wrong)
    await store.sync()
    await draw()
  }, 'Undo: ' + what))) : [h('p', null, 'Nothing has changed yet.')]
})

const showSharing = () => openPanel('Sharing and devices', async draw => {
  const { keys } = await store.request('GET', 'api/keys')
  const open = h('input', { type: 'checkbox', checked: store.open })
  open.onchange = async () => {
    try {
      await store.request('POST', 'api/sharing', { public: open.checked })
      await store.sync()
    } catch (error) {
      open.checked = !open.checked
      say(error.message)
    }
  }
  const rows = kind => keys.filter(key => key.kind === kind).map(key => entry(key.name + (key.here ? ' (this one)' : ''), (key.used ? 'Last used ' : '') + ago(key.used),
    !key.here && textButton('Remove', async () => {
      await store.request('DELETE', 'api/keys/' + key.id).catch(error => say(error.message))
      await draw()
    }, 'Remove ' + key.name)))
  const agents = rows('agent')
  const devices = rows('device')
  const name = textField('', { maxLength: 60, placeholder: 'Agent name', 'aria-label': 'Agent name' })
  return [
    h('label.check', null, open, h('span', null, 'Anyone with the link can look at this page')),
    h('small', null, 'Only you and your agents can change it.'),
    h('h3', null, 'Agents'), ...agents,
    h('form.inline', { onsubmit: async event => {
      event.preventDefault()
      try {
        showKey(await store.request('POST', 'api/keys', { name: name.value }))
      } catch (error) {
        say(error.message)
      }
    } }, name, h('button.quiet', { type: 'submit' }, 'Add agent')),
    devices.length && h('h3', null, 'Your devices'), ...devices,
    devices.length && button('.quiet.leave', null, 'Sign out here', async () => {
      if (store.waiting && !confirm('Some changes haven’t synced yet and will be lost. Sign out anyway?')) return
      try {
        await store.signOut()
        form.close()
      } catch (error) {
        say(error.message)
      }
    })
  ]
})

function showKey({ key, name }) {
  const text = 'FINDERSCOPE_URL=' + location.origin + '\nFINDERSCOPE_KEY=' + key
  openKey(name, text)
}
function openKey(name, text) {
  form.replaceChildren(h('div.sheet', null, h('h2', { id: 'form-title' }, 'Key for ' + name),
    h('p', null, 'Give these two lines to your agent. The key is shown only once.'), h('pre', { tabIndex: 0 }, text),
    h('div.choices', null, button('.quiet', null, 'Done', () => {
      form.close()
      showSharing()
    }), button('.solid', 'copy', 'Copy', () => navigator.clipboard.writeText(text).then(() => say('Copied'), () => say('Could not copy it'))))))
}

// ── Files ──

function exportList() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(list, null, 2) + '\n'], { type: 'application/json' }))
  h('a', { href: url, download: 'finderscope-' + new Date().toISOString().slice(0, 10) + '.json' }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

function importList() {
  const file = h('input', { type: 'file', accept: '.json,application/json' })
  file.onchange = async () => {
    try {
      const next = check(JSON.parse(await file.files[0].text()))
      attempt({ type: 'replace', list: next }, count(next.apps.length) + ' imported')
    } catch (error) {
      say(error instanceof SyntaxError ? 'That file is not a Finderscope list' : error.message)
    }
  }
  file.click()
}

// ── Moving around ──

function go(id) {
  const next = '#' + encodeURIComponent(id ?? '')
  if (location.hash === next) return render()
  location.hash = next
}

let depth = 0
function arrive() {
  input.value = ''
  mode = ''
  render()
  const now = pathOf(list, current()).length
  const from = Math.sign(now - depth) * 14
  depth = now
  scrollTo(0, 0)
  const title = view.querySelector('h2')
  if (title) {
    title.tabIndex = -1
    title.focus({ preventScroll: true })
  }
  if (from && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    view.animate([{ opacity: 0, filter: 'blur(3px)', translate: from + 'px 0' }, { opacity: 1, filter: 'blur(0)', translate: '0 0' }],
      { duration: 240, easing: 'cubic-bezier(.16, 1, .3, 1)' })
}

function hint() {
  try {
    if (localStorage.getItem(hintKey)) return
  } catch {}
  notice.hidden = false
  notice.replaceChildren(h('span', null, 'Hold or right-click anything to change it. Your list is saved on this device.'), iconButton('close', 'Hide this tip', () => {
    notice.hidden = true
    try {
      localStorage.setItem(hintKey, '1')
    } catch {}
  }))
}

input.before(icon('search'))
input.oninput = render
window.addEventListener('hashchange', arrive)
window.addEventListener('scroll', () => $('#search').classList.toggle('scrolled', scrollY > $('main').offsetTop + 70), { passive: true })
window.addEventListener('keydown', event => {
  if (menu.open || form.open) return
  if (event.key === 'Escape') {
    if (mode) arrange(mode)
    else if (input.value) clearSearch()
  } else if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && document.activeElement !== input) {
    event.preventDefault()
    input.focus()
  }
})
// Another device or tab may change the list while someone is typing or dragging, so wait for them to finish.
let stale = false
function refresh() {
  if (form.open || view.querySelector('.moving')) return void (stale = true)
  stale = false
  list = store.list
  const focused = document.activeElement
  const label = view.contains(focused) && (focused.getAttribute('aria-label') ?? focused.dataset.app ?? focused.dataset.folder)
  render()
  if (label) [...view.querySelectorAll('button, a')].find(node => [node.getAttribute('aria-label'), node.dataset.app, node.dataset.folder].includes(label))?.focus({ preventScroll: true })
}
form.addEventListener('close', () => { if (stale) refresh() })
store.addEventListener('change', refresh)

await store.start()
list = store.list
depth = pathOf(list, current()).length
render()
if (!store.server) hint()
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {})
