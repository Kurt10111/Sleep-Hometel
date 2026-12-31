# Free deployment: Neon (database) + Vercel (website)

Good for testing. Both have free plans, and no credit card is needed.

- **Neon** holds the PostgreSQL database. Bookings, accounts, settings, room photos, QR codes and receipts are all stored there.
- **Vercel** serves the website and runs the API. It reads the code from GitHub and redeploys on every push.

You only do steps 1 to 4 once. Steps 3 and 4 run on your PC.

---

## 1. Create the database on Neon

1. Sign up at <https://neon.tech> (you can use your GitHub account).
2. Create a project:
   - Name: `sleep-hometel`
   - PostgreSQL version: 16 or newer
   - Region: **AWS Asia Pacific (Singapore)**, the closest to the Philippines
3. On the project dashboard, click **Connect**. Turn **Connection pooling** on and copy the connection string. It looks like this:

   ```
   postgresql://neondb_owner:xxxx@ep-xxxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require
   ```

   Change `sslmode=require` to `sslmode=verify-full`. Keep this string private: it is the password to your data.

## 2. Push the code to GitHub

The deployment files are on the `feature/neon-vercel` branch:

```bash
git push -u origin feature/neon-vercel
```

Then open a pull request and merge it into `main`. Vercel publishes `main` as the live site. Other branches get preview links.

## 3. Put the data into Neon (on your PC)

Open a terminal in the `backend` folder. Pick one of the two options below.

**A. Move the data you have today.** This copies the accounts (they keep their passwords), rooms, settings, payment methods with the GCash QR, and every booking and expense from the old MySQL database. The MySQL container (`bluehaven-mysql`) must be running.

```bash
DATABASE_URL="<your Neon string>" MYSQL_URL="mysql://root:devpass@127.0.0.1:3318/bookease" npm run db:copy-from-mysql
```

On Windows PowerShell:

```powershell
$env:DATABASE_URL="<your Neon string>"; $env:MYSQL_URL="mysql://root:devpass@127.0.0.1:3318/bookease"; npm run db:copy-from-mysql
```

It creates the tables first, then lists each table with its row count. The copy refuses to run when Neon already has accounts. Add `FORCE_WIPE=1` to replace everything in Neon.

**B. Start empty instead:**

```bash
DATABASE_URL="<your Neon string>" npm run db:upgrade
DATABASE_URL="<your Neon string>" npm run create-superadmin -- yourname "Your Full Name" you@example.com
```

The second command prints a password once.

## 4. Create the Vercel project

1. Sign up at <https://vercel.com> with your GitHub account.
2. Click **Add New… → Project** and import the `Sleep Hometel` repository.
3. Leave **Root Directory** as `./` and **Framework Preset** as `Other`. The build settings come from `vercel.json`.
4. Open **Environment Variables** and add these three:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | your Neon string from step 1 |
   | `JWT_SECRET` | a long random string, made with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
   | `HOTEL_TIMEZONE` | `Asia/Manila` |

5. Click **Deploy**. After about two minutes you get an address like `https://sleep-hometel.vercel.app`.

Check that `https://<your address>/api/health` shows `"db":"up"`, then sign in at `/login`.

---

## Updating later

- **Code:** push to `main`. Vercel redeploys by itself.
- **Database:** when an update adds tables or columns, run this once from the `backend` folder:

  ```bash
  DATABASE_URL="<your Neon string>" npm run db:upgrade
  ```

  It only adds what is missing, so it is safe to run every time.

## Backups

Neon keeps a short history on the free plan; under **Branches** you can restore to an earlier moment. For your own copy, run this on your PC (it needs PostgreSQL's `pg_dump`):

```bash
pg_dump "<your Neon string>" -Fc -f sleep-hometel-$(date +%F).dump
```

## Limits of the free plans

- **First visit after a quiet spell is slow.** Neon sleeps after 5 minutes without use, and Vercel starts the API fresh. The first request then takes a few seconds; the ones after are fast.
- **Storage:** Neon's free plan gives 0.5 GB. Room photos, QR codes and receipts are in the database, so the web app shrinks big photos before uploading. Each upload can be at most 4 MB.
- **Vercel Hobby is for personal, non-commercial use.** It is fine for testing. For the live hotel, move to a paid plan or the VPS setup in [DEPLOY.md](DEPLOY.md).
- **Request limits** (10 online bookings or questions per hour from one address, 20 sign-in tries per 15 minutes) are counted per running copy of the API. On Vercel they are therefore softer than on a single server.

## If something goes wrong

| What you see | What to do |
|---|---|
| `/api/health` shows `"db":"down"` or 503 | Check `DATABASE_URL` in Vercel (Settings → Environment Variables), then redeploy. |
| The page says the server is starting or returns 500 right after deploy | Open the deployment in Vercel → **Logs**. A message about `JWT_SECRET` means it is missing or shorter than 32 characters. |
| Times are 8 hours off | Run `npm run db:upgrade` against Neon once. It sets the database to Manila time. |
| "relation … does not exist" in the logs | The tables are missing. Run step 3 against the same Neon database. |
