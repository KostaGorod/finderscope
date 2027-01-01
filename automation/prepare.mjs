import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const home = homedir() + '/.config/launcher-sync/'
const { repo, kubectl, kubeconfig, server } = JSON.parse(readFileSync(home + 'settings.json', 'utf8'))
const run = (cmd, ...args) => execFileSync(cmd, args, {
  encoding: 'utf8', timeout: 90000, maxBuffer: 4 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe']
}).trim()
const git = (...args) => run('git', ...args)
const gh = (...args) => run('gh', ...args)
const flags = ['--kubeconfig=' + kubeconfig, '--server=' + server, '-n', 'access-launcher', '--request-timeout=20s']
const k = (...args) => run(kubectl, ...flags, ...args)
const check = ok => { if (!ok) throw Error('Check failed') }
const mode = process.argv[2]
const manual = ['--check', '--publish'].includes(mode)
const anchor = process.env.LAUNCHER_REVISION
const clean = () => check(git('branch', '--show-current') === 'main' && !git('status', '--porcelain'))
const test = () => run('node', '--test')
let phase = 'checkout'
let detail = ''
let interrupted = false

// The repository may be public, so issues never carry names, counts or logs.
function notify(subject) {
  const title = 'Launcher sync · ' + subject
  const issues = JSON.parse(gh('issue', 'list', '-R', repo, '--state', 'open', '--json', 'title', '--limit', '100'))
  if (!issues.some(issue => issue.title === title))
    gh('issue', 'create', '-R', repo, '--title', title, '--assignee', '@me',
      '--body', 'Details are in the launcher-sync journal on the development VM.')
}

function stageCredential(account) {
  const cli = home + 'node_modules/.bin/cf'
  const path = homedir() + '/.config/cloudflare/config/launcher.json'
  check((statSync(path).mode & 0o077) === 0)
  const saved = JSON.parse(readFileSync(path))
  // The CLI renews only expired logins, so mark one that is too short for a run as expired.
  if (saved.refresh_token && Date.parse(saved.expiration_time) - Date.now() < 17 * 60000) {
    writeFileSync(path + '.tmp', JSON.stringify({ ...saved, expiration_time: new Date(0).toISOString() }, null, 2), { mode: 0o600 })
    renameSync(path + '.tmp', path)
  }
  const accounts = JSON.parse(run(cli, 'accounts', 'list', '--profile', 'launcher'))
  check(accounts.length === 1 && accounts[0].id === account)
  const session = JSON.parse(run(cli, 'auth', 'whoami', '--profile', 'launcher', '--json'))
  check(session.tokenValid && session.profile.name === 'launcher')
  const expected = new Set('offline_access account:read access-app.read workers-scripts.read workers-scripts.write workers-routes.read argotunnel.read pages.metadata_read d1.metadata_read workers-r2.metadata_read dns.read zone.read'.split(' '))
  // Logins made before the bookmark sync was retired also hold these two.
  const legacy = ['access-app.write', 'access-tag.read']
  const scopes = session.scopes.filter(scope => !legacy.includes(scope))
  check(scopes.length === expected.size && scopes.every(scope => expected.has(scope)))
  const { oauth_token: token, expiration_time: expiry } = JSON.parse(readFileSync(path))
  const lifetime = Date.parse(expiry) - Date.now()
  check(token && lifetime > 16 * 60000 && lifetime < 61 * 60000)
  const secret = {
    apiVersion: 'v1', kind: 'Secret', metadata: { name: 'launcher-cloudflare' },
    data: { token: Buffer.from(token).toString('base64') }
  }
  execFileSync(kubectl, [...flags, 'apply', '--server-side', '-f', '-'], {
    input: JSON.stringify(secret), stdio: ['pipe', 'ignore', 'pipe'], timeout: 30000
  })
}

async function collect(input) {
  const name = 'launcher-' + input.run.slice(0, 8)
  if (manual) k('create', 'job', name, '--from=cronjob/launcher')
  phase = 'Talos receipt'
  let result
  while (Date.now() - input.time < 900000 && !result) {
    await sleep(5000)
    check(!interrupted)
    const pods = JSON.parse(k('get', 'pods', '-o', 'json')).items
    for (const pod of pods) {
      const end = pod.status.containerStatuses?.[0]?.state.terminated
      if (!end || Date.parse(pod.metadata.creationTimestamp) < input.time - 2000) continue
      const receipt = JSON.parse(end.message || '{}')
      if (receipt.run !== input.run) continue
      if (receipt.failed === 'inventory' || receipt.failed === 'publish') phase = receipt.failed
      check(end.exitCode === 0 && receipt.ok && /^catalog-[a-f0-9]{32}$/.test(receipt.tag))
      result = receipt
    }
  }
  check(result)
  return result
}

