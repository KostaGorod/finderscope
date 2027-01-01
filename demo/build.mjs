// Builds the public demo: node demo/build.mjs <folder>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { render } from '../publish.mjs'
import { validate } from '../validate.mjs'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const folders = { Astronomy: 'scope', Design: 'draw', 'Dev tools': 'code', Status: 'pulse', Everyday: 'globe', "Kosta's apps": 'card' }
const config = { directory: { host: 'demo.invalid' }, folders, tags: Object.keys(folders) }
const catalog = JSON.parse(read('catalog.json'))
const errors = validate(config, catalog)
if (errors.length) throw Error(errors.join('\n'))

const { page, headers } = render(config, catalog, { before: read('before.js'), after: read('after.js'), style: read('style.css') })
// A page can't set frame-ancestors for itself.
const policy = headers['Content-Security-Policy'].replace("frame-ancestors 'none'; ", '').replace("connect-src 'self'", "connect-src 'none'")
const change = (html, from, to) => {
  if (html.split(from).length !== 2) throw Error('Expected one ' + from)
  return html.replace(from, () => to)
}
let html = change(page, '<title>Finderscope</title>', `<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="description" content="Try Finderscope, a start page for the apps you use. Star, search, add and arrange apps. Everything stays in your browser.">
<title>Finderscope demo</title>`)
html = change(html, '<div id="search">', `<div id="try"><span>Hold or right-click an app for more. Changes stay in this browser.</span><button id="add">Add app</button></div>
<div id="search">`)
html = change(html, '<noscript>', `<footer><a href="https://github.com/KostaGorod/finderscope">Get the code</a><button id="reset">Reset demo</button></footer>
<dialog id="app-form" aria-labelledby="form-title"><form novalidate>
  <h2 id="form-title">Add an app</h2>
  <label>Name <input name="name" autocomplete="off" maxlength="60"></label>
  <label>Web address <input name="url" type="url" inputmode="url" autocomplete="off" placeholder="example.com"></label>
  <label>Folder <input name="folder" list="folders" autocomplete="off" placeholder="My apps"></label>
  <datalist id="folders"></datalist>
  <p role="alert"></p>
  <div class="choices"><button type="button" id="cancel">Cancel</button><button type="submit">Save</button></div>
</form></dialog>
<noscript>`)
const out = process.argv[2]
mkdirSync(out, { recursive: true })
writeFileSync(out + '/index.html', html)
console.log('Built ' + catalog.apps.length + ' example apps')
