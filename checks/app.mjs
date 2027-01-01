import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import worker from '../app/worker.js'
import { database } from '../database.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const password = 'correct horse battery'
// With `synced` on, the real Worker answers, on a database in memory.
let synced = null
const server = createServer(async (request, response) => {
  if (synced && /^\/(api\/|site\.json)/.test(request.url)) {
    if (synced.down) return request.socket.destroy()
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const answer = await worker.fetch(new Request(url.slice(0, -1) + request.url, {
      method: request.method, headers: Object.entries(request.headers).map(([k, v]) => [k, String(v)]), body: chunks.length ? Buffer.concat(chunks) : undefined
    }), synced.env, {})
    return response.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()))
  }
  const name = new URL(request.url, 'http://x').pathname.slice(1) || 'index.html'
  try {
    const body = readFileSync(new URL('../app/public/' + name, import.meta.url))
    response.writeHead(200, { 'content-type': types[extname(name)] }).end(body)
  } catch {
    response.writeHead(404).end()
  }
})
let browser
let url
test.before(async () => {
  await new Promise(done => server.listen(0, 'localhost', done))
  url = 'http://localhost:' + server.address().port + '/'
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
})
test.after(async () => {
  await browser.close()
  server.close()
})

async function start(t, options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options })
  t.after(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(4000)
  const problems = []
  page.on('pageerror', error => problems.push(error.message))
  page.on('console', message => message.type() === 'error' && problems.push(message.text()))
  const open = async () => {
    await page.goto(url)
    await page.locator('.bar, .empty').first().waitFor()
  }
  const act = {
    page, context, problems, open,
    click: (name, scope = page) => scope.getByRole('button', { name, exact: true }).click(),
    hold: (kind, name) => page.locator('[data-' + kind + ']', { has: page.getByText(name, { exact: true }) }).first().click({ button: 'right' }),
    fill: (label, text) => page.locator('#form').getByLabel(label, { exact: true }).fill(text),
    names: selector => page.locator(selector).allTextContents(),
    saved: () => page.evaluate(() => JSON.parse(localStorage.getItem('finderscope.list')))
  }
  await open()
  return act
}
const favorites = '.grid strong'
const folders = '.folders strong'

test('apps can be added with an icon and a new folder, edited, moved, removed and brought back', async t => {
  const { page, click, hold, fill, names, open, problems } = await start(t)
  await click('Add app')
  await click('Add', page.locator('#form'))
  assert.match(await page.getByRole('alert').textContent(), /web address/)
  await fill('Web address', 'tool.example.com')
  await fill('Name', 'My <b>tool</b>')
  await page.getByLabel('Folder', { exact: true }).selectOption({ label: 'New folder…' })
  await fill('New folder name', 'Mine')
  await page.getByRole('radio', { name: 'heart' }).check({ force: true })
  await click('Add', page.locator('#form'))
  await page.getByRole('link', { name: 'Mine, 1 app' }).click()
  await page.getByRole('heading', { name: 'Mine' }).waitFor()
  const app = page.locator('[data-app]')
  assert.equal(await app.getAttribute('href'), 'https://tool.example.com/')
  const heart = await app.locator('path').first().getAttribute('d')
  await hold('app', 'My <b>tool</b>')
  await click('Edit')
  await fill('Name', 'My tool')
  await fill('Note', 'Handy')
  await page.getByRole('radio', { name: 'key' }).check({ force: true })
  await click('Save')
  assert.notEqual(await app.locator('path').first().getAttribute('d'), heart)
  assert.match(await app.textContent(), /My tool.*Handy/)
  await open()
  await page.getByRole('searchbox').fill('handy')
  assert.deepEqual(await names('.row strong'), ['My tool'])
  await hold('app', 'My tool')
  await click('Remove')
  assert.equal(await page.locator('.row').count(), 0)
  await click('Undo')
  assert.deepEqual(await names('.row strong'), ['My tool'])
  await hold('app', 'My tool')
  await click('Go to Mine')
  await page.getByRole('heading', { name: 'Mine' }).waitFor()
  assert.deepEqual(problems, [])
})

