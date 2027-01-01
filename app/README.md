# <img src="public/icon.svg" width="40" alt=""> Finderscope

A start page for the apps you use. Add them, pick icons, arrange folders and favorites, and find anything by typing a few letters. It works offline, and every change can be undone.

## Use it on one device

Open [the hosted page](https://kostagorod.github.io/finderscope/). Your list is saved in that browser and sent nowhere. The ⋯ menu exports and imports it as a file.

## Sync your devices

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/KostaGorod/finderscope/tree/main/app)

The button copies this folder to your GitHub account and sets up the page and its database in your Cloudflare account. It asks for one thing, `OWNER_PASSWORD`. Use at least 12 characters, and keep it in your password manager.

Open the page, choose **Sign in** and enter that password. Do the same on your other devices. To bring a list you already have, export it from the old page and import it here.

To deploy from a terminal instead:

```sh
cd app
npx wrangler deploy
npx wrangler secret put OWNER_PASSWORD
```

Until the password is set, the page shows nothing and accepts no changes.

## Who can see it

The page is private at first, so visitors only see a sign-in button. Under **⋯ → Sharing and devices**, you can let anyone with the link look. They can search and open apps, but only you and your agents can change anything. **Preview as a visitor** shows what they see.

The same window lists every signed-in device and agent. Removing one signs it out the next time it syncs.

To use Cloudflare Access instead of the password, put the Worker behind an Access application and set `OWNER_EMAIL` to your address.

## Agents

Add an agent under **⋯ → Sharing and devices**. You get two lines with its address and key. With those set, [agent.mjs](agent.mjs) reads and changes the list. It needs Node 22.9 or later.

```sh
node agent.mjs list
node agent.mjs add grafana.example.com --name Grafana --folder Work/Monitoring --icon graph --star
node agent.mjs rename Work/Monitoring Dashboards
node agent.mjs undo 12
```

`node agent.mjs help` shows every command. Agents can't add keys or change who sees the page. What they did is under **⋯ → Recent changes**, each with an Undo button.

Without Node, send the same changes over HTTP. [list.js](public/list.js) describes the format.

```sh
curl "$FINDERSCOPE_URL/api/list" -H "Authorization: Bearer $FINDERSCOPE_KEY"
curl "$FINDERSCOPE_URL/api/changes" -H "Authorization: Bearer $FINDERSCOPE_KEY" -H 'Content-Type: application/json' \
  -d '{"changes":[{"id":"any-unique-text","op":{"type":"app.add","app":{"id":"grafana","name":"Grafana","url":"https://grafana.example.com/"}}}]}'
```

## How sync works

Each device saves a change locally first, then sends it. Changes made offline wait and go out later. The server applies them in the order they arrive, so if two devices change the same thing, the last one wins. An open page checks for news every 20 seconds and when you return to it.

Your list is stored readable in your own D1 database. Don't put passwords or tokens in links or notes.
