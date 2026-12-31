const test = require('node:test');
const assert = require('node:assert/strict');
const { STEPS } = require('../src/scripts/upgrade');

test('upgrade has a guarded step for every schema change', () => {
  const names = STEPS.map((s) => s.name);
  for (const n of ['bookings.agent_name', 'bookings.agent_fee', 'bookings.commission_released_at', 'bank_deposits',
    'expense_categories', 'roles.permissions', 'settings.monthly_target_sales', 'bookings.commission_expense_id',
    'rate_rules', 'bookings.holiday_charge', 'roles.finance_admin',
    'rooms.rate_monthly', 'bookings.eta_monthly', 'bookings.discount_request', 'booking_extensions', 'roles.owner_users', 'payments.maya', 'payment_methods', 'payment_proofs', 'settings.dp_percent']) {
    assert.ok(names.includes(n), n);
  }
  for (const s of STEPS) {
    assert.match(s.check, /^SELECT/i);
    assert.ok(s.sql.length > 0);
  }
});
