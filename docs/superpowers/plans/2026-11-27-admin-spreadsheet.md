# Spreadsheet-Style Admin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the web admin mirror the Sleep Hometel Google Sheet (bookings ledger, sales summary, expenses) with owner-only agent commissions, a trimmed menu, and roomier tables.

**Architecture:** Keep the existing booking/payment model and add three things: `agent_name`/`agent_fee` on bookings, a `bank_deposits` table, and a `monthly_target_sales` setting. The sheet's math lives in one pure function in `reportService` behind a new `/api/reports/summary`. Permission rules (who may set commission, who may log salary/commission expenses) live in small pure helpers so they can be unit-tested. Web pages are reshaped around those endpoints.

**Tech Stack:** Node 20 + Express + mysql2 + zod, `node --test`; React 18 + Vite + lucide-react.

**Spec:** `docs/superpowers/specs/2026-11-27-admin-spreadsheet-design.md`

## Global Constraints

- New permission name: `commissions.manage` (owner; superadmin has `*`). Admin role loses `rooms.manage`.
- Expense category codes, in this order: `general` "General", `food` "Food", `utilities` "Bills & Utilities", `salary` "Salary", `agent_commission` "Agent Commission". Old `maintenance` and `other` are remapped to `general`.
- Owner-only expense categories: `salary`, `agent_commission`.
- Setting key `monthly_target_sales`, default `'210000'`.
- Month grouping = booking `check_in` in `[YYYY-MM-01, next month)`, statuses `confirmed`, `checked_in`, `checked_out` (`REVENUE_STATUSES`).
- Invariant: Total Sales = Total Cash Collected + Balance Receivable.
- `agent_fee` and `commission_released_at` are sent only to callers with `bookings.view_all`, or to an agent on bookings whose `agent_id` is that agent. They are only written by callers with `commissions.manage`.
- Commission state labels, exact: `Not set` (fee null), `Unpaid` (fee set, not released), `Released`.
- `db:migrate` stays destructive; existing DBs use the new non-destructive `npm run db:upgrade`, which must be safe to run twice.
- Keep the navy/gold theme tokens in `web/src/theme.css` and Inter. No emoji icons (lucide only).
- Table spec: row min-height 52px, cell padding `14px 16px`, header 12px uppercase muted on a tinted band, hover tint, `nowrap` on dates and money, secondary line muted 13px.
- Mobile app (`mobile/`) is out of scope.

## Review Focus

1. Refund on a month's booking: collected must go down (refunds are subtracted from Walk-in) and Balance rises, so the invariant still holds. Test in Task 4.
2. Admin or agent sends `agent_fee` in a booking POST/PATCH: silently dropped, existing fee unchanged. Agent A's list or GET never shows `agent_fee` on a booking credited to agent B, or on one A merely *booked* for a walk-in with another agent credited. Test in Task 2.
3. Month with no bookings/expenses: every box is 0 and target % is 0 (no NaN or divide-by-zero). Test in Task 4.
4. Admin edits an existing salary expense, or changes a general expense's category to `salary`: 403 with message "Only the owner can record salary and agent commission." Admin can still *see* those rows. Test in Task 3.
5. `db:upgrade` run twice on the same DB: second run succeeds with no changes. Verified in Task 1.

---

### Task 1: Schema and non-destructive upgrade

**Files:**
- Modify: `database/schema.sql` (bookings columns, `bank_deposits`, categories, roles, setting)
- Create: `backend/src/scripts/upgrade.js`
- Modify: `backend/package.json` (add `"db:upgrade": "node src/scripts/upgrade.js"`)
- Modify: `backend/src/scripts/seed.js` (use new category codes; give ~half of agent bookings an `agent_fee`; some walk-ins get `agent_name` like `'MITCH'`, `'GAB'`)
- Test: `backend/test/upgrade.test.js`