test('folders can be created, renamed, nested, reordered and removed without losing apps', async t => {
  const { page, click, hold, fill, names, saved, open, problems } = await start(t)
  const before = await names(folders)
  await click('Edit folders')
  await click('New folder')
  await fill('Name', 'Work')
  await page.getByRole('radio', { name: 'home' }).check({ force: true })
  await click('Create')
  await click('New folder')
  await fill('Name', 'work')
  await click('Create')
  assert.match(await page.getByRole('alert').textContent(), /already a folder/)
  await click('Cancel')

  const grip = page.getByRole('button', { name: 'Move Work', exact: true })
  await grip.scrollIntoViewIfNeeded()
  const from = await grip.boundingBox()
  const to = await page.getByRole('button', { name: 'Move ' + before[0], exact: true }).boundingBox()
  await page.mouse.move(from.x + 20, from.y + 20)
  await page.mouse.down()
  await page.mouse.move(to.x + 20, to.y + 5, { steps: 12 })
  await page.mouse.up()
  assert.deepEqual(await names('.sorter strong'), ['Work', ...before])
  await grip.press('ArrowDown')
  assert.deepEqual(await names('.sorter strong'), [before[0], 'Work', ...before.slice(1)])
  assert.ok(await grip.evaluate(node => node === document.activeElement))
  await click('Edit ' + before[0])
  await fill('Name', 'Renamed')
  await page.getByLabel('Inside', { exact: true }).selectOption({ label: 'Work' })
  await click('Save')
  await click('Done')
  await open()
  assert.deepEqual(await names(folders), ['Work', ...before.slice(1)])
  const size = (await saved()).apps.length

  await hold('folder', 'Work')
  await click('Remove')
  await page.getByLabel('Move what’s inside to').selectOption({ label: before[1] })
  await click('Remove', page.locator('#form'))
  assert.equal((await saved()).apps.length, size)
  assert.ok(!(await names(folders)).includes('Work'))
  await page.getByRole('link', { name: new RegExp('^' + before[1]) }).click()
  await page.getByRole('heading', { name: before[1] }).waitFor()
  assert.ok((await names(folders)).includes('Renamed'))
  await hold('folder', 'Renamed')
  await click('Remove')
  await page.getByRole('checkbox').check()
  await click('Remove', page.locator('#form'))
  assert.ok((await saved()).apps.length < size)
  await click('Undo')
  assert.equal((await saved()).apps.length, size)
  assert.ok((await names(folders)).includes('Renamed'))
  assert.deepEqual(problems, [])
})

test('favorites can be starred, arranged and removed, and stay after a reload', async t => {
  const { page, click, hold, names, open, problems } = await start(t)
  const first = await names(favorites)
  await hold('app', first[3])
  await click('Move to first')
  assert.deepEqual(await names(favorites), [first[3], ...first.slice(0, 3)])
  await click('Arrange favorites')
  await page.getByRole('button', { name: 'Move ' + first[3], exact: true }).press('ArrowDown')
  await click('Remove ' + first[1] + ' from favorites')
  await click('Done')
  await page.getByRole('searchbox').fill('wikipedia')
  await click('Favorite Wikipedia')
  await open()
  assert.deepEqual(await names(favorites), [first[0], first[3], first[2], 'Wikipedia'])
  assert.deepEqual(problems, [])
})

test('a list can be exported, emptied and imported, and a bad file changes nothing', async t => {
  const { page, click, saved, problems } = await start(t)
  await hold(page)
  async function hold(page) {
    await page.locator('[data-app]').first().click({ button: 'right' })
    await click('Remove from favorites')
  }
  const list = await saved()
  await click('Menu')
  const [download] = await Promise.all([page.waitForEvent('download'), click('Export list')])
  const file = await download.path()
  assert.deepEqual(JSON.parse(readFileSync(file)), list)
  await click('Menu')
  await click('Start with an empty list')
  await page.getByText('Nothing here yet').waitFor()
  const load = async buffer => {
    await click('Menu')
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), click('Import list')])
    await chooser.setFiles({ name: 'list.json', mimeType: 'application/json', buffer })
  }
  await load(Buffer.from('{"version":1,"folders":[],"apps":[{"id":"x","name":"X","url":"javascript:alert(1)"}],"favorites":[]}'))
  await page.getByText('Enter a web address').waitFor()
  assert.equal((await saved()).apps.length, 0)
  await load(readFileSync(file))
  await page.getByText(/imported/).waitFor()
  assert.deepEqual(await saved(), list)
  assert.deepEqual(problems, [])
})

