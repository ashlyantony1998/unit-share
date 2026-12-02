# UnitShare

Shared-apartment electricity logger and bill splitter. One small Node server (no npm dependencies, built-in SQLite) serves the mobile web app and its API.

- Real accounts: email and password, hashed with scrypt, signed 30-day login tokens.
- Every apartment is isolated. The server checks membership on every request, so a resident can only change their own usage and payments, and only the admin can enter bills, edit tariffs and appliances, or remove residents.
- One container, one SQLite file in a volume.

Needs Node 22.13 or newer (the Docker image uses Node 22).

## Run it on your machine

```
npm start
```

Open http://localhost:3000. Data is stored in `./data`.

## Deploy with Docker and automatic HTTPS (any VPS)

You need a server with Docker, ports 80 and 443 open, and a domain whose DNS A record points at it.

```
cp .env.example .env      # set DOMAIN and JWT_SECRET (openssl rand -hex 32)
docker compose up -d --build
```

Caddy gets and renews the certificate by itself. The app is only reachable through it.

## Deploy on Render

Push this folder to a Git repository, then in Render choose New, Blueprint and select it. `render.yaml` sets up the Docker service and a 1 GB disk for the database. Render's paid plan is needed for the disk, which is what keeps your data across deploys.

## Deploy on Railway or Fly.io

Both build the `Dockerfile` as is. Three things matter:
1. Mount a persistent volume at `/data`.
2. Set `TRUST_PROXY=1` so rate limiting sees real client addresses.
3. Set `JWT_SECRET` to a long random value.

## Settings (environment variables)

| Name | Default | Purpose |
|---|---|---|
| `PORT` | 3000 | Port to listen on |
| `DATA_DIR` | `./data` (`/data` in Docker) | Where the database lives |
| `JWT_SECRET` | generated into `DATA_DIR/.secret` | Signs login tokens. Changing it signs everyone out |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy so client IPs and HTTPS are detected |

## Backups

```
docker compose exec app node scripts/backup.js /data/backup-$(date +%F).db
```

Copy the file off the server. Without Docker: `npm run backup`. Restore by stopping the app and replacing `unitshare.db` in the data folder with the backup (delete any `unitshare.db-wal` and `unitshare.db-shm` files next to it).

## Forgotten passwords

There is no email reset, because the app has no mail service. As the person running the server:

```
docker compose exec app node scripts/reset-password.js someone@example.com "new password"
```

## Changing the app

The browser app's source is in `frontend/`. After editing `app.jsx`:

```
cd frontend && npm install && npm run build
```

That rewrites `public/`. The Docker image copies `public/`, so rebuild the image afterwards.

## Billing cycles and KSEB

See `docs/BILLING-METHOD.md` (how bills are split, with a worked example) and `docs/KSEB-TARIFF-RESEARCH.md` (tariff sources and what is not computed).

## Tests

Unit tests (no server needed): `npm run test:unit`. API tests, with the server running: `BASE=http://localhost:3000 npm test`. A browser test of the cycle screens is in `scripts/e2e-cycles.js` (needs Playwright). The API tests check sign-up and login, apartment isolation, who may change what, input validation, request size limits and login throttling. Run it against a throwaway data folder, since it creates accounts.

## Limits worth knowing

- Sign-up is open to anyone who can reach the site. Accounts alone grant no access to any apartment. Joining needs the 6-character code.
- The invite code is the only thing protecting an apartment from new members. The admin can remove a resident from Profile.
- Failed logins are throttled per email and per IP. Other abuse protection (CAPTCHA, email verification) is not included.
- Data is a single SQLite file, which comfortably handles many apartments on one small server. It is not built for multiple app servers.
- Not included: email or push notifications, bill image uploads, PDF or Excel export (CSV works), time-of-day tariff calculation.
