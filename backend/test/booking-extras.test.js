const test = require('node:test');
const assert = require('node:assert/strict');
const { quote, stayWindow, extendCheckOut, withDiscount, MONTH_NIGHTS, DEFAULT_FEES } = require('../src/services/pricing');

const queen = { id: 1, rate_per_night: 1499, rate_12h: 899, rate_monthly: 25000, max_occupancy: 2, max_capacity: 4 };
const xmas = { start_date: '2027-01-02', end_date: '2027-01-03', amount: 300 };

test('ETA window: the room is held until the latest check-out, the price counts from the ETA', () => {
  const w = stayWindow({ stay_type: '22h', date: '2027-01-01', time: '10:00', nights: 1, eta_hours: 1 });
  assert.deepEqual(w, { check_in: '2027-01-01 10:00:00', check_out: '2027-01-02 09:00:00' });
  const q = quote(queen, { ...w, eta_hours: 1 });
  assert.equal(q.nights, 1);
  assert.equal(q.extension_hours, 0);
  assert.equal(q.total, 1499);
});

test('ETA window on a 12-hour stay is not charged as extension', () => {
  const w = stayWindow({ stay_type: '12h', date: '2027-01-01', time: '10:00', eta_hours: 2 });
  assert.equal(w.check_out, '2027-01-02 00:00:00');
  assert.equal(quote(queen, { ...w, eta_hours: 2 }).total, 899);
});

test('monthly stay is 30 nights at the monthly rate, no holiday rate, no long-stay discount', () => {
  const w = stayWindow({ stay_type: 'monthly', date: '2027-01-01', time: '14:00' });
  assert.equal(MONTH_NIGHTS, 30);
  assert.equal(w.check_out, '2027-01-31 12:00:00');
  const q = quote(queen, { ...w, monthly: true }, DEFAULT_FEES, [xmas]);
  assert.equal(q.stay_type, 'monthly');
  assert.equal(q.nights, 30);
  assert.equal(q.holiday_charge, 0);
  assert.equal(q.discount, 0);
  assert.equal(q.total, 25000);
});

test('monthly stay longer than 30 nights adds the nightly rate for the extra nights', () => {
  const q = quote(queen, { check_in: '2027-01-01 14:00:00', check_out: '2027-02-01 12:00:00', monthly: true });
  assert.equal(q.nights, 31);
  assert.equal(q.total, 25000 + 1499);
});

test('monthly flag without a monthly rate prices the stay normally', () => {
  const q = quote({ ...queen, rate_monthly: null }, { check_in: '2027-01-01 14:00:00', check_out: '2027-01-31 12:00:00', monthly: true }, { ...DEFAULT_FEES, long_stay_discount_percent: 0 });
  assert.equal(q.stay_type, '22h');
  assert.equal(q.total, 30 * 1499);
});

test('extend check-out by hours or nights', () => {
  assert.equal(extendCheckOut('2027-01-02 12:00:00', { hours: 2 }), '2027-01-02 14:00:00');
  assert.equal(extendCheckOut('2027-01-02 12:00:00', { nights: 1 }), '2027-01-03 12:00:00');
  assert.equal(extendCheckOut('2027-01-02 12:00:00', { hours: 12 }), '2027-01-03 00:00:00');
});

test('approved peso discount comes off the total, never below zero', () => {
  assert.equal(withDiscount(5000, 500), 4500);
  assert.equal(withDiscount(5000, 0), 5000);
  assert.equal(withDiscount(300, 500), 0);
});
