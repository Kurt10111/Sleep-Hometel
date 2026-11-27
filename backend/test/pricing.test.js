const test = require('node:test');
const assert = require('node:assert/strict');
const { quote, stayWindow, capacityOf, DEFAULT_FEES } = require('../src/services/pricing');
const { toSqlDateTime } = require('../src/utils/dates');

const queen = { rate_per_night: 1499, rate_12h: 899, max_occupancy: 2, max_capacity: 4 };
const family5 = { rate_per_night: 1799, rate_12h: 1099, max_occupancy: 4, max_capacity: 7 };

test('overnight window defaults to 2:00 PM to 12:00 NN, N nights later', () => {
  assert.deepEqual(stayWindow({ stay_type: '22h', date: '2027-01-31', nights: 1 }), { check_in: '2027-01-31 14:00:00', check_out: '2027-02-01 12:00:00' });
  assert.deepEqual(stayWindow({ stay_type: '22h', date: '2027-12-30', nights: 3 }), { check_in: '2027-12-30 14:00:00', check_out: '2028-01-02 12:00:00' });
});

test('overnight check-in is flexible: 22 hours from the chosen hour', () => {
  assert.deepEqual(stayWindow({ stay_type: '22h', date: '2027-01-31', time: '08:00', nights: 1 }), { check_in: '2027-01-31 08:00:00', check_out: '2027-02-01 06:00:00' });
  assert.deepEqual(stayWindow({ stay_type: '22h', date: '2027-01-31', time: '21:00', nights: 2 }), { check_in: '2027-01-31 21:00:00', check_out: '2027-02-02 19:00:00' });
  const q = quote(queen, stayWindow({ stay_type: '22h', date: '2027-01-31', time: '21:00', nights: 2 }));
  assert.equal(q.nights, 2);
  assert.equal(q.extension_hours, 0);
  assert.equal(q.total, 2998);
});

test('12-hour window crosses midnight correctly', () => {
  assert.deepEqual(stayWindow({ stay_type: '12h', date: '2027-02-28', time: '20:00' }), { check_in: '2027-02-28 20:00:00', check_out: '2027-03-01 08:00:00' });
});

test('12h stay is charged the 12h rate, overnight the 22h rate per night', () => {
  assert.equal(quote(queen, { check_in: '2027-01-01 08:00:00', check_out: '2027-01-01 20:00:00' }).total, 899);
  assert.equal(quote(queen, { check_in: '2027-01-01 14:00:00', check_out: '2027-01-02 12:00:00' }).total, 1499);
  const two = quote(queen, { check_in: '2027-01-01 14:00:00', check_out: '2027-01-03 12:00:00' });
  assert.equal(two.nights, 2);
  assert.equal(two.total, 2998);
});

test('late check-out is charged per extension hour', () => {
  const q = quote(queen, { check_in: '2027-01-01 14:00:00', check_out: '2027-01-02 14:00:00' });
  assert.equal(q.extension_hours, 2);
  assert.equal(q.total, 1499 + 2 * DEFAULT_FEES.extension_hour_fee);
});

test('a 14-hour stay uses 12h + 2 extension hours when cheaper than a night', () => {
  const q = quote(queen, { check_in: '2027-01-01 08:00:00', check_out: '2027-01-01 22:00:00' });
  assert.equal(q.stay_type, '12h');
  assert.equal(q.total, 899 + 2 * 150);
});

test('extra guests: 150 without beddings, 280 with a bed set, once per stay', () => {
  const win = { check_in: '2027-01-01 14:00:00', check_out: '2027-01-03 12:00:00' };
  const q = quote(queen, { ...win, guests_count: 4, extra_bedding: 1 });
  assert.equal(q.extra_guests, 2);
  assert.equal(q.extras, 280 + 150);
  assert.equal(q.total, 2998 + 430);
  // bed sets can't exceed extra guests
  assert.equal(quote(queen, { ...win, guests_count: 3, extra_bedding: 5 }).extra_bedding, 1);
  // no extra charge within standard occupancy
  assert.equal(quote(family5, { ...win, guests_count: 4 }).extras, 0);
});

test('capacity falls back to standard occupancy', () => {
  assert.equal(capacityOf(queen), 4);
  assert.equal(capacityOf({ max_occupancy: 2, max_capacity: null }), 2);
});

test('impossible times are rejected', () => {
  assert.equal(toSqlDateTime('2027-01-01T24:00'), null);
  assert.equal(toSqlDateTime('2027-02-30'), null);
  assert.equal(toSqlDateTime('2027-01-01T09:30'), '2027-01-01 09:30:00');
});

test('small pets: 150 per pet, once for the whole stay', () => {
  const win = { check_in: '2027-01-01 14:00:00', check_out: '2027-01-03 12:00:00' };
  const q = quote(queen, { ...win, guests_count: 2, pets: 2 });
  assert.equal(q.pets, 2);
  assert.equal(q.pet_charge, 300);
  assert.equal(q.total, 2998 + 300);
  assert.equal(quote(queen, { ...win, guests_count: 2 }).pet_charge, 0);
});

test('longer stay: guest picks check-out date and time; extra hours are charged as extension', () => {
  const win = stayWindow({ stay_type: 'custom', date: '2027-01-10', time: '15:00', out_date: '2027-01-13', out_time: '18:00' });
  assert.deepEqual(win, { check_in: '2027-01-10 15:00:00', check_out: '2027-01-13 18:00:00' });
  const q = quote(queen, win);
  assert.equal(q.nights, 3);
  assert.equal(q.extension_hours, 5);
  assert.equal(q.base, 4497);
  assert.equal(q.discount_percent, 10);
  assert.equal(q.discount, 450); // 10% of the room charge only, rounded
  assert.equal(q.total, 4497 + 750 - 450);
});

test('long-stay discount starts at the minimum nights and follows the superadmin settings', () => {
  const two = quote(queen, stayWindow({ stay_type: '22h', date: '2027-01-10', nights: 2 }));
  assert.equal(two.discount, 0);
  assert.equal(two.total, 2998);
  const three = quote(queen, stayWindow({ stay_type: '22h', date: '2027-01-10', nights: 3 }));
  assert.equal(three.discount, 450);
  assert.equal(three.total, 4497 - 450);
  const off = quote(queen, stayWindow({ stay_type: '22h', date: '2027-01-10', nights: 3 }), { ...DEFAULT_FEES, long_stay_discount_percent: 0 });
  assert.equal(off.discount, 0);
  const fiveMin = { ...DEFAULT_FEES, long_stay_discount_percent: 20, long_stay_min_nights: 5 };
  assert.equal(quote(queen, stayWindow({ stay_type: '22h', date: '2027-01-10', nights: 4 }), fiveMin).discount, 0);
  assert.equal(quote(queen, stayWindow({ stay_type: '22h', date: '2027-01-10', nights: 5 }), fiveMin).discount, 1499);
  // extras and pets are never discounted
  const withExtras = quote(queen, { ...stayWindow({ stay_type: '22h', date: '2027-01-10', nights: 3 }), guests_count: 3, pets: 1 });
  assert.equal(withExtras.total, 4497 - 450 + 150 + 150);
});
