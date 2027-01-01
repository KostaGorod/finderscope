// Runs inside the daily cluster job.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { client, deploy } from './deploy.mjs'
import { discover } from './inventory.mjs'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const input = read('input.json')
const receipt = { run: input.run, ok: false }
let phase = 'input'
try {
  const age = Date.now() - input.time
  if (!(age >= 0 && age < 900000)) throw Error('Expired input')
  const config = read('config.json')
  const api = client(config, readFileSync('/credentials/token', 'utf8').trim())
  phase = 'inventory'
  const delta = await discover(api, config.account, config.account, input.sources, read('inventory.json'))
  receipt.fingerprint = createHash('sha256').update(JSON.stringify(delta)).digest('hex').slice(0, 12)
  receipt.review = Object.fromEntries(Object.entries(delta).map(([key, v]) => [key, [v.added.length, v.removed.length]]))
  phase = 'publish'
  const result = await deploy(api, config, read('catalog.json'), input.apply === true)
  receipt.tag = result.tag
  receipt.count = result.apps
  receipt.ok = true
} catch (error) {
  receipt.failed = phase
  console.error(phase, /^Cloudflare HTTP \d+$/.test(error.message) ? error.message : 'check failed')
  process.exitCode = 1
} finally {
  const message = JSON.stringify(receipt)
  if (Buffer.byteLength(message) > 4096) throw Error('Receipt too large')
  writeFileSync('/dev/termination-log', message)
}
