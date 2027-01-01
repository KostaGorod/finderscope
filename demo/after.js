const form = document.querySelector('#app-form')
const field = name => form.querySelector('[name=' + name + ']')
const problem = form.querySelector('[role=alert]')
let edited = null

document.querySelector('#private').textContent = 'Demo'

function saveApps() {
  try {
    localStorage.setItem(listKey, JSON.stringify(apps))
  } catch {
    feedback.textContent = 'This browser is not saving changes.'
  }
}

function openForm(app) {
  edited = app
  form.querySelector('h2').textContent = app ? 'Edit app' : 'Add an app'
  field('name').value = app?.title ?? ''
  field('url').value = app?.url ?? ''
  field('folder').value = app ? app.path.join('/') : location.hash ? decodeURIComponent(location.hash.slice(1)) : ''
  problem.textContent = ''
  document.querySelector('#folders').replaceChildren(...[...new Set(apps.map(a => a.path.join('/')))].map(path => new Option(path, path)))
  form.showModal()
}

form.querySelector('form').onsubmit = event => {
  event.preventDefault()
  const title = field('name').value.trim()
  const url = webAddress(field('url').value.trim())
  const path = field('folder').value.split('/').map(part => part.trim()).filter(Boolean)
  if (!path.length) path.push('My apps')
  if (!title || !url) {
    problem.textContent = title ? 'Enter a web address, such as example.com.' : 'Enter a name.'
    field(title ? 'url' : 'name').focus()
    return
  }
  const search = title + ' ' + new URL(url).hostname
  if (edited) Object.assign(edited, { title, url, path, search })
  else {
    const app = { id: crypto.randomUUID(), title, url, path, search, info: '', tail: false }
    apps.push(app)
    byId.set(app.id, app)
    validIds.add(app.id)
  }
  saveApps()
  form.close()
  render()
  feedback.textContent = edited ? 'App saved' : 'App added to ' + path.join(', ')
}

function removeApp(app) {
  if (favorites.includes(app.id)) changeFavorite(app.id, false)
  apps.splice(apps.indexOf(app), 1)
  validIds.delete(app.id)
  saveApps()
  render()
  feedback.textContent = app.title + ' removed'
}

const openRealMenu = openMenu
openMenu = (link, point) => {
  openRealMenu(link, point)
  const app = byId.get(link.dataset.app)
  for (const [symbol, text, run] of [['edit', 'Edit app', () => openForm(app)], ['close', 'Remove app', () => removeApp(app)]]) {
    const button = el('button')
    button.append(icon(symbol), el('span', text))
    button.onclick = () => {
      menu.close()
      run()
    }
    menu.append(button)
  }
  menu.style.top = Math.max(10, Math.min(parseFloat(menu.style.top), innerHeight - menu.offsetHeight - 10)) + 'px'
}

form.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation() })
document.querySelector('#add').onclick = () => openForm(null)
document.querySelector('#cancel').onclick = () => form.close()
document.querySelector('#reset').onclick = () => {
  if (!confirm('Put back the example apps and stars? Your changes here will be lost.')) return
  for (const key of [listKey, starsKey, legacyKey, cacheKey, pendingKey]) localStorage.removeItem(key)
  history.replaceState(null, '', location.pathname)
  location.reload()
}
window.addEventListener('storage', event => { if (event.key === listKey) location.reload() })
