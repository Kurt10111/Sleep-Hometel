# SleepHomeTel: Booking, Expense & Sales Management

Full-stack system for a small hotel / rental business.

| Part | Stack | Folder |
|---|---|---|
| API | Node.js 20 + Express, PostgreSQL 16 / Neon (`pg`), JWT, zod | [`backend/`](backend) |
| Web | React 18 + Vite, React Router, Recharts | [`web/`](web) |
| Mobile | React Native (Expo SDK 52), React Navigation | [`mobile/`](mobile) |
| Database | PostgreSQL schema, triggers, reference data | [`database/schema.sql`](database/schema.sql) |

Black, white & purple theme throughout: white pages and off-white cards, a near-black sidebar and headings, purple buttons, highlights and charts, and soft lavender badges.

---

## Quick start

### 1. PostgreSQL

Use a free [Neon](https://neon.tech) database, any PostgreSQL 14+ server, or start one with Docker:

```bash
docker compose up -d          # PostgreSQL on localhost:5434, password "devpass"
```

### 2. API

```bash
cd backend
cp .env.example .env          # set DATABASE_URL and JWT_SECRET
npm install
npm run db:migrate            # fresh install only: creates the tables and triggers (refuses if accounts exist; FORCE_WIPE=1 to erase)
npm run db:seed               # demo users, 6 rooms with photos, ~14 months of bookings/expenses
npm run db:upgrade            # existing database: add new columns/tables WITHOUT deleting data (safe to re-run)
npm run dev                   # http://localhost:4000/api
```

Checks:

```bash
npm test                      # unit tests: overlap rule, dates, report windows, database adapter, schema
npm run smoke                 # 202 end-to-end checks against the running API (RBAC, double-booking, races, reports)
```

### 3. Web

```bash
cd web
npm install
npm run dev                   # http://localhost:5173  (proxies /api to :4000)
```

- `/`: public room showcase and inquiry form, no login needed
- `/login`: staff sign-in; each role is routed to its own dashboard at `/app/...`

For production, the API serves the built web app itself (same address, no CORS). See [docs/DEPLOY.md](docs/DEPLOY.md) for a VPS, or [docs/DEPLOY-VERCEL.md](docs/DEPLOY-VERCEL.md) for the free Neon + Vercel setup.

Moving from the old MySQL database: `npm run db:copy-from-mysql` (in `backend/`) copies every row and uploaded image into PostgreSQL. See the Vercel guide, step 3.

### 4. Mobile (Expo)

```bash
cd mobile
cp .env.example .env          # EXPO_PUBLIC_API_URL=http://<your computer's LAN IP>:4000
npm install
npm start                     # scan the QR code with Expo Go
```

A phone cannot reach `localhost` on your computer. Use the LAN IP (`ipconfig` on Windows), or `http://10.0.2.2:4000` from the Android emulator. Add the Expo origin to `CORS_ORIGINS` in `backend/.env` only if you use Expo web.

---

## Demo accounts

All use the password **`Password123!`** (change `SEED_PASSWORD` before seeding to use another one).

| Role | Username | Email |
|---|---|---|
| Superadmin | `superadmin` | superadmin@sleephometel.test |
| Owner | `owner` | owner@sleephometel.test |
| Admin | `admin` | admin@sleephometel.test |
| Agent (10% commission) | `agent` | agent@sleephometel.test |
| Agent (8% commission) | `agent2` | agent2@sleephometel.test |

---

## Roles & permissions

Permissions are stored per role (`roles.permissions` JSON). The API checks them in `requirePermission(...)` middleware, the web app uses the same names for route guards and menus, and the Superadmin can edit them under **Settings → Role permissions**. The user and role are reloaded on every request, so a deactivation or permission change takes effect immediately.

| Capability | Superadmin | Owner | Admin | Agent |
|---|:-:|:-:|:-:|:-:|
| Manage user accounts, permissions, settings, audit log | ✓ | | | |
| View staff list | ✓ | ✓ | | |
| Sales & net profit reports | ✓ | ✓ | ✓ (can be revoked) | |
| Expenses: view / log / edit / delete | ✓ | ✓ | ✓ | |
| Rooms, photos and pricing | ✓ | ✓ | ✓ | view only |
| All bookings, approve, check-in/out, payments | ✓ | ✓ | ✓ | |
| Guest inquiries (review, convert) | ✓ | ✓ | ✓ | |
| Create bookings & check availability | ✓ | ✓ | ✓ | ✓ (as pending, credited to self) |
| See / edit / cancel bookings | all | all | all | **own only**, while pending |
| Public showcase & inquiry | everyone, no login | | | |

Agents never receive expense data, profit reports or other agents' guest names. Even the availability timeline shows another agent's booking as "Reserved".

---

## Double-booking prevention

Three layers, all in [`backend/src/services/bookingService.js`](backend/src/services/bookingService.js) and [`database/schema.sql`](database/schema.sql):

1. **Row lock.** Every booking write runs in a transaction that first locks the room: `SELECT ... FROM rooms WHERE id = ? FOR UPDATE`. Concurrent requests for the same room queue on that lock.
2. **Overlap check under the lock.** The service then looks for an active booking (`pending`, `confirmed`, `checked_in`) where
   `existing.check_in < new.check_out AND existing.check_out > new.check_in`.
   Intervals are half-open, so a 12:00 check-out followed by a 14:00 (or 12:00) check-in on the same day is allowed. A late check-out at 15:00 that runs into a 14:00 arrival is rejected.
3. **Database trigger.** A `BEFORE INSERT OR UPDATE` trigger on `bookings` repeats the overlap test and raises a `DOUBLE_BOOKING` error. This catches any write that bypasses the API, such as a manual SQL insert.

Pending bookings hold the room. That covers agent bookings waiting for approval. Public inquiries do **not** hold a room. They become bookings only when staff convert them, through the same locked path, so approving an inquiry can never double-book. The UI also checks availability live as dates are typed (`GET /api/bookings/check-availability`), and the server re-checks on submit.

Verified by `npm run smoke`: 8 parallel requests for the same free slot produce exactly 1 booking and 7 × `409 DOUBLE_BOOKING`, and a raw SQL insert is blocked by the trigger.

---

## Sales & profit

- **Gross sales** is the `total_amount` of bookings that are `confirmed`, `checked_in` or `checked_out`, counted on their check-in date.
- **Expenses** is the sum of `expenses.amount` by `expense_date`.
- **Net profit** is gross sales minus expenses. Margin is net divided by gross.
- **Cash collected** comes from the `payments` ledger (down payments, balances, refunds), so receivables are visible.
- Periods are **daily** (14-day trend), **weekly** (Monday-based, 12 weeks), **monthly** (12 months) and **annual** (12 months of the year).
- Breakdowns cover expenses by category, bookings and commission by agent, and sales by room.

---

## API reference (all under `/api`)

| Method & path | Permission | Notes |
|---|---|---|
| `POST /auth/login` | public | `{ identifier, password, remember }`. `remember` gives a 30-day token instead of 12 h. Rate-limited. |
| `GET /auth/me`, `POST /auth/change-password` | signed in | |
| `GET /public/rooms?check_in&check_out&guests` | public | Each room has `available: true/false` when dates are given |
| `GET /public/rooms/:id` | public | Room plus booked date ranges for the next 120 days (no guest data) |
| `POST /public/inquiries` | public | Rate-limited, honeypot field, rejects dates that are already booked |
| `GET /bookings` | `bookings.view_all` / `view_own` | Filters: `status, room_id, from, to, q, agent_id, page, limit` |
| `GET /bookings/check-availability` | `rooms.view` | `room_id, check_in, check_out, exclude_id` |
| `POST /bookings` | `bookings.create` | Locked create. Returns 409 `DOUBLE_BOOKING` with the conflicting stays. |
| `PATCH /bookings/:id` | `bookings.update` / `update_own` | Changing room or dates re-runs the locked check |
| `POST /bookings/:id/status` | `bookings.approve` / `cancel` / `cancel_own` | Enforces transitions: pending → confirmed → checked-in → checked-out, plus cancelled / no-show |
| `POST /bookings/:id/payments` | `payments.record` | Negative amount = refund |
| `GET /rooms`, `GET /rooms/availability?from&days` | `rooms.view` | Timeline data |
| `POST/PATCH/DELETE /rooms`, `POST /rooms/:id/images` | `rooms.manage` | Image by URL or multipart upload (`image`) |
| `GET /expenses`, `GET /expenses/summary`, `GET /expenses/categories` | `expenses.view` | |
| `POST/PATCH/DELETE /expenses` | `expenses.manage` | |
| `GET /reports/sales?period&date` | `reports.view` | |
| `GET /reports/overview` | `dashboard.view` | Role-aware dashboard numbers |
| `GET /inquiries`, `PATCH /inquiries/:id`, `POST /inquiries/:id/convert` | `inquiries.manage` | |
| `GET/POST/PATCH /users`, `PATCH /users/:id/status`, `POST /users/:id/reset-password` | `users.manage` (list: also `users.view`) | |
| `GET /users/roles`, `PUT /users/roles/:id/permissions` | superadmin | |
| `GET/PUT /admin/settings`, `GET /admin/audit-logs` | `settings.manage`, `audit.view` | |

---

## Project layout

```
database/schema.sql            tables, FKs, indexes, overlap triggers, roles/categories/settings
backend/src/
  app.js, server.js            Express setup (helmet, CORS, JSON, static /uploads)
  config/                      env + pg pool with a MySQL-style query() adapter + withTransaction()
  middleware/auth.js           JWT authenticate, requirePermission, requireRole
  middleware/error.js          maps DB/validation errors to clean JSON (409 for DOUBLE_BOOKING)
  services/bookingService.js   locked create/update/status/payment + overlap logic
  services/reportService.js    period windows, gross/expenses/net, breakdowns
  routes/                      auth, public, users, rooms, bookings, expenses, reports, inquiries, admin
  scripts/                     migrate.js, upgrade.js, seed.js, smoke.js, copy-from-mysql.js
api/index.js                   Vercel entry (hands /api and /uploads/f to Express); see vercel.json
web/src/
  pages/                       Login, Showcase, Dashboard, Bookings, Availability, Rooms,
                               Expenses, Reports, Inquiries, Users, Settings, AuditLog
  components/                  Layout (role-filtered sidebar), BookingForm (live availability),
                               BookingDetail, Timeline, Charts, ui
mobile/
  App.js                       auth-gated stack + permission-filtered bottom tabs
  src/screens/                 Login, Home, Bookings, BookingForm, BookingDetail, Availability,
                               Expenses, ExpenseForm, Sales, Inquiries, PublicRooms, RoomDetail
```

## Production notes

Full guide: [docs/DEPLOY.md](docs/DEPLOY.md).

- Set a long random `JWT_SECRET` (32+ characters) and `NODE_ENV=production`. The server refuses to start otherwise.
- With `NODE_ENV=production` the API also serves `web/dist`, so build the web app first (`npm run build` at the repo root).
- Cross-origin API access is off in production unless `CORS_ORIGINS` lists the allowed sites.
- `npm run db:seed` (demo data) is disabled in production. Use `npm run create-superadmin` on a fresh install.
- `npm run db:migrate` **drops and recreates** all tables. It refuses on a database that has accounts unless `FORCE_WIPE=1`.
- Uploaded room photos, QR codes and receipts are stored in the database (`stored_files`), so a database backup covers them. Receipts are only sent to signed-in staff.
- The 8 room posters ship in `backend/seed-assets/`; the server copies any missing one into `uploads/` on start, and the Vercel build copies them into `web/dist/uploads/`.
