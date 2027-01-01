# <img src="public/icon.svg" width="40" alt=""> Finderscope

A start page for the apps you use. Add them, pick icons, arrange folders and favorites, and find anything by typing a few letters. It works offline, and every change can be undone.

## Use it on one device

Open [the hosted page](https://kostagorod.github.io/finderscope/). Your list is saved in that browser and sent nowhere. The ⋯ menu exports and imports it as a file.

## Put it online

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/KostaGorod/finderscope/tree/main/app)

The button copies this folder to your GitHub account and sets up the page and its database in your Cloudflare account. It asks for one thing, a `PASSWORD` of at least 12 characters.

**Anyone with the link can look at the page. Changing it takes the password.** Tap the pencil and enter it once on each device you edit from. To make the page private, choose **Hide from visitors** in the ⋯ menu. Then looking takes the password too.

To deploy from a terminal instead:

```sh
cd app
npx wrangler deploy
npx wrangler secret put PASSWORD
```

To use Cloudflare Access instead, put the Worker behind an Access application and set `OWNER_EMAIL` to your address.

## Let agents and scripts update it

Put the address and password in `~/.config/finderscope.env`, readable only by you (`chmod 600`).

```sh
FINDERSCOPE_URL=https://your-page.example.com
FINDERSCOPE_PASSWORD=...
FINDERSCOPE_NAME=Claude
```

Every agent and script on that machine can then use [agent.mjs](agent.mjs). It needs Node 22.9 or later.

```sh
node agent.mjs list
node agent.mjs add grafana.example.com --name Grafana --folder Work/Monitoring --icon graph --star
node agent.mjs remove Grafana
node agent.mjs undo 12
```

`add` is safe to repeat. If the address is already listed, it updates that app or does nothing, so a script can run it every day. `node agent.mjs help` shows every command.

**⋯ → Recent changes** shows who changed what, with an Undo button for each. `FINDERSCOPE_NAME` is the name that appears there.

Without Node, send changes over HTTP. [list.js](public/list.js) describes the format.

```sh
curl "$FINDERSCOPE_URL/api/changes" -H "Authorization: Bearer $FINDERSCOPE_PASSWORD" -H 'Content-Type: application/json' \
  -d '{"changes":[{"id":"any-unique-text","op":{"type":"app.add","app":{"id":"grafana","name":"Grafana","url":"https://grafana.example.com/"}}}]}'
```

## How sync works

Each device saves a change locally first, then sends it. Changes made offline wait and go out later. The server applies them in the order they arrive, so if two devices change the same thing, the last one wins. An open page checks for news every 20 seconds and when you return to it.

Your list is stored readable in your own D1 database. Don't put passwords or tokens in links or notes.
