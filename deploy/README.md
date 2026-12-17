# Self-hosted calculator with groups

The GitHub Pages build stays as it is (no groups). This folder runs the same app with groups on an own server:
`server/server.mjs` serves the build made by `npm run build:groups` and syncs group workspaces over WebSocket
(`/api/ws`), stored in SQLite (`node:sqlite`, Node 22.13+). Group codes are 10 characters (`K7QMX-4PR9T`); anyone with
the code can read and change the group. Groups unused for 180 days are deleted.

Setup on a Debian server with nginx and certbot (once, as root):

```sh
curl -fsSLO https://raw.githubusercontent.com/felixstaude/foundry-calculator/main/deploy/setup.sh
sudo bash setup.sh          # DOMAIN=… PORT=… to change foundry.felixstaude.de / 3200
```

It creates the user `foundrycalc`, clones the repo to `/home/foundrycalc/app`, installs
`foundry-calc.service` (node on 127.0.0.1:3200), a timer that deploys new commits on `main` every 5 minutes
(`deploy/update.sh`, no root needed), a daily database backup to `/home/foundrycalc/backups` (14 kept), and the nginx
site with HTTPS. Logs: `journalctl -u foundry-calc -u foundry-calc-update`.

Sync format: see `src/sync/codec.ts`. Each op sets or deletes one key; the server applies ops in arrival order
(last write wins per key) and forwards them to the other members.