test('a visitor can search and open apps but is offered nothing that changes the list', async t => {
  const { page, click, hold, names, problems } = await start(t)
  await click('Menu')
  await click('Preview as a visitor')
  const allowed = async () => assert.deepEqual((await page.getByRole('button').allTextContents()).filter(text => text !== 'Stop preview'), [])
  await allowed()
  await page.locator('.folders a').first().click({ button: 'right' })
  assert.equal(await page.locator('#menu').isVisible(), false)
  await page.locator('.folders a').first().click()
  await page.locator('.row').first().waitFor()
  await allowed()
  await hold('app', (await names('.row strong'))[0])
  const items = await page.locator('#menu').locator('a, button').allTextContents()
  assert.deepEqual(items.filter(text => text !== 'Share'), ['Open', 'Copy link'])
  await page.keyboard.press('Escape')
  await click('Stop preview')
  await click('Add app')
  assert.deepEqual(problems, [])
})

test('the page opens offline, two tabs agree, and an unreadable list is kept', async t => {
  const { page, context, click, hold, names, open, problems } = await start(t)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await open()
  const other = await context.newPage()
  await other.goto(url)
  await other.locator('.grid').waitFor()
  const first = await names(favorites)
  await hold('app', first[0])
  await click('Remove from favorites')
  await other.waitForFunction(n => document.querySelectorAll('.grid strong').length === n, first.length - 1)
  await context.setOffline(true)
  await open()
  assert.deepEqual(await names(favorites), first.slice(1))
  await context.setOffline(false)
  await page.evaluate(() => localStorage.setItem('finderscope.list', '{"version":9}'))
  await open()
  assert.deepEqual(await names(favorites), first)
  assert.equal(await page.evaluate(() => localStorage.getItem('finderscope.list.unreadable')), '{"version":9}')
  assert.deepEqual(problems.filter(text => !/ERR_INTERNET_DISCONNECTED/.test(text)), [])
})

