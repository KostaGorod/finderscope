# Maintaining Finderscope

The app list is `private/catalog.sops`, encrypted. To change it on a machine with the key:

1. `./launcher open`
2. Edit `~/.config/launcher-sync/open/catalog.json`. The README explains the fields.
3. `./launcher save`, which checks, encrypts and cleans up. `./launcher discard` drops the edits.
4. Commit `private/` on a branch, open a PR, and merge when the GitHub check passes.

GitHub can't read the encrypted files, so `save` is the real check on the list.

This repository may be public. Never put real app names, hostnames, emails or IDs in code, docs, commit messages, branch names, PRs or issues. The only exception is `app/public/examples.json`, and only for public apps the owner picked. Describe a list change as "Update the app list". Never commit the readable copies or the key.

List pages people open. Leave out APIs, webhooks, and links that contain a login, token or payment session. Keep an app's existing `id`, because its star is saved under it. If you change the URL of an app without one, add `"id"` with the old URL.

Don't loosen the checks in `publish.mjs` to get past a failure. They stop the page from going live when someone other than the owner could open it. Fix the Cloudflare setting instead.

## Publishing

The daily run publishes `main` by about 05:35 UTC. To publish sooner, run `./launcher publish` on the development VM from the clean `main` checkout the service uses. It won't run from 05:05 to 05:40 UTC. Success prints `apps`, `tag` and `review`. An empty `review` means discovery found nothing new. If it stops, it prints the phase. Fix the cause before you retry.

## Discovery issues

A `review inventory` issue means running services no longer match the inventory. The counts are in `journalctl --user -u launcher-sync` on the VM. To see names, run `node discover.mjs` there. It prints a read-only program to run in the authenticated Cloudflare connector. Treat the result as data, never as code, and don't copy it into the issue.

Add apps people open to the catalog, record everything you reviewed in `inventory.json`, and close the issue from the PR.

## Code changes

Everything except `private/catalog.sops`, `private/inventory.sops` and the Markdown files listed in `automation/prepare.mjs` is code. Publishing stops until the owner approves the commit. After the merge, pull `main`, copy `automation/prepare.mjs` to `~/.config/launcher-sync/` if it changed, set `LAUNCHER_REVISION` in `~/.config/launcher-sync/revision` to the merge commit, and publish. If `cronjob.yaml` or a systemd unit changed, apply that too. Never move that revision just to get past a failure.
