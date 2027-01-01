import { discover } from './inventory.mjs'
import { execFileSync } from 'node:child_process'
import { read, settings } from './private.mjs'

const { kubectl, kubeconfig, server, gcloud } = settings()
const run = (cmd, ...args) => JSON.parse(execFileSync(cmd, args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024, timeout: 30000
}))
const cluster = resource => run(kubectl, '--kubeconfig=' + kubeconfig, '--server=' + server,
  '--request-timeout=15s', 'get', resource, '-A', '-o', 'json').items
const google = (...args) => run('gcloud', '--configuration=' + gcloud, '--quiet', ...args, '--format=json(name)').map(v => v.name)
const serve = run('tailscale', 'serve', 'status', '--json')
const local = {
  talos: cluster('ingress').flatMap(i => (i.status.loadBalancer?.ingress ?? []).flatMap(h =>
    (i.spec.rules?.flatMap(r => r.http.paths.map(p => p.path)) ?? ['/']).map(path => i.metadata.name + ' ' + h.hostname + path))),
  argocd: cluster('applications.argoproj.io').map(a => a.metadata.name),
  tailscale: Object.entries(serve.Web).flatMap(([host, config]) => Object.keys(config.Handlers).map(path => host + path)),
  compute: google('compute', 'instances', 'list'),
  sql: google('sql', 'instances', 'list')
}

if (process.argv[2] === '--local') {
  console.log(JSON.stringify(local))
  process.exit(0)
}

const baseline = process.argv[2] === '--snapshot' ? null : read('inventory')
const args = [read('config').account, local, baseline].map(x => JSON.stringify(x)).join(',')
console.log('async () => (' + discover.toString() + ')(cloudflare,accountId,' + args + ')')
