# Deploying Sleep Hometel

The app runs as **one Node server** that serves both the API (`/api`) and the web app, plus a **MySQL 8** database. In production you need:

- a server that stays on (a small VPS is enough: 1 CPU, 1–2 GB RAM),
- a domain name (for example `book.sleephometel.com`), with HTTPS in front,
- backups of the database and the `uploads/` folder.

The home-screen app (Add to Home Screen) only keeps working if the address never changes, so use a real domain, not a temporary tunnel link.

---

## Option A: Docker on a VPS (recommended)

On the server (Ubuntu with Docker installed):

```bash
git clone <your repo> sleep-hometel && cd sleep-hometel
cp .env.production.example .env
nano .env        # fill in MYSQL_ROOT_PASSWORD, DB_PASSWORD, JWT_SECRET
docker compose -f docker-compose.prod.yml up -d --build
```

Make each secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

The app now listens on `127.0.0.1:4000` on the server. It is not open to the internet until you add HTTPS (below).

### Load the database

**Moving your current data (rooms, photos, accounts, bookings).** On the PC that runs the system today:

```bash
docker exec bluehaven-mysql mysqldump -uroot -pdevpass --routines --triggers bookease > bookease.sql
```

Copy `bookease.sql` to the server, then:

```bash
docker compose -f docker-compose.prod.yml exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" bookease' < bookease.sql
docker compose -f docker-compose.prod.yml exec app npm run db:upgrade
```

Also copy any photos you uploaded yourself (anything in `backend/uploads/` besides the `sleephometel/` posters):

```bash
docker compose -f docker-compose.prod.yml cp backend/uploads/. app:/app/backend/uploads/
```

The accounts keep the passwords they have today.

**Or start empty:**

```bash
docker compose -f docker-compose.prod.yml exec app sh -c 'FORCE_WIPE=1 node src/scripts/migrate.js'
docker compose -f docker-compose.prod.yml exec app npm run create-superadmin -- yourname "Your Full Name" you@example.com
```

It prints a password once. Sign in, change it with the key button next to Sign out, then add the rooms, the owner and the agents from the app.

### HTTPS

Pick one:

- **Caddy** (simplest; gets the certificate for you). Install Caddy on the server and set `/etc/caddy/Caddyfile` to:

  ```
  book.sleephometel.com {
      reverse_proxy 127.0.0.1:4000
  }
  ```

  Point the domain's DNS `A` record at the server's IP, then `sudo systemctl reload caddy`.

- **Cloudflare Tunnel** (no open ports). Create a *named* tunnel for your domain in the Cloudflare dashboard and point it at `http://localhost:4000`. A named tunnel keeps its address; the quick `trycloudflare.com` links used for testing change every time.

### Updating to a new version

```bash
git pull
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml exec app npm run db:upgrade
```

`db:upgrade` only adds what is missing and is safe to run every time.

---

## Option B: without Docker (any Node 20 host)

```bash
npm run install:all
npm run build                       # builds web/dist
cd backend && cp .env.example .env  # set the values below
npm run db:upgrade                  # or a fresh install, see Option A
npm start
```

Required in `backend/.env`:

```
NODE_ENV=production
PORT=4000
DB_HOST=...  DB_PORT=3306  DB_USER=...  DB_PASSWORD=...  DB_NAME=bookease
JWT_SECRET=<48 random bytes, hex>
```

Keep the process running with `pm2` or a systemd service, and put Caddy or Nginx in front for HTTPS. The `backend/uploads/` folder must be on a persistent disk.

---

## What the server checks for you

- It refuses to start in production without a long random `JWT_SECRET`.
- `db:migrate` (erases everything) refuses on a database that already has accounts, unless `FORCE_WIPE=1`.
- `db:seed` (demo data and fake bookings) is disabled in production.
- `GET /api/health` returns `200` with `"db":"up"` when the app and the database are fine, and `503` otherwise. Point an uptime monitor at it.
- Other websites cannot call the API from a browser unless you list them in `CORS_ORIGINS`.

## Backups

Run daily on the server (for example from cron):

```bash
docker compose -f docker-compose.prod.yml exec -T db sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" --routines --triggers bookease' | gzip > backup-$(date +%F).sql.gz
docker compose -f docker-compose.prod.yml cp app:/app/backend/uploads ./uploads-backup
```

Keep copies off the server too.

## Before go-live checklist

- [ ] `.env` has real secrets and is not committed
- [ ] HTTPS works on the domain
- [ ] Every account has its own password (no shared or old passwords)
- [ ] `https://<domain>/api/health` shows `"db":"up"`
- [ ] A test booking, payment and receipt print work
- [ ] Daily backups run and one backup has been restored as a test
- [ ] Add to Home Screen on a phone shows the Sleep Hometel logo
