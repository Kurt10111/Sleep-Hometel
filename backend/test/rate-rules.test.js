const test = require('node:test');
const assert = require('node:assert/strict');
const { quote, DEFAULT_FEES } = require('../src/services/pricing');
const { minNightsError, appliesToRoom, canBypassMinNights } = require('../src/services/rateRules');

const queen = { id: 1, rate_per_night: 1499, rate_12h: 899, max_occupancy: 2, max_capacity: 4 };
const xmas = { start_date: '2027-12-24', end_date: '2027-12-25', amount: 300 };
const noDiscount = { ...DEFAULT_FEES, long_stay_discount_percent: 0 };

test('holiday rate adds its amount for each night inside the dates', () => {
  // nights of Dec 23, 24, 25, 26: only the 24th and 25th are holiday nights
  const q = quote(queen, { check_in: '2027-12-23 14:00:00', check_out: '2027-12-27 12:00:00' }, noDiscount, [xmas]);
  assert.equal(q.nights, 4);
  assert.equal(q.holiday_charge, 600);
  assert.equal(q.total, 4 * 1499 + 600);
});

test('no holiday rule means no holiday charge', () => {
  const q = quote(queen, { check_in: '2027-12-24 14:00:00', check_out: '2027-12-25 12:00:00' }, noDiscount);
  assert.equal(q.holiday_charge, 0);
  assert.equal(q.total, 1499);
});

test('a 12-hour stay starting on a holiday date pays the amount once', () => {
  const q = quote(queen, { check_in: '2027-12-24 08:00:00', check_out: '2027-12-24 20:00:00' }, noDiscount, [xmas]);
  assert.equal(q.stay_type, '12h');
  assert.equal(q.holiday_charge, 300);
  assert.equal(q.total, 899 + 300);
});

test('overlapping holiday rules use the bigger amount, not the sum', () => {
  const big = { start_date: '2027-12-25', end_date: '2027-12-25', amount: 500 };
  const q = quote(queen, { check_in: '2027-12-24 14:00:00', check_out: '2027-12-26 12:00:00' }, noDiscount, [xmas, big]);
  assert.equal(q.holiday_charge, 300 + 500);
});

test('long-stay discount is taken off the room charge including the holiday rate', () => {
  const fees = { ...DEFAULT_FEES, long_stay_discount_percent: 10, long_stay_min_nights: 2 };
  const q = quote(queen, { check_in: '2027-12-24 14:00:00', check_out: '2027-12-26 12:00:00' }, fees, [xmas]);
  assert.equal(q.discount, Math.round((2 * 1499 + 600) * 0.1));
  assert.equal(q.total, 2 * 1499 + 600 - q.discount);
});

test('rule room list: empty or missing means every room', () => {
  assert.equal(appliesToRoom({ room_ids: null }, 3), true);
  assert.equal(appliesToRoom({ room_ids: [] }, 3), true);
  assert.equal(appliesToRoom({ room_ids: [1, 2] }, 3), false);
  assert.equal(appliesToRoom({ room_ids: '[1,3]' }, 3), true);
});

test('minimum nights: none set allows a 12-hour stay', () => {
  assert.equal(minNightsError({ stay_type: '12h', nights: 0 }, 0), null);
});

test('minimum nights: blocks 12-hour stays and stays shorter than the minimum', () => {
  assert.match(minNightsError({ stay_type: '12h', nights: 0 }, 1), /12-hour stays are not available/);
  assert.match(minNightsError({ stay_type: '22h', nights: 1 }, 2), /minimum stay is 2 nights/i);
  assert.equal(minNightsError({ stay_type: '22h', nights: 2 }, 2), null);
});

test('only the owner and superadmin may book below the minimum', () => {
  assert.equal(canBypassMinNights({ role: 'owner' }), true);
  assert.equal(canBypassMinNights({ role: 'superadmin' }), true);
  assert.equal(canBypassMinNights({ role: 'agent' }), false);
  assert.equal(canBypassMinNights({ role: 'guest' }), false);
});
