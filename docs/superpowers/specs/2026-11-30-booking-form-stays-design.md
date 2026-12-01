# Booking form: stay buttons, ETA, discount approval, extend stay

Drafted 2026-11-30, waiting for owner approval.

## Why
The hotel books from a paper form (Room #, Name/s, Target Date, Contact Number, Total, DP 300
non-refundable, Balance, check-in "10/11 AM", T&C). The app should match how the owner books.
Guests are often unsure when they will arrive, agents give discounts on long stays that the
owner must approve, and checked-in guests ask to stay longer.

## Decisions
- **Stay buttons** (staff form, agent and owner): 12 hours, 1 night (22h), Long stay 3+ nights
  (starts at 3, − / + to add; long-stay % discount as today), Monthly (30 nights at the room's
  monthly rate). Dates can still be typed by hand.
- **Monthly rate**: new `rooms.rate_monthly`, set by the owner in Rooms & Rates. No monthly rate
  means the Monthly button is greyed out. Holiday rates are not added to monthly stays.
- **Check-in time**: first field is labelled **ETA**, second is **Check-in time (optional)**,
  meaning "or as late as", up to 3 hours after the ETA. Price counts from the ETA; the room is
  held until the latest possible check-out. Shown as "10–11 AM → 10–11 PM".
- **Email removed** from the staff form and guest website. Old bookings keep theirs.
- **Discount** (optional, ₱ + reason): an agent's discount is saved as "waiting for owner" and the
  booking keeps the full price until the owner approves (total and balance drop) or rejects.
  The owner's own discount applies at once.
- **Extend stay** for confirmed or checked-in bookings: +1, +2, +3, +12 hours or +1 night.
  Hours at the ₱150/hour extension fee, nights at the nightly rate; added to the balance. Room
  must be free. Owner extensions apply at once. Agent extensions wait for the owner while the
  room is held; a rejection releases those hours.
- **Approvals page**: "Holiday rates" becomes **Approvals** with tabs Holiday rates, Discounts,
  Extensions. The menu count covers all three. Discount and extension requests can also be
  decided in the booking popup.
- **Wording**: "Guest name" → "Name/s". Terms & Conditions under the Down Payment box and on the
  guest confirmation: DP non-refundable; no adjustments to check-in/check-out time; priority to
  guests with DP; no moving or rescheduling.

## Approaches considered
- Monthly price: monthly rate per room (chosen), 30 × nightly with a %, or typed per booking.
- Agent extensions: owner approves (chosen) or apply directly.
- 3+ nights button: long stay with the existing % discount (chosen).

## Builder notes
- Build in parts on `feature/admin-spreadsheet`: (1) email, Name/s, T&C, ETA; (2) stay buttons
  and monthly rate; (3) discount approval; (4) extend stay; (5) Approvals page.
- Test against `bookease_plantest` only; add upgrade steps; run `db:upgrade` on the real DB.
