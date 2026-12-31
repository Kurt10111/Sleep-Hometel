# Commissions tab and release-to-expense (short design)

**Why:** The owner releases agent commissions in batches (e.g. "pay ALEX for November"). Today "Released" only stamps the booking. It never reaches Expenses, so Cash on Hand is wrong. The owner also has to open each booking to type a fee.

**Goals**
- A new Finance tab, **Commissions**. Filters: month (by check-in), agent, state (All / Not set / Unpaid / Released).
- Rows show revenue-status bookings that have an agent.
- The owner types the fee inline in each row. It saves on blur through the existing `PATCH /bookings/:id {agent_fee}`.
- Footer shows the count, earned, released and unpaid totals for the filter.
- **Release** (one row) and **Release all unpaid** (every unpaid row with a fee in the current filter) open a confirm modal with the payment method and date (default today).
- A release writes **one combined `agent_commission` expense per agent**. Example: payee `ALEX`, amount = the sum, notes list the references, recorded_by = owner. This is the user's choice A.
- Un-releasing a booking subtracts its fee from the linked expense. When the amount reaches 0, the expense is deleted.
- Admin sees the tab read-only, consistent with "admin can see commission but not enter it".

**Non-goals:** agent payout slips, partial payments of a commission, editing a commission expense's amount by hand.

**Constraints and rules (my calls)**
- New column `bookings.commission_expense_id` (FK to expenses, ON DELETE SET NULL), added via `db:upgrade`.
- The fee on a released booking can't be changed. The API returns 422 "Un-release the commission before changing it."
- An expense linked to released commissions can't be edited or deleted on the Expenses page. The API returns 409 "This expense comes from released commissions. Un-release them in Commissions."
- The single-booking `POST /bookings/:id/commission-release` uses the same service, so the panel in BookingDetail creates and adjusts expenses too.
- Bookings released before this change have no linked expense. Un-releasing them just clears the stamp.

**Approaches considered:** (A) one combined line per agent per release, **chosen**. (B) one line per booking: rejected because it fills up Expenses.

**API**
- `GET /api/commissions?month&agent&state` (commissions.manage or reports.view) returns `{ month, label, agents: [names], rows, totals: { bookings, earned, released, unpaid } }`.
- `POST /api/commissions/release { booking_ids, payment_method, expense_date? }` (commissions.manage) returns `{ released: n, expenses: [{ id, agent, amount }] }`.
- `POST /bookings/:id/commission-release { released:false }` triggers the un-release adjustment.
