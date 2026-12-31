# Admin works like the Sleep Hometel spreadsheet

Date: 2026-11-27 · Status: awaiting approval

## Intent

Sleep Hometel runs on a Google Sheet today: a bookings ledger, an operations-expense list, and a
summary block (Total Sales, Downpayment, Walk-in Collection, Total Cash Collected, Balance
Receivable, Cash Less Expenses, Cash in Bank, Cash on Hand, Target Sales). The web admin should do
the same job in the same terms, so staff move off the sheet without relearning anything, while the
app keeps what the sheet can't do (no double-booking, totals that compute themselves).

Roles, as the business runs:

- **Admin** enters bookings (especially walk-ins) and day-to-day expenses. Sees each booking's agent
  commission but cannot set or change it.
- **Owner** decides each agent's commission per booking, releases salaries and agent commissions,
  sets the monthly sales target, and records bank deposits.
- **Agent** (with a login) sees their number of bookings and tracks their commission: amount per
  booking and whether the owner has released it. Never sees other agents' bookings or commissions.

## Goals

1. Bookings page reads like the sheet's ledger, with the sheet's money columns, and is easy to scan.
2. Reports opens on the sheet's summary block for a chosen month.
3. Expenses page is Date / Category / Particulars / Amount with the sheet's categories.
4. Per-booking agent commission, set only by the owner, visible to admin.
5. Admin menu trimmed to what admin does. QR Code module removed.
6. Inquiries, Availability and Bookings tables get generous, consistent spacing.

## Non-goals

- Mobile (Expo) app changes. It keeps working against the API; new fields simply don't show there.
- Salary/payroll module. A salary release is just an expense entry by the owner.
- Importing the existing Google Sheet rows.

## Anti-goals (failure even if it "works")

- Admin overwhelmed: extra columns, filters or modules beyond what the sheet has.
- Totals that disagree with the sheet's arithmetic: Total Sales must equal Total Cash Collected +
  Balance Receivable for the same month.
- Admin able to set or edit a commission.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Reshape existing pages around the sheet's columns on top of the current booking/payment data | Keeps double-booking protection and auto totals; needs a few new columns |
| B | New free-form "ledger" table that mirrors the sheet row for row | Easiest to type into, but disconnected from availability, so double-bookings and hand-typed totals come back |
| C | Leave pages as they are, add a sheet-style export | No learning curve on the app, but doesn't change daily entry, which is the point |

Only A serves the goal; B undoes what the app is for and C changes nothing day to day.

## Design

### Data

- `bookings.agent_name VARCHAR(80) NULL`: free-text agent label (MITCH, GAB…). Shown agent =
  agent user's name if `agent_id` is set, else `agent_name`. Form suggests names already used.
- `bookings.agent_fee DECIMAL(12,2) NULL`: commission in pesos for this booking. NULL = not yet set.
- `bookings.commission_released_at DATETIME NULL`: set when the owner marks the commission paid.
  Commission state shown everywhere: *Not set* (fee NULL) · *Unpaid* · *Released*.
- When admin types an agent name that matches an active agent user, the booking stores `agent_id`
  (so the agent can see it); otherwise only `agent_name`.
- `bank_deposits (id, deposit_date DATE, amount DECIMAL(12,2) > 0, notes, recorded_by, created_at)`.
- Setting `monthly_target_sales` (default `210000`).
- Expense categories become: `general` General, `food` Food, `utilities` Bills & Utilities,
  `salary` Salary, `agent_commission` Agent Commission. Existing `maintenance` and `other` rows are
  remapped to `general`.
- Expenses keep their table; the UI's **Particulars** is the existing `notes` column. Payee,
  receipt, room and method stay in the DB but leave the form (method defaults to cash).
- `database/schema.sql` updated for fresh installs, plus an idempotent `npm run db:upgrade`
  (`backend/src/scripts/upgrade.js`) that applies these changes to an existing database **without
  dropping data** (the existing `db:migrate` drops everything).

### Permissions

- New `commissions.manage` (owner; superadmin via `*`): set `agent_fee`; create/edit/delete expenses
  in `salary` and `agent_commission`; record bank deposits; edit the sales target.
- Admin loses `rooms.manage` (Rooms & Rates becomes owner-only). Admin keeps `rooms.view`.
- `agent_fee` / `commission_released_at` are returned to anyone with `bookings.view_all` (admin,
  owner) and to an agent only on bookings where `agent_id` is that agent.
