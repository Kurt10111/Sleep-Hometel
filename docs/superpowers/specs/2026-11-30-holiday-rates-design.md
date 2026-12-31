# Holiday rates, minimum nights, finance-only admin

Approved 2026-11-30.

## Why
Admin's job is tracking sales and expenses. The owner wants admin to be able to propose
holiday price increases and a minimum stay, but nothing changes until the owner approves.

## Decisions
- **Admin role** = Dashboard, Bookings (view only), Sales Report, Expenses, Commissions (view only),
  Holiday rates (request). No Availability, Inquiries, booking actions or payments.
- **Holiday rate** = name, first and last night (inclusive), fixed peso amount added per night, rooms
  (all by default). A 12-hour stay starting on a holiday date pays the amount once.
- **Overlapping rules**: the bigger amount per night wins (not summed).
- **Long-stay discount** is taken off the room charge including the holiday amount.
- **Minimum nights** = one hotel-wide number (`settings.min_nights`, 0 = none). At 1 or more,
  12-hour stays are off and shorter stays are refused for guests and agents. Owner and
  superadmin can book shorter stays by hand.
- **Approval**: admin requests are `pending` and change nothing. The owner approves or rejects;
  the owner's own rules apply at once. The owner can switch off an approved holiday rate.
- Existing bookings keep their price; `bookings.holiday_charge` records the amount on new ones.

## Approaches considered
- Percent increase, fixed peso amount, or a typed price per room. Owner chose fixed peso.
- Minimum nights tied to holiday dates, separate dated rule, or always-on. Owner chose always-on.

## Builder notes
- `rate_rules` table (kind holiday | min_nights, status pending | approved | rejected | off).
- Pricing: `quote(room, stay, fees, surcharges)` adds `holiday_charge`; rules are loaded by
  `services/rateRules.js`. Enforcement lives in `bookingService` (create, and date edits).
- API: `/api/rates` (list, pending-count, holiday, min-nights, :id/decision, :id/off).
- Permissions: `rates.request` (admin, owner), `rates.approve` (owner). Upgrade step
  `roles.finance_admin` rewrites the admin permission list.
