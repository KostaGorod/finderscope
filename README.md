# My apps

A private start page for the apps you run. Search it, browse folders, and star the ones you use. It's one Cloudflare Worker behind Cloudflare Access, and only one Google account can open it. It has no npm dependencies.

<p>
  <img width="31%" src="docs/screenshots/home.png" alt="Home screen with favorites, search and folders">
  <img width="31%" src="docs/screenshots/edit.png" alt="Editing favorites by tapping stars">
</p>

The apps in the screenshots and in this repo are examples.

## Keep your copy private

Your `catalog.json` and `config.json` will list your services and account IDs. Copy this code into a private repository before you fill them in. A GitHub fork of a public repository is public too.

## Set it up

You need Node 24, a domain on Cloudflare, and Cloudflare Access with Google as a login method.

1. In Access, create a reusable Allow policy. Include only your email address and require the Google login method.
2. Create a self-hosted Access application for the page's hostname, such as `apps.example.com`. Attach only that policy and allow only Google. Do this before the first upload.
3. Create an empty Worker. Make that hostname its only custom domain, then turn off `workers.dev` and preview URLs.
4. Create a D1 database named `launcher-favorites` and run [schema.sql](schema.sql) on it once.
5. Put your account, email, login method, policy, hostname, Worker, application and database values in `config.json`.
6. Create a Cloudflare API token for your account that can edit Workers Scripts, and read D1 and Access apps and policies.

Then publish.

```sh
export CLOUDFLARE_API_TOKEN=...
node deploy.mjs --dry-run   # checks Cloudflare, changes nothing
node deploy.mjs
```

`deploy.mjs` uploads only when the page changed, then reads Cloudflare back to confirm. It refuses to publish if the login rule allows anyone else, or if `workers.dev`, preview URLs or another custom domain is on. Uploading the Worker is the only write it can make.

## Add, change or remove an app

Edit `catalog.json`, run `node validate.mjs`, and publish. To remove an app, delete its entry.

| Field | Meaning |
| --- | --- |
| `name` | Required. Text after ` · ` becomes the description. Must be unique within its folder. |
| `url` | Required, `https://`. No duplicates, no `#fragment`, and no query parameters except `project` and `tab`. |
| `tags` | Required. Use tags listed in `config.json`. `Tailscale` shows a reminder that the link needs your tailnet. |
| `folder` | `Monitoring/Staging` makes nested folders. Without it, the first tag is the folder. |
| `label` | Shorter title. It also hides the description. Search still finds `name`. |
| `favorite` | Starred by default until you save your own stars. Lower numbers come first. |
| `id` | What a star is saved under. Defaults to `url`. |

If you change the URL of an app without an `id`, add `"id"` with the old URL or its star is lost.

## Favorites

Stars live in D1 and sync between your devices. An open page picks up changes within 30 seconds, or when you switch back to it. If two devices change the same star, the last one wins. Offline changes wait in the browser until you reconnect.

## Tests

`node --test` runs the unit tests. `node checks/mobile.mjs` tests the page in Chromium at phone size and needs Playwright.

## License

[MIT](LICENSE)
