# Daily publishing from a cluster

This is how I publish. You don't need it to use the page. Set up Cloudflare and the key first, as described in the [README](../README.md).

## Cloudflare login on the VM

```sh
npm install --prefix "$HOME/.config/launcher-sync" --save-exact cf@1.4.0
"$HOME/.config/launcher-sync/node_modules/.bin/cf" auth create launcher --no-browser --device --scopes account:read access-app.read workers-scripts.read workers-scripts.write workers-routes.read argotunnel.read pages.metadata_read d1.metadata_read workers-r2.metadata_read dns.read zone.read
```

Approve the prompt for the right account only. `automation/prepare.mjs` checks for exactly these scopes. Run the second command again if the login expires or is revoked.

The script reads the CLI's own profile file, so check that format before upgrading `cf`. The CLI renews a login only after it expires. When less than 17 minutes remain, the script marks it expired to force a renewal.

## Daily job

1. On the VM, clone the repository over HTTPS and keep that checkout on a clean `main`. Log in to `gh`, `kubectl`, `gcloud` and Tailscale.
2. Set `WorkingDirectory` in the installed `launcher-sync.service` to the checkout. Copy [settings.example.json](../automation/settings.example.json) to `~/.config/launcher-sync/settings.json` and fill it in. `sops` and `kubectl` are full paths, `server` is the cluster address, and `gcloud` is a read-only configuration name.
3. Create the `access-launcher` namespace with restricted Pod Security and apply [cronjob.yaml](../automation/cronjob.yaml). It starts suspended.
4. Copy `automation/prepare.mjs` to `~/.config/launcher-sync/`. Next to it, create `revision` containing `LAUNCHER_REVISION=` and the full commit SHA you reviewed.
5. Copy `launcher-sync.service` and `launcher-sync.timer` from `automation/` to `~/.config/systemd/user/`, then run `systemctl --user daemon-reload` and `loginctl enable-linger` so the timer runs while you are logged out.
6. Run `./launcher publish`. When it succeeds, unsuspend the CronJob and run `systemctl --user enable --now launcher-sync.timer`.

The timer runs at 05:25 UTC and the CronJob at 05:30. To pause the daily run, run `systemctl --user disable --now launcher-sync.timer` and suspend the CronJob.

The VM decrypts the data and passes it to the pod, so the age key never leaves the VM. The pod gets a copy of the files and a Cloudflare token that lasts at most an hour. The script deletes that token from the cluster after each run. If the VM dies mid-run, delete the `launcher-cloudflare` Secret yourself. The pod has no GitHub, Google, Tailscale or Kubernetes credentials, and its code refuses every Cloudflare write except uploading the Worker.

## Tests

`./launcher check` runs the example check and the unit tests. `node checks/mobile.mjs` tests the page in Chromium at phone size and needs Playwright.
