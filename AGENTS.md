# Maintaining Finderscope

If `AGENTS.local.md` exists, read it too. It holds notes for this machine and is never committed.

The app list is `private/catalog.sops`, encrypted. To change it on a machine with the key:

1. `./launcher open`
2. Edit `~/.config/finderscope/open/catalog.json`. The README explains the fields.
3. `./launcher save`, which checks, encrypts and cleans up. `./launcher discard` drops the edits.
4. Commit `private/` on a branch, open a PR, and merge when the GitHub check passes.
5. `./launcher publish`

GitHub can't read the encrypted files, so `save` is the real check on the list.

This repository is public. Never put real app names, hostnames, emails or IDs in code, docs, commit messages, branch names, PRs or issues. The only exception is `app/examples.json`, and only for public apps the owner picked. Describe a list change as "Update the app list". Never commit the readable copies or the key. Don't describe how the owner hosts or updates their own page.

List pages people open. Leave out APIs, webhooks, and links that contain a login, token or payment session. Keep an app's existing `id`, because its star is saved under it. If you change the URL of an app without one, add `"id"` with the old URL.

Don't loosen the checks in `publish.mjs` to get past a failure. They stop the page from going live when someone other than the owner could open it. Fix the Cloudflare setting instead.