test('touch: holding opens the menu, scrolling does not, and dragging reorders', async t => {
  const { page, context, click, names, problems } = await start(t, { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })
  const touch = await context.newCDPSession(page)
  const send = (type, x, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const opened = []
  context.on('page', tab => opened.push(tab))
  const box = await page.locator('.grid a').last().boundingBox()
  const [x, y] = [box.x + 40, box.y + 40]
  await send('touchStart', x, y)
  await send('touchMove', x, y - 60)
  await page.waitForTimeout(600)
  await send('touchEnd')
  assert.equal(await page.locator('#menu').isVisible(), false)
  await page.evaluate(() => scrollTo(0, 0))
  await send('touchStart', x, y)
  await page.waitForTimeout(600)
  await send('touchEnd')
  await page.waitForTimeout(60)
  const menu = await page.locator('#menu').boundingBox()
  assert.ok(menu.x >= 0 && menu.y >= 0 && menu.x + menu.width <= 320 && menu.y + menu.height <= 640)
  await page.touchscreen.tap(160, 3)
  assert.equal(await page.locator('#menu').isVisible(), false)

  const first = await names(favorites)
  await click('Arrange favorites')
  const grip = await page.getByRole('button', { name: 'Move ' + first[0], exact: true }).boundingBox()
  const row = (await page.locator('.sorter > *').first().boundingBox()).height
  await send('touchStart', grip.x + 20, grip.y + 20)
  for (let i = 1; i <= 8; i++) await send('touchMove', grip.x + 20, grip.y + 20 + row * 2 * i / 8)
  await send('touchEnd')
  await page.waitForTimeout(60)
  assert.deepEqual(await names('.sorter strong'), [first[1], first[2], first[0], first[3]])
  await click('Done')
  await click('Add app')
  const form = await page.locator('#form').boundingBox()
  assert.ok(form.x >= 0 && form.y >= 0 && form.x + form.width <= 320 && form.y + form.height <= 640)
  await click('Cancel')
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(opened, [])
  assert.deepEqual(problems, [])
})

test('devices and an agent share one list, and changes made offline arrive later', async t => {
  synced = { env: { DB: database(), OWNER_PASSWORD: password }, down: false }
  t.after(() => { synced = null })
  const signIn = async one => {
    await one.click('Sign in')
    await one.fill('Owner’s password', 'wrong password')
    await one.click('Sign in', one.page.locator('#form'))
    await one.page.getByText('not right').waitFor()
    await one.fill('Owner’s password', password)
    await one.click('Sign in', one.page.locator('#form'))
    await one.page.getByRole('button', { name: 'Menu' }).waitFor()
  }
  const add = async (one, address) => {
    await one.page.getByRole('button', { name: 'Add app' }).first().click()
    await one.fill('Web address', address)
    await one.click('Add', one.page.locator('#form'))
  }
  const sees = (one, text) => one.page.locator('.row strong', { hasText: text }).waitFor()
  const look = one => one.page.evaluate(() => window.dispatchEvent(new Event('focus')))

  const phone = await start(t)
  await phone.page.getByText('This page is private').waitFor()
  await signIn(phone)
  await add(phone, 'one.example.com')
  await sees(phone, 'one.example.com')
  const laptop = await start(t)
  await signIn(laptop)
  await sees(laptop, 'one.example.com')

  synced.down = true
  await add(phone, 'two.example.com')
  await phone.page.getByText('1 change saved here').waitFor()
  await phone.page.reload()
  await sees(phone, 'two.example.com')
  synced.down = false
  await add(laptop, 'three.example.com')
  await look(phone)
  await sees(phone, 'three.example.com')
  await phone.page.locator('#status').waitFor({ state: 'hidden' })
  await look(laptop)
  await sees(laptop, 'two.example.com')

  await phone.click('Menu')
  await phone.click('Sharing and devices')
  await phone.page.getByLabel('Agent name').fill('Helper')
  await phone.click('Add agent')
  const env = Object.fromEntries((await phone.page.locator('pre').textContent()).split('\n').map(line => line.split('=')))
  const agent = async (...args) => (await promisify(execFile)('node', [new URL('../app/agent.mjs', import.meta.url).pathname, ...args], { env: { ...process.env, ...env } })).stdout
  await agent('add', 'four.example.com', '--name', 'Four', '--folder', 'Work/Tools', '--icon', 'key', '--star')
  assert.match(await agent('list'), /Work\/Tools[\s\S]*Four/)
  await assert.rejects(agent('remove', 'Nothing'), /No app named/)
  await phone.page.keyboard.press('Escape')
  await look(phone)
  await phone.page.locator('.grid strong', { hasText: 'Four' }).waitFor()

  const guest = await start(t)
  await guest.page.getByText('This page is private').waitFor()
  assert.equal(await guest.page.getByText('Four').count(), 0)
  await phone.click('Menu')
  await phone.click('Sharing and devices')
  await phone.page.getByLabel('Anyone with the link').check()
  await phone.page.waitForTimeout(200)
  await look(guest)
  await guest.page.locator('.grid strong', { hasText: 'Four' }).waitFor()
  assert.deepEqual(await guest.page.getByRole('button').evaluateAll(all => all.map(b => b.getAttribute('aria-label'))), ['Owner sign-in'])
  await phone.page.getByLabel('Anyone with the link').uncheck()
  await phone.page.waitForTimeout(200)
  await look(guest)
  await guest.page.getByText('This page is private').waitFor()
  assert.ok(!(await guest.page.evaluate(() => JSON.stringify(localStorage))).includes('Four'))

  await phone.click('Close')
  await phone.click('Menu')
  await phone.click('Recent changes')
  await phone.page.getByText('Helper, just now').first().waitFor()
  await phone.page.getByRole('button', { name: /added Four/ }).click()
  await phone.page.locator('.entry', { hasText: 'removed Four' }).waitFor()
  await phone.click('Close')
  await look(laptop)
  await laptop.page.locator('.grid').waitFor({ state: 'detached' })
  await phone.click('Menu')
  await phone.click('Sharing and devices')
  await phone.click('Sign out here')
  await phone.page.getByText('This page is private').waitFor()
  for (const one of [phone, laptop, guest]) assert.deepEqual(one.problems.filter(text => !/Failed to load resource/.test(text)), [])
})