- API ignores `agent_fee` from callers without `commissions.manage`; admin and agent see it
  read-only. Owner marks a commission released / unreleased via
  `POST /api/bookings/:id/commission-release {released: boolean}`.
- Admins get a 403 with a clear message if they try a salary/commission expense.

### Sheet math (per selected month, bookings by check-in date, active/revenue statuses)

| Box | Formula |
|---|---|
| Total Sales | Σ `total_amount` |
| Downpayment | Σ payments of kind `down_payment` on those bookings |
| Walk-in Collection | Σ payments of kind `full` / `balance` on those bookings |
| Total Cash Collected | Downpayment + Walk-in (net of refunds) |
| Balance Receivable | Total Sales − Total Cash Collected |
| Total Cash Less Expenses | Total Cash Collected − month's expenses |
| Cash in Bank | Σ `bank_deposits` in month |
| Cash on Hand | Cash Less Expenses − Cash in Bank |
| Target Sales | setting; shows % reached |
| Agent Incentive Expense | Σ `agent_commission` expenses in month; plus "commission set on bookings" Σ `agent_fee` |

Payments are tied to the month's bookings (not to payment date) so Total Sales = Collected + Balance
always holds, exactly like the sheet. New endpoint `GET /api/reports/summary?month=YYYY-MM`.

### Pages

**Navigation** (admin): Dashboard, Bookings, Availability, Inquiries · Finance: Sales Report,
Expenses. Owner additionally: Rooms & Rates, Users, Settings, Audit Log. QR Code page, its route,
`backend/src/services/qr.js` endpoint use, `web/public/qr.html` and `/qr` are removed.

**Bookings**: month picker (default this month) + search + status. Columns:
Date · Guest · Room · Pax · Check-in → Check-out · Stay (12 HRS / N nights) · Total · Downpayment ·
Walk-in · Balance · Mode (Cash/GCash) · Agent · Commission · Status. Money right-aligned in tabular
figures, balance highlighted when > 0, commission shows "—" when unset. A totals row at the bottom
mirrors the sheet. Wide table scrolls horizontally inside the card with the Guest column sticky.

**Booking form** (admin): agent field becomes a name box with suggestions; Commission field visible
only to owners. Booking detail shows commission read-only to admin, editable to owner.

**Reports → Sales Report**: month picker; the summary boxes in the sheet's layout and colours
(sales gold, payments blue, cash green, receivable red, target red), then the existing
revenue-vs-expenses chart and agent table (agent table now sums `agent_fee`). Owner sees
"Record deposit" and "Edit target".

**Expenses**: month picker, totals per category on top, table Date / Category / Particulars / Amount,
Agent Incentive Expense total card. Form: Date, Category, Particulars, Amount. Salary and Agent
Commission appear in the category list only for owners.

**Agent dashboard**: month picker; three cards: My bookings (count), Commission earned (Σ fee set),
Released / Unpaid (Σ by state). Below, "My commissions" table: Date · Guest · Room · Stay · Total ·
Commission · State. Agents' Bookings page shows the Commission column for their own rows only.

**Tables (Bookings, Inquiries, Availability)**: shared table styling: row height ≥ 52px, cell padding
14px × 16px, header 12px uppercase muted on a tinted band, zebra off / hover tint on, fixed column
widths via `<colgroup>`, `white-space: nowrap` on dates and money, secondary info on a second line in
muted 13px. Inquiries: Received · Guest (name + contact) · Room · Dates · Pax · Status · Actions,
notes collapsed to one line with expand. Availability: wider timeline day cells and larger day-agenda
rows with consistent padding. Existing navy/gold theme and Inter are kept.

## Left to the builder

- Exact component split and CSS class names.
- Mobile breakpoints for the wide bookings table beyond horizontal scroll.
- Seed data updates for the new columns/categories.

## Calls made without asking (check these)

- Agent is a typed name, no login needed; but only agents with a login can see their own bookings
  and commission.
- "Track commission" = per-booking Released / Unpaid flag set by the owner.
- Months group bookings by **check-in** date, not entry date.
- Cash on Hand = Cash Less Expenses − bank deposits recorded by the owner.
- One sales target value for every month, edited by the owner.
- Mobile app left as is.
