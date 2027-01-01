# Maintaining My apps

`catalog.json` is the whole app list. The README explains its fields. After any change, run `node validate.mjs` and `node --test`.

List pages people open. Leave out APIs, webhooks, and links that contain a login, token or payment session. Keep an app's existing `id`, because its star is saved under it.

Don't loosen the checks in `publish.mjs` to get past a failure. They stop the page from going live when someone other than the owner could open it. Fix the Cloudflare setting instead.

Keep real hostnames, emails and account IDs out of any public copy.
