// Reads and writes the encrypted app list, settings and inventory in private/.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { validate, validateInventory } from './validate.mjs'

export const names = ['catalog', 'config', 'inventory']
const home = homedir() + '/.config/launcher-sync/'
const drafts = home + 'open/'
const file = name => new URL('private/' + name + '.sops', import.meta.url).pathname
const hash = name => existsSync(file(name)) ? createHash('sha256').update(readFileSync(file(name))).digest('hex') : ''

// Paths and addresses that belong to this machine, kept out of the repository.
export const settings = () => existsSync(home + 'settings.json') ? JSON.parse(readFileSync(home + 'settings.json', 'utf8')) : {}

const sops = args => execFileSync(settings().sops ?? 'sops', args, {
  cwd: new URL('.', import.meta.url).pathname, encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024,
  stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, SOPS_AGE_KEY_FILE: process.env.SOPS_AGE_KEY_FILE ?? home + 'age.key' }
})
const decrypt = name => sops(['decrypt', '--input-type', 'json', '--output-type', 'binary', file(name)])

export const read = name => JSON.parse(decrypt(name))

export function problems({ config, catalog, inventory }) {
  return [...validate(config, catalog), ...validateInventory(inventory)]
}

function open() {
  if (existsSync(drafts)) throw Error('Already open in ' + drafts + '. Save or discard it first')
  const texts = names.map(name => [name, decrypt(name)])
  mkdirSync(drafts, { mode: 0o700 })
  for (const [name, text] of texts) writeFileSync(drafts + name + '.json', text, { mode: 0o600 })
  writeFileSync(drafts + '.base', JSON.stringify(names.map(hash)), { mode: 0o600 })
  console.log('Edit the files in ' + drafts + ' then run ./launcher save')
}

function save() {
  if (!existsSync(drafts)) throw Error('Nothing is open')
  const texts = Object.fromEntries(names.map(name => [name, readFileSync(drafts + name + '.json', 'utf8')]))
  const errors = problems(Object.fromEntries(names.map(name => {
    try {
      return [name, JSON.parse(texts[name])]
    } catch (error) {
      throw Error(name + '.json is not valid JSON. ' + error.message)
    }
  })))
  if (errors.length) throw Error(errors.join('\n'))
  const base = existsSync(drafts + '.base') ? readFileSync(drafts + '.base', 'utf8') : JSON.stringify(names.map(() => ''))
  if (base !== JSON.stringify(names.map(hash)))
    throw Error('The encrypted files changed since you opened them. Copy your edits, discard, and open again')
  // Encrypting the same text gives different bytes, so leave unchanged files alone.
  const changed = names.filter(name => !existsSync(file(name)) || decrypt(name) !== texts[name])
  const results = changed.map(name => [name, sops(['encrypt', '--input-type', 'binary', '--output-type', 'json',
    '--filename-override', 'private/' + name + '.sops', drafts + name + '.json'])])
  for (const [name, text] of results) writeFileSync(file(name), text)
  for (const name of names) if (decrypt(name) !== texts[name]) throw Error('Could not read back ' + name)
  rmSync(drafts, { recursive: true })
  console.log(changed.length ? 'Encrypted ' + changed.join(', ') + '. Commit private/' : 'Nothing changed')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const commands = { open, save, discard: () => rmSync(drafts, { recursive: true, force: true }) }
  try {
    commands[process.argv[2]]()
  } catch (error) {
    console.error(error.stderr?.trim() || error.message)
    process.exitCode = 1
  }
}
