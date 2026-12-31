# Commissions Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** A Commissions tab with inline fees and batch release, writing one combined agent_commission expense per agent.
**Architecture:** A new service `commissionRelease.js` (release/unrelease inside a transaction), a new route `commissions.routes.js`, and a new page `Commissions.jsx`.
**Tech Stack:** Express + mysql2 + zod; React + Vite.
**Spec:** docs/superpowers/specs/2026-11-28-commissions-tab-design.md

## Global Constraints
- Owner-only writes (`commissions.manage`); admin read (`reports.view`).
- Expense category code `agent_commission`; the expense date defaults to today.
- Non-destructive `db:upgrade` step; schema.sql updated for fresh installs.

## Review Focus
- Release all with two agents in the filter creates two expenses, one per agent.
- Releasing an already released booking or a booking with no fee: skipped / 422, never double-counted.
- Un-releasing the last booking of an expense deletes the expense; un-releasing others reduces it.
- A linked expense can't be deleted or edited from Expenses (409).
- A fee change on a released booking is rejected (422).

### Task 1: Schema + service + API (smoke-driven)
**Files:** database/schema.sql, backend/src/scripts/upgrade.js, backend/src/services/commissionRelease.js (new), backend/src/services/bookingService.js, backend/src/routes/commissions.routes.js (new), backend/src/app.js, backend/src/routes/bookings.routes.js, backend/src/routes/expenses.routes.js, backend/src/scripts/smoke.js, backend/test/upgrade.test.js
- [ ] Add smoke checks covering the Review Focus list plus: GET /commissions filters by agent; totals match the rows; admin GET 200 and admin release 403; Sales Report agent_incentive_expense rises by the released amount. Run → RED.
- [ ] Implement `releaseCommissions(conn, ids, { method, date, userId })` and `unreleaseCommission(conn, id)`, the column + upgrade step, the routes and the guards. Run smoke + unit → GREEN.
- [ ] Commit.

### Task 2: Commissions page
**Files:** web/src/pages/Commissions.jsx (new), web/src/App.jsx
- [ ] Page per the spec sketch: MonthPicker, agent select, state select; table with inline fee input (owner), per-row Release / Undo, footer totals, "Release all ₱X" with a confirm modal (method + date). Admin: read-only.
- [ ] `npx vite build` passes; manual check through the running dev server.
- [ ] Commit.