async function main() {
  check(manual || mode === '--scheduled')
  check(/^[a-f0-9]{40}$/.test(anchor))
  clean()
  for (const args of [[], ['--push']])
    check(git('remote', 'get-url', ...args, '--all', 'origin') === 'https://github.com/' + repo + '.git')
  git('fetch', 'origin', 'main')
  const revision = git('rev-parse', 'origin/main')
  check(revision === git('rev-parse', 'FETCH_HEAD'))
  phase = 'approved revision check'
  for (const from of ['HEAD', anchor]) {
    git('merge-base', '--is-ancestor', from, revision)
    const diff = git('diff', '--raw', '--no-renames', from, revision)
    for (const line of diff.split('\n').filter(Boolean))
      check(/^:100644 100644 [a-f0-9]+ [a-f0-9]+ M\t(private\/catalog.sops|private\/inventory.sops|README.md|AGENTS.md|CLAUDE.md|docs\/setup.md)$/.test(line))
  }
  git('merge', '--ff-only', revision)
  clean()
  phase = 'catalog check'
  const { read, problems } = await import(pathToFileURL(process.cwd() + '/private.mjs'))
  const config = read('config')
  const catalog = read('catalog')
  const inventory = read('inventory')
  detail = problems({ config, catalog, inventory }).join('\n')
  check(!detail)
  phase = 'tests'
  test()
  phase = 'discovery'
  const sources = JSON.parse(run('node', 'discover.mjs', '--local'))
  const input = { run: randomUUID(), sources, time: Date.now(), apply: mode !== '--check' }
  const files = ['daily.mjs', 'deploy.mjs', 'validate.mjs', 'publish.mjs', 'favorites.mjs', 'inventory.mjs',
    'directory.html', 'directory.js', 'directory.css', 'heading-font.txt', 'favorites.js']
  const data = Object.fromEntries(files.map(f => [f, readFileSync(f, 'utf8')]))
  for (const [name, value] of Object.entries({ config, catalog, inventory })) data[name + '.json'] = JSON.stringify(value)
  data['input.json'] = JSON.stringify(input)
  phase = 'handoff'
  clean()
  check(git('rev-parse', 'HEAD') === revision)
  const job = JSON.parse(k('get', 'cronjob', 'launcher', '-o', 'json'))
  check(!job.status?.active?.length && job.spec.suspend === manual)
  execFileSync(kubectl, [...flags, 'apply', '--server-side', '-f', '-'], {
    input: JSON.stringify({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'launcher-input' }, data }),
    stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000
  })
  phase = 'scoped OAuth'
  let result
  try {
    stageCredential(config.account)
    result = await collect(input)
  } finally {
    k('delete', 'secret', 'launcher-cloudflare', '--ignore-not-found')
  }
  phase = 'receipt check'
  check(result.count === catalog.apps.length)
  console.log(JSON.stringify({ apps: result.count, tag: result.tag, review: result.review }))
  phase = 'inventory notice'
  if (!manual && Object.keys(result.review).length)
    notify('review inventory')
}

async function publishNow() {
  const now = new Date()
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes()
  phase = 'daily sync window, 05:05 to 05:40 UTC. Try again later'
  check(minute < 305 || minute > 340)
  phase = 'pausing the daily job'
  const suspend = value => k('patch', 'cronjob', 'launcher', '--type=merge', '-p', JSON.stringify({ spec: { suspend: value } }))
  const before = k('get', 'cronjob', 'launcher', '-o', 'jsonpath={.spec.suspend}') === 'true'
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { interrupted = true })
  try {
    suspend(true)
    await main()
  } finally {
    try {
      suspend(before)
    } catch {
      console.error('The daily job may still be paused. Check cronjob/launcher.')
      process.exitCode = 1
    }
  }
}

try {
  await (mode === '--publish' ? publishNow() : main())
} catch {
  console.error('Launcher stopped during ' + phase)
  if (detail) console.error(detail)
  if (mode === '--scheduled') {
    try {
      notify('check ' + phase)
    } catch {
      console.error('Could not open an issue')
    }
  }
  process.exitCode = 1
}
