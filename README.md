# <img src="docs/icon.svg" width="40" alt=""> Finderscope

A private start page for the apps you run. It's named after the small scope on top of a telescope that helps you aim: it shows you where an app is, and each app still handles its own login. Search it, browse folders, and star the ones you use. It's one Cloudflare Worker behind Cloudflare Access, and only one Google account can open it. It has no npm dependencies.

**[Try the demo](https://kostagorod.github.io/finderscope/)**. It runs entirely in your browser and works offline. Add apps, pick icons, arrange folders, and export or import the whole list as a file.

<p>
  <img width="31%" src="docs/screenshots/home.png" alt="Home screen with favorites, search and folders">
  <img width="31%" src="docs/screenshots/edit.png" alt="Editing favorites by tapping stars">
</p>

The screenshots show made-up data.

## The demo

[app/](app/) is a version that runs entirely in your browser. You can add apps, pick icons and arrange folders there, and it keeps your list on that device. It has no server, login or build step.

The rest of this page describes the version I use every day. Its list is one encrypted file that agents and scripts update.

## Where the private data is

The code is public. The real app list, settings and inventory are in `private/`, encrypted with [SOPS](https://getsops.io) and [age](https://age-encryption.org). Only someone with the age key can read them. File sizes, edit dates and the public key are visible.

Every version ever pushed stays in the Git history, so a leaked key opens all of them. Changing the key later protects only new versions. Passwords and API tokens don't belong in these files.

## Use it yourself

You need Node 24, `sops`, `age`, a domain on Cloudflare, and Cloudflare Access with Google as a login method.

1. In Access, create a reusable Allow policy. Include only your email address and require the Google login method.
2. Create a self-hosted Access application for the page's hostname, such as `apps.example.com`. Attach only that policy and allow only Google. Do this before the first upload.
3. Create an empty Worker. Make that hostname its only custom domain, then turn off `workers.dev` and preview URLs.
4. Create a D1 database named `launcher-favorites` and run [schema.sql](schema.sql) on it once.
5. Create a key and replace my data with the examples.

   ```sh
   mkdir -p -m 700 ~/.config/launcher-sync/open
   age-keygen -o ~/.config/launcher-sync/age.key
   rm private/*.sops
   cp example/*.json ~/.config/launcher-sync/open/
   ```

   Put the public key it prints in `.sops.yaml`, and back up `age.key` somewhere safe.
6. In `~/.config/launcher-sync/open/`, put your Cloudflare values in `config.json` and your apps in `catalog.json`. Then run `./launcher save`.
7. Create a Cloudflare API token that can edit Workers Scripts, and read D1 and Access apps and policies. Then publish.

   ```sh
   export CLOUDFLARE_API_TOKEN=...
   node deploy.mjs --dry-run   # checks Cloudflare, changes nothing
   node deploy.mjs
   ```

Publishing uploads only when the page changed, then reads Cloudflare back to confirm. It refuses if the login rule allows anyone else, or if `workers.dev`, preview URLs or another custom domain is on. Uploading the Worker is the only write it can make.

I publish with a daily job on a Kubernetes cluster instead of step 7. [docs/setup.md](docs/setup.md) covers that.

## Add, change or remove an app

1. Run `./launcher open`. It puts readable copies in `~/.config/launcher-sync/open/`, outside the repo.
2. Edit `catalog.json` there. To remove an app, delete its entry.
3. Run `./launcher save`. It names any mistake, encrypts the files and deletes the readable copies.
4. Commit `private/` and publish.

| Field | Meaning |
| --- | --- |
| `name` | Required. Text after ` · ` becomes the description. Must be unique within its folder. |
| `url` | Required, `https://`. No duplicates, no `#fragment`, and no query parameters except `project` and `tab`. |
| `tags` | Required. Use tags listed in `config.json`, which also sets the folder order and icons. `Tailscale` shows a reminder that the link needs your tailnet. |
| `folder` | `Monitoring/Staging` makes nested folders. Without it, the first tag is the folder. |
| `label` | Shorter title. It also hides the description. Search still finds `name`. |
| `favorite` | Starred by default until you save your own stars. Lower numbers come first. |
| `icon` | An icon name from `symbols` in `directory.js`. Without it, the name or folder picks one. |
| `id` | What a star is saved under. Defaults to `url`. |

If you change the URL of an app without an `id`, add `"id"` with the old URL or its star is lost.

## Auto sync

Every morning a job compares what's running with a saved inventory, then publishes the list.

```mermaid
flowchart LR
  A[Argo CD, Kubernetes,<br>Tailscale, Google Cloud] --> V[Timer on a VM<br>05:25 UTC]
  G[Encrypted list<br>and inventory in Git] --> V
  V --> J[Kubernetes job<br>05:30 UTC]
  C[Cloudflare Pages, Workers,<br>DNS, tunnels, Access] --> J
  J -->|page changed| P[Publish the page]
  J -->|services changed| I[GitHub issue]
  I --> R[An agent or I<br>update the list]
  R --> G
```

| Where it looks | What it notices | How |
| --- | --- | --- |
| Argo CD | Applications | `kubectl get applications` |
| Kubernetes | Ingress hosts and paths | `kubectl get ingress` |
| Tailscale | Addresses the VM serves | `tailscale serve status` |
| Cloudflare | Pages projects and their domains, Workers with their domains and routes, Access apps, tunnel hostnames, DNS names, D1 databases, R2 buckets | Cloudflare API, read-only |
| Google Cloud | Virtual machines and SQL databases | `gcloud`, read-only |

It doesn't add or remove apps by itself. Most of what it finds is an API, a database or a DNS record, not a page someone opens. The issue says only that something changed, because this repo is public. An agent then finds out what, updates the list and inventory, and closes the issue.

[discover.mjs](discover.mjs) reads everything except Cloudflare, on the VM. [inventory.mjs](inventory.mjs) reads Cloudflare and makes the comparison. To watch something else, add it to one of them and to `sources` in [validate.mjs](validate.mjs). [docs/setup.md](docs/setup.md) explains how to install the timer and the job.

## Favorites

Hold an app, or right-click it, to copy or share its link, star it, move it to the front of your favorites or go to its folder.

Stars live in D1 and sync between your devices. An open page picks up changes within 30 seconds, or when you switch back to it. If two devices change the same star, the last one wins. Offline changes wait in the browser until you reconnect.

## Tests

`./launcher check` runs the unit tests on the example data. `node checks/mobile.mjs` tests the page in Chromium at phone size, and `node checks/app.mjs` tests the demo. Both need Playwright. GitHub publishes [app/](app/) after each merge to `main`.

## License

[MIT](LICENSE). The heading font, Space Grotesk, uses the [SIL Open Font License](heading-font-license.txt).