**Interfaces:**
- Produces: columns `bookings.agent_name VARCHAR(80) NULL` (after `agent_id`), `bookings.agent_fee DECIMAL(12,2) NULL` and `bookings.commission_released_at DATETIME NULL` (upgrade step name `bookings.commission_released_at`; add it to the test's list); table `bank_deposits(id INT UNSIGNED PK AI, deposit_date DATE NOT NULL, amount DECIMAL(12,2) NOT NULL CHECK (amount > 0), notes VARCHAR(255) NULL, recorded_by INT UNSIGNED NULL FK users ON DELETE SET NULL, created_at TIMESTAMP, INDEX(deposit_date))`; categories and permissions as in Global Constraints.
- Produces: `upgrade.js` exports `STEPS: Array<{ name: string, check: string, sql: string[] }>`. `check` is a `SELECT COUNT(*) AS n …` against `information_schema` (or a data query) returning `n > 0` when the step is already applied.

- [ ] **Step 1: Write the failing test** `backend/test/upgrade.test.js`

```js
const { STEPS } = require('../src/scripts/upgrade');
test('upgrade has a guarded step for every schema change', () => {
  const names = STEPS.map((s) => s.name);
  for (const n of ['bookings.agent_name', 'bookings.agent_fee', 'bank_deposits', 'expense_categories', 'roles.permissions', 'settings.monthly_target_sales'])
    assert.ok(names.includes(n), n);
  for (const s of STEPS) { assert.match(s.check, /^SELECT/i); assert.ok(s.sql.length > 0); }
});
```

- [ ] **Step 2: Run** `cd backend && npm test`. Expected: FAIL, cannot find module `upgrade`.
- [ ] **Step 3: Implement `upgrade.js`.** For each step, run `check`; if `n > 0` log `skip <name>`, else run its `sql` in order inside a transaction where possible. Category step: insert missing codes (`INSERT IGNORE`), `UPDATE expenses SET category_id = <general>` where the old code is `maintenance`/`other`, then delete the old category rows. Roles step: rewrite the `owner` permissions to include `commissions.manage` and the `admin` permissions to drop `rooms.manage` (use `JSON_ARRAY_APPEND` / rebuild the array; the check is `JSON_CONTAINS(permissions, '"commissions.manage"')` for owner). Settings: `INSERT IGNORE`. Mirror every change in `schema.sql` so a fresh `db:migrate` produces the same shape.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Verify against a DB.** First, on a pre-change DB: run `git show c428cbb:database/schema.sql > /tmp-scratch/old.sql`, apply it with `migrate.js`'s `splitSql` (a one-off node line), and run the old seed from that commit's checkout. Then `npm run db:upgrade` applies every step; check that expenses previously in `maintenance` now show `general`. Run `npm run db:upgrade` again: every step logs `skip`, exit 0. Finally `npm run db:reset` then `npm run db:upgrade`: all `skip`.
- [ ] **Step 6: Commit** `feat(db): agent commission, bank deposits, sheet categories + db:upgrade`

### Task 2: Booking commission rules in the API

**Files:**
- Create: `backend/src/services/commission.js`
- Modify: `backend/src/routes/bookings.routes.js` (schema adds `agent_name: z.string().trim().max(80).optional().nullable()`, `agent_fee: z.coerce.number().min(0).max(9999999).optional().nullable()`; `month` list filter; list adds money columns and `totals`; apply helpers)
- Modify: `backend/src/services/bookingService.js` (insert/update `agent_name`, `agent_fee`; `getBooking` selects `COALESCE(ag.full_name, b.agent_name) AS agent_name`)
- Create: `GET /api/bookings/agent-names` in the same routes file (distinct non-null `agent_name` values plus active agent users' names, sorted, max 50; requires `bookings.create`)
- Test: `backend/test/commission.test.js`

**Interfaces:**
- Produces: `sanitizeCommissionInput(user, data) -> data` removes `agent_fee` unless `can(user,'commissions.manage')`.
- Produces: `hideCommission(user, booking) -> booking` returns a copy without `agent_fee` and `commission_released_at` unless `can(user,'bookings.view_all')` or `booking.agent_id === user.id`. Apply it to every booking JSON response (list rows, GET, POST, PATCH, status, payments). List `totals.agent_fee` for an own-only caller sums only rows where `agent_id = user.id`.
- Produces: `commissionState(booking) -> 'Not set' | 'Unpaid' | 'Released'` (same module; the web gets a mirrored copy in `format.js`).
- Produces: `POST /api/bookings/:id/commission-release { released: boolean }` requires `commissions.manage`, sets or clears `commission_released_at`, returns 422 "Set the commission first." when `agent_fee` is null, and is audited.
- Produces: `GET /api/reports/my-commissions?month=YYYY-MM` requires `bookings.view_own` and returns `{ month, label, bookings, earned, released, unpaid, rows: [{ id, created_at, guest_name, room_code, stay_type, nights, total_amount, agent_fee, commission_released_at, status }] }`, covering only `agent_id = me` with revenue statuses and check-in in the month.
- Agent-name resolution: on create/update, if `agent_name` case-insensitively equals an active user with role `agent`, set `agent_id` to that user and `agent_name` to null.
- Produces: `GET /api/bookings?month=YYYY-MM&q=&status=&page=&limit=` returns rows with `agent_name`, `agent_fee` (when visible), `downpayment`, `walkin`, `balance` (= total − amount_paid), `payment_mode` (method of latest payment or null), and `totals: { total_amount, downpayment, walkin, balance, agent_fee }` across all matching rows, not just the page. `downpayment` = SUM of payments kind `down_payment`; `walkin` = SUM of kinds `full`,`balance`,`refund` (refunds are negative).

- [ ] **Step 1: Write failing tests**

```js
const owner = { permissions: ['bookings.view_all', 'commissions.manage'] };
const admin = { permissions: ['bookings.view_all', 'bookings.create'] };
const agent = { permissions: ['bookings.view_own'] };
test('only the owner may set agent_fee', () => {
  assert.equal(sanitizeCommissionInput(admin, { agent_fee: 300, guest_name: 'X' }).agent_fee, undefined);
  assert.equal(sanitizeCommissionInput(owner, { agent_fee: 300 }).agent_fee, 300);
});
test('admin sees commission; agent sees only their own', () => {
  const agent = { id: 7, permissions: ['bookings.view_own'] };
  assert.equal(hideCommission(admin, { id: 1, agent_fee: 300 }).agent_fee, 300);
  assert.equal(hideCommission(agent, { id: 1, agent_id: 7, agent_fee: 300 }).agent_fee, 300);
  assert.ok(!('agent_fee' in hideCommission(agent, { id: 2, agent_id: 9, agent_fee: 300, booked_by_user_id: 7 })));
  assert.equal(sanitizeCommissionInput(agent, { agent_fee: 1 }).agent_fee, undefined);
});
test('commission state labels', () => {
  assert.equal(commissionState({ agent_fee: null }), 'Not set');
  assert.equal(commissionState({ agent_fee: 200, commission_released_at: null }), 'Unpaid');
  assert.equal(commissionState({ agent_fee: 200, commission_released_at: '2026-11-20 10:00:00' }), 'Released');
});
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `commission.js` using `can` from `middleware/auth`, then wire it into the routes and service. `updateBooking` only writes `agent_fee` when the key is present in `patch`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Add smoke checks** to `backend/src/scripts/smoke.js`: admin POST with `agent_fee: 999` leads to GET as owner showing `agent_fee` null; owner PATCH `agent_fee: 250` leads to admin GET showing 250 and the credited agent's GET showing 250; a different agent cannot see it; admin POST `/commission-release` returns 403; owner release then `/reports/my-commissions` as that agent shows `released` including 250; admin typing the agent's full name as `agent_name` stores `agent_id`; list `?month=` returns `totals.total_amount` equal to the sum over all pages.
- [ ] **Step 6: Commit** `feat(api): owner-set agent commission per booking, ledger columns`

### Task 3: Expense categories and owner-only rules

**Files:**
- Create: `backend/src/services/expenseRules.js`
- Modify: `backend/src/routes/expenses.routes.js` (enum = five codes; enforce on POST, PATCH and DELETE; `month=YYYY-MM` filter as shorthand for from/to)
- Modify: `web/src/format.js` `EXPENSE_CATS` to the five codes (labels from Global Constraints; `subs` arrays become suggestion lists for Particulars, e.g. general: `['Laundry','Metro','Door accessories','Cleaning supplies']`, food: `['Snack','Lunch','Water']`)
- Test: `backend/test/expense-rules.test.js`

**Interfaces:**
- Produces: `OWNER_ONLY = ['salary','agent_commission']`; `assertCategoryAllowed(user, code)` throws `ApiError.forbidden('Only the owner can record salary and agent commission.')` when `code ∈ OWNER_ONLY` and the user lacks `commissions.manage`.
- PATCH and DELETE check both the stored category and the new one.

- [ ] **Step 1: Write failing tests**: admin + `general` passes; admin + `salary` throws with the exact message; admin + `agent_commission` throws; owner + `salary` passes.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** and wire it into the routes.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Add smoke checks**: admin POST salary returns 403; admin PATCH of a seeded salary row returns 403; admin GET `/expenses?category=salary` returns 200 with rows.
- [ ] **Step 6: Commit** `feat(api): sheet expense categories, owner-only salary/commission`

### Task 4: Sheet summary, deposits and target

**Files:**
- Modify: `backend/src/services/reportService.js` (add `sheetSummary`, `monthSummary`; `byAgent` sums `b.agent_fee`, groups by `COALESCE(u.full_name, b.agent_name, 'Direct / Walk-in')`)
- Modify: `backend/src/routes/reports.routes.js`
- Test: `backend/test/sheet-summary.test.js`

**Interfaces:**
- Produces: `sheetSummary({ sales, downpayment, walkin, expenses, deposits, target, agentFees, agentIncentive }) -> { total_sales, downpayment, walkin, total_cash_collected, balance_receivable, cash_less_expenses, cash_in_bank, cash_on_hand, target_sales, target_pct, agent_fees_set, agent_incentive_expense }`. All are numbers rounded to 2 dp; `target_pct` is 0..∞ as a fraction (0 when target is 0).
- Produces: `monthSummary(month: 'YYYY-MM') -> { month, label: 'Nov 2026', ...sheetSummary }`.
- Routes (all under `/api/reports`):
  - `GET /summary?month=` requires `reports.view`.
  - `GET /deposits?month=` requires `reports.view`.
  - `POST /deposits {deposit_date, amount, notes}` requires `commissions.manage`.
  - `DELETE /deposits/:id` requires `commissions.manage`.
  - `PUT /target {amount}` requires `commissions.manage` and writes the setting.
  - All writes audited.

- [ ] **Step 1: Write failing tests** with the sheet's numbers

```js
test('matches the November sheet', () => {
  const s = sheetSummary({ sales: 169388, downpayment: 18346, walkin: 128874, expenses: 4081, deposits: 0, target: 210000, agentFees: 0, agentIncentive: 0 });
  assert.equal(s.total_cash_collected, 147220);
  assert.equal(s.balance_receivable, 22168);
  assert.equal(s.cash_less_expenses, 143139);
  assert.equal(s.cash_on_hand, 143139);
  assert.equal(Math.round(s.target_pct * 100), 81);
});
test('refund lowers collected and raises balance', () => {
  const s = sheetSummary({ sales: 1000, downpayment: 300, walkin: 700 - 200, expenses: 0, deposits: 0, target: 0, agentFees: 0, agentIncentive: 0 });
  assert.equal(s.total_cash_collected, 800); assert.equal(s.balance_receivable, 200);
});
test('empty month is all zeros', () => {
  const s = sheetSummary({ sales: 0, downpayment: 0, walkin: 0, expenses: 0, deposits: 0, target: 0, agentFees: 0, agentIncentive: 0 });
  assert.ok(Object.values(s).every((v) => v === 0));
});
```

- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** `sheetSummary`, then `monthSummary` (payments joined to the month's revenue bookings, bucketed by kind as in Task 2; expenses, deposits and agent-commission expenses by date in month; target from settings), then the routes.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Add a smoke check**: `/reports/summary` for the current month satisfies `total_sales === total_cash_collected + balance_receivable`; admin POST `/reports/deposits` returns 403; owner POST then DELETE works.
- [ ] **Step 6: Commit** `feat(api): sheet summary, bank deposits, sales target`

### Task 5: Remove QR, trim admin menu

**Files:**
- Delete: `web/src/pages/QrCodes.jsx`, `web/public/qr.html`, `qr/`, `backend/src/services/qr.js`, `backend/src/vendor/qrcode/`
- Modify: `backend/src/routes/admin.routes.js` (drop both `/qr` routes and the import)
- Modify: `web/src/App.jsx` (drop the QR nav item and import; rename "Sales & Profit" to "Sales Report"; Rooms & Rates moves under the System section)
- Modify: `README.md` (remove QR mentions; document `npm run db:upgrade`)

- [ ] **Step 1:** Run `grep -rni "qr" backend/src web/src README.md --exclude-dir=node_modules`. Expected: no hits other than unrelated words.
- [ ] **Step 2:** Run `cd web && npm run build`. Expected: success. Run `cd backend && npm test`. Expected: PASS.
- [ ] **Step 3:** Run the smoke test. Expected: all pass. Signed in as admin, the nav shows exactly Dashboard, Bookings, Availability, Inquiries, Sales Report, Expenses (rooms.manage was removed in Task 1).
- [ ] **Step 4: Commit** `chore: remove QR module, trim admin navigation`

### Task 6: Shared roomy table style + Inquiries + Availability

**Files:**
- Modify: `web/src/theme.css` (`.table` rules per Global Constraints; `.table .num` uses tabular-nums with nowrap; `.table td.sub` / `.cell-sub` secondary line; `.table-wrap` overflow-x auto; `.table tfoot td` bold on a tinted band; `.sticky-col` sticky left with card background)
- Modify: `web/src/responsive.css` (keep tables scrollable below 768px; no page-level horizontal scroll)
- Modify: `web/src/pages/Inquiries.jsx` (columns Received · Guest · Room · Dates · Pax · Status · Actions using `<colgroup>`; notes clamp to one line with a "More" toggle per row; actions stay on one line with 8px gap)
- Modify: `web/src/components/Timeline.jsx`, `web/src/components/MonthCalendar.jsx`, `web/src/calendar.css` (day-cell min-width 44px, room label column 160px, agenda rows 14px 16px padding with 8px gap between rows)

- [ ] **Step 1:** Make the CSS changes and update both pages.
- [ ] **Step 2:** Run `cd web && npm run build`. Expected: success.
- [ ] **Step 3:** Visual check with `npm run dev`. At 1440px and 375px, Inquiries/Availability have no clipped text, no page-level horizontal scroll, and focus rings are visible on action buttons.
- [ ] **Step 4: Commit** `style(web): roomier tables for inquiries and availability`

### Task 7: Bookings ledger, form and detail

**Files:**
- Modify: `web/src/pages/Bookings.jsx`
- Modify: `web/src/components/BookingForm.jsx`
- Modify: `web/src/components/BookingDetail.jsx`
- Modify: `web/src/format.js` (add `stayShort(b)`: `'12 HRS'` or `` `${n}N` ``; add `monthLabel('2026-11') -> 'Nov 2026'`; add `shiftMonthStr(m, n)`)
- Create: `web/src/components/MonthPicker.jsx` (`<MonthPicker value="YYYY-MM" onChange />` with prev/next icon buttons with aria-labels; also used by Tasks 8 and 9)

**Interfaces:**
- Consumes: Task 2 list response (`totals`, `downpayment`, `walkin`, `balance`, `payment_mode`, `agent_fee`), `GET /api/bookings/agent-names`.

- [ ] **Step 1: Bookings table.** Toolbar: MonthPicker (default current month), search, status select. Columns in order: Date (created, `fmtShort`) · Guest (sticky) · Room · Pax · Check-in → Check-out · Stay · Total · Downpayment · Walk-in · Balance · Mode · Agent · Commission · Status. Balance > 0 renders in `var(--red)` with weight 600. Commission shows the amount plus a small state badge (`Unpaid` amber, `Released` green), or `—` when not set. Agents see the column with values on their own credited rows and `—` on rows they booked for someone else. A `<tfoot>` row holds `totals`. Row click opens detail.
- [ ] **Step 2: Form.** Replace the agent `<select>` for non-agents with an input plus `<datalist>` from `/bookings/agent-names`. Picking an existing agent user's name sends `agent_id`; otherwise it sends `agent_name`. Show a "Commission (₱)" input only when `can('commissions.manage')`.
- [ ] **Step 3: Detail.** Show "Agent" and "Commission" rows with the state badge. Owner gets an inline edit (PATCH `{agent_fee}`) and a "Mark released" / "Undo release" button; admin and the credited agent see it read-only, with "Set by owner" in muted text when null.
- [ ] **Step 4:** Run `npm run build`. Expected: success. Manual check: as admin, create a walk-in with agent "MITCH" and it shows in the list with Commission `—`; as owner set ₱200 and it shows `Unpaid`, then admin sees ₱200 and cannot edit; the owner marks it released and it shows `Released`; a seeded agent login sees its own commissions only.
- [ ] **Step 5: Commit** `feat(web): spreadsheet-style bookings ledger with owner commission`

### Task 8: Expenses page

**Files:**
- Modify: `web/src/pages/Expenses.jsx`

**Interfaces:**
- Consumes: Task 3 category codes and month filter, `MonthPicker` (Task 7), `GET /expenses/summary?from&to`.

- [ ] **Step 1:** Header: MonthPicker. Stat row: Total for month, General, Food, and an "Agent Incentive Expense" card (agent_commission total). Table: Date · Category · Particulars (`notes`) · Amount, with a tfoot total; edit/delete icons are shown only when the user may touch that row's category.
- [ ] **Step 2:** The form has four fields: Date, Category (owner-only codes are listed only when `can('commissions.manage')`), Particulars (textarea with a datalist of `EXPENSE_CATS[cat].subs`), Amount. Send `notes` = Particulars and `payment_method: 'cash'` on create, keeping existing values on edit.
- [ ] **Step 3:** Run `npm run build`. Expected: success. Manual check: admin can't see Salary in the category list but sees seeded salary rows without edit icons.
- [ ] **Step 4: Commit** `feat(web): sheet-style expenses page`

### Task 9: Sales Report summary block + Dashboard tidy

**Files:**
- Modify: `web/src/pages/Reports.jsx`
- Create: `web/src/components/SheetSummary.jsx`
- Modify: `web/src/theme.css` (summary tile tones: `.tile-sales` gold-100, `.tile-pay` purple-50, `.tile-cash` green-bg, `.tile-recv` red-bg, `.tile-target` red text; all text ≥ 4.5:1)
- Modify: `web/src/pages/Dashboard.jsx` (for finance users, swap the gross/expenses/net stack for compact Total Sales / Cash Collected / Balance / Cash on Hand from `/reports/summary`; for agents, replace the `data.mine` block with the agent view below)

- [ ] **Step 0: Agent dashboard.** When `user.role === 'agent'`: MonthPicker, then three Stats from `/reports/my-commissions` (My bookings = `bookings`; Commission earned = `earned`; Released / Unpaid with `released` as the value and `Unpaid ₱x` as the sub), then a "My commissions" table: Date · Guest · Room · Stay · Total · Commission · State. Rows open BookingDetail. Empty state: "No bookings credited to you this month."

**Interfaces:**
- Consumes: Task 4 `/reports/summary`, `/reports/deposits`, `/reports/target`; `MonthPicker`.
- Produces: `<SheetSummary data={monthSummary} />`.

- [ ] **Step 1:** `SheetSummary` row 1 holds Total Sales · Downpayment · Walk-in Collection · Total Cash Collected · Balance Receivable. Row 2 holds Target Sales (with progress bar and %) · Total Cash Less Expenses · Cash in Bank · **Cash on Hand** (largest figure). Use a CSS grid of 5 columns at ≥1200px, 2 columns at tablet, 1 column on mobile.
- [ ] **Step 2:** Reports page: MonthPicker replaces the daily/weekly/monthly/annual segmented control at the top. Below the summary keep RevenueChart (from the existing `/reports/sales?period=monthly&date=<month>-01`), the agent table (now Commission = Σ agent_fee), and Expenses by category. Remove "Sales by room" and "Period breakdown" to keep it simple. Owners get "Record deposit" (modal: date, amount, notes; lists the month's deposits with delete) and "Edit target" (modal: amount).
- [ ] **Step 3:** Run `npm run build`. Expected: success. Manual check against seeded data: Total Sales = Collected + Balance on screen; admin sees no deposit/target buttons.
- [ ] **Step 4: Commit** `feat(web): sales report mirrors the sheet summary`

### Task 10: Final verification

- [ ] Run `cd backend && npm test`. Expected: all pass.
- [ ] With the API running on a freshly reset and upgraded DB, run `npm run smoke`. Expected: all checks pass, including the new ones.
- [ ] Run `cd web && npm run build`. Expected: success with no new warnings.
- [ ] Go through the ui-ux-pro-max pre-delivery checklist at 375/768/1024/1440: cursor-pointer on clickable rows, visible focus states, no layout shift on hover, no page-level horizontal scroll.
- [ ] Commit any fixes. `web/vite.config.js` (the user's own change) stays uncommitted.
