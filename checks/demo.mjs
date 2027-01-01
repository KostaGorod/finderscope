import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import test from 'node:test'

const { chromium } = createRequire(import.meta.url)('playwright')
const url = 'https://demo.example.com/finderscope/'

test('the demo keeps stars, order, and added, edited and removed apps after a reload', async t => {
  const out = mkdtempSync(tmpdir() + '/demo-')
  t.after(() => rmSync(out, { recursive: true }))
  execFileSync('node', [new URL('../demo/build.mjs', import.meta.url).pathname, out])
  const body = readFileSync(out + '/index.html')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(5000)
  const problems = []
  page.on('pageerror', error => problems.push(error.message))
  page.on('console', message => message.type() === 'error' && problems.push(message.text()))
  page.on('dialog', dialog => dialog.accept())
  await page.route('**/*', route => {
    if (route.request().url().split('#')[0] === url) return route.fulfill({ body, contentType: 'text/html' })
    problems.push(route.request().url())
    return route.abort()
  })
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const names = () => page.locator('.favorites strong').allTextContents()
  const ready = () => page.locator('#sync.synced').waitFor({ state: 'attached' })
  const open = async () => {
    await page.goto(url)
    await ready()
  }
  const fill = async (name, address, folder) => {
    for (const [label, text] of [['Name', name], ['Web address', address], ['Folder', folder]])
      await page.getByLabel(label, { exact: true }).fill(text)
    await click('Save')
  }
  await open()
  const first = await names()
  assert.equal(first.length, 4)
  await page.locator('.favorites a').last().click({ button: 'right' })
  await click('Move to first')
  await ready()

  await click('Add app')
  await fill('Bad', 'javascript:alert(1)', 'Mine')
  assert.match(await page.getByRole('alert').textContent(), /web address/)
  await fill('My <b>tool</b>', 'tool.example.com', 'Mine/Work')
  await page.getByRole('button', { name: 'Mine, 1 app' }).click()
  await page.getByRole('button', { name: 'Work, 1 app' }).click()
  assert.equal(await page.locator('.row a').getAttribute('href'), 'https://tool.example.com/')
  await page.locator('.row a').click({ button: 'right' })
  await click('Edit app')
  await fill('My tool', 'https://tool.example.com/new', 'Mine/Work')
  await page.locator('.row a').click({ button: 'right' })
  await click('Add to favorites')
  await ready()
  await open()
  assert.deepEqual(await names(), [first[3], first[0], first[1], first[2], 'My tool'])

  await page.locator('.favorites a').nth(1).click({ button: 'right' })
  await click('Remove app')
  await ready()
  await open()
  assert.deepEqual(await names(), [first[3], first[1], first[2], 'My tool'])
  await page.getByRole('searchbox').fill(first[0])
  assert.equal(await page.locator('.row').count(), 0)
  await page.setViewportSize({ width: 320, height: 640 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  await page.getByRole('searchbox').fill('')
  await Promise.all([page.waitForEvent('load'), click('Reset demo')])
  await ready()
  assert.deepEqual(await names(), first)
  assert.deepEqual(problems, [])
})
