import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { build } from '../publish.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const config = { directory: { host: 'apps.example.com' }, owner: 'owner@example.com' }
const url = 'https://' + config.directory.host + '/'
const apps = Array.from({ length: 49 }, (_, i) => ({
  id: String(i), name: 'Example ' + i, url: url + i, tags: ['Monitoring'],
  folder: 'Monitoring/Staging/Tools', favorite: i < 4 ? i + 1 : undefined
}))
const source = build(config, { apps })
const worker = (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default
const ctx = { access: { getIdentity: async () => ({ email: config.owner }) } }

test('mobile navigation, keyboard access, large text and favorites recovery', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })
  page.setDefaultTimeout(5000)
  const result = await worker.fetch(new Request(url), {}, ctx)
  const body = await result.text()
  const version = body.match(/const catalogVersion = "([^"]+)"/)[1]
  let ids = ['0', '1', '2', '3']
  let mode = 'online'
  let loads = 0
  await page.route('**/*', async route => {
    const request = route.request()
    if (request.url() === url) {
      loads++
      return route.fulfill({ body, headers: Object.fromEntries(result.headers) })
    }
    if (request.url() !== url + 'api/favorites') return route.abort()
    if (mode === 'offline') return route.abort()
    if (mode === 'denied') return route.fulfill({ status: 403 })
    if (mode === 'renew') {
      mode = 'online'
      return route.fulfill({ status: 401 })
    }
    if (mode === 'expired') return route.fulfill({ status: 302, headers: { location: url + 'login' } })
    if (request.method() === 'PUT') {
      ids = request.postDataJSON().ids
      return route.fulfill({ status: 204 })
    }
    return route.fulfill({ json: { version, ids, revision: 1 } })
  })
  const tap = name => page.getByRole('button', { name }).tap()
  const ready = () => page.locator('#sync.synced').waitFor({ state: 'attached' })
  const checkFocus = async () => {
    await page.locator('.row button').first().focus()
    for (const [key, steps] of [['Tab', 48], ['Shift+Tab', 48]]) {
      for (let i = 0; i < steps; i++) {
        await page.keyboard.press(key)
        assert.ok(await page.evaluate(() => {
          const active = document.activeElement
          const bounds = active.getBoundingClientRect()
          return active.closest('.row') && bounds.top >= document.querySelector('#toolbar').getBoundingClientRect().bottom
            && bounds.bottom <= innerHeight
        }), key + ' step ' + i)
      }
    }
  }

  await page.goto(url)
  await ready()
  await page.evaluate(() => {
    window.updates = 0
    new MutationObserver(() => window.updates++).observe(document.querySelector('#sync'), { subtree: true, childList: true })
    window.dispatchEvent(new Event('focus'))
  })
  await page.waitForFunction(() => !syncing)
  assert.equal(await page.evaluate(() => window.updates), 0)
  for (const name of ['Monitoring', 'Staging', 'Tools']) await tap(name)
  await tap('Back')
  await page.waitForURL(url + '#Monitoring/Staging')
  await page.goBack()
  await page.waitForURL(url + '#Monitoring')
  await page.getByRole('link', { name: 'Home' }).tap()
  await tap('Edit')
  await checkFocus()

  assert.equal(await page.locator('.row a').count(), 0)
  assert.equal(await page.locator('.row button').count(), 49)
  for (const [failure, action, expected] of [['offline', 'Retry', 5], ['denied', 'Check access', 4]]) {
    mode = failure
    await page.locator('.row button').last().tap()
    const button = page.getByRole('button', { name: action })
    await button.waitFor()
    const rect = await button.boundingBox()
    assert.ok(rect.y >= 0 && rect.y + rect.height <= 640)
    mode = 'online'
    await button.tap()
    await ready()
    assert.equal(ids.length, expected)
  }
  assert.equal(loads, 1)
  const input = page.getByRole('searchbox')
  await input.fill('Example 48')
  mode = 'renew'
  await Promise.all([page.waitForEvent('load'), page.locator('.row button').tap()])
  await ready()
  assert.equal(loads, 2)
  assert.equal(await input.inputValue(), 'Example 48')
  assert.ok(ids.includes('48'))
  assert.equal(await page.locator('.row button').getAttribute('aria-pressed'), 'true')

  mode = 'expired'
  await page.locator('.row button').tap()
  const resume = page.getByRole('button', { name: 'Resume' })
  await resume.waitFor()
  assert.equal(loads, 3)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForFunction(() => !syncing)
  assert.equal(loads, 3)
  mode = 'online'
  await Promise.all([page.waitForEvent('load'), resume.tap()])
  await ready()
  assert.equal(await input.inputValue(), 'Example 48')
  assert.ok(!ids.includes('48'))
  await tap('Done')
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(await page.locator('.favorites a').evaluateAll(links => new Set(links.map(a => a.offsetLeft)).size), 1)
  await tap('Edit')
  await checkFocus()

  await tap('Done')
  await page.evaluate(() => { document.documentElement.style.fontSize = '' })
  const menu = page.locator('#menu')
  const touch = await page.context().newCDPSession(page)
  const hold = async (link, ms, dy = 0) => {
    await link.scrollIntoViewIfNeeded()
    const box = await link.boundingBox()
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    if (dy) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy }] })
    await page.waitForTimeout(ms)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(50)
  }
  const opened = []
  page.context().on('page', tab => opened.push(tab))
  const links = page.locator('.favorites a')
  await hold(links.first(), 700, 60)
  assert.equal(await menu.isVisible(), false)
  const last = await links.last().getAttribute('data-app')
  await hold(links.last(), 700)
  assert.equal(await menu.isVisible(), true)
  const area = await menu.boundingBox()
  assert.ok(area.x >= 0 && area.y >= 0 && area.x + area.width <= 320 && area.y + area.height <= 640)
  await tap('Move to first')
  await ready()
  assert.equal(ids[0], last)
  assert.equal(await links.first().getAttribute('data-app'), last)
  await hold(links.first(), 700)
  await tap('Remove from favorites')
  await ready()
  assert.ok(!ids.includes(last))
  await hold(links.first(), 700)
  await page.touchscreen.tap(160, 2)
  assert.equal(await menu.isVisible(), false)
  await links.first().focus()
  await page.keyboard.press('Shift+F10')
  await links.first().dispatchEvent('contextmenu')
  await tap('Go to Tools')
  await page.waitForURL(url + '#Monitoring/Staging/Tools')
  assert.deepEqual(opened, [])
})
