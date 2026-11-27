const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { rangesOverlap, paymentStatus, TRANSITIONS } = require('../src/services/bookingService');
const { toSqlDateTime, nightsBetween, startOfWeek } = require('../src/utils/dates');
const { periodWindow } = require('../src/services/reportService');
const { splitSql } = require('../src/scripts/migrate');

const A = ['2026-12-01 14:00:00', '2026-12-04 12:00:00'];

test('overlap: fully inside, straddling, enclosing', () => {
  assert.equal(rangesOverlap(...A, '2026-12-02 14:00:00', '2026-12-03 12:00:00'), true);
  assert.equal(rangesOverlap(...A, '2026-11-30 14:00:00', '2026-12-02 12:00:00'), true);
  assert.equal(rangesOverlap(...A, '2026-11-28 14:00:00', '2026-12-10 12:00:00'), true);
});

test('overlap: same-day checkout then check-in is allowed', () => {
  assert.equal(rangesOverlap(...A, '2026-12-04 14:00:00', '2026-12-06 12:00:00'), false);
  assert.equal(rangesOverlap(...A, '2026-12-04 12:00:00', '2026-12-06 12:00:00'), false); // exact hand-over
  assert.equal(rangesOverlap(...A, '2026-11-28 14:00:00', '2026-12-01 12:00:00'), false);
});

test('overlap: late check-out that runs into the next arrival conflicts', () => {
  assert.equal(rangesOverlap(...A, '2026-12-04 11:00:00', '2026-12-05 12:00:00'), true);
});

test('date normalisation and nights', () => {
  assert.equal(toSqlDateTime('2026-12-01', '14:00'), '2026-12-01 14:00:00');
  assert.equal(toSqlDateTime('2026-12-01T09:30', '14:00'), '2026-12-01 09:30:00');
  assert.equal(toSqlDateTime('2026-02-30'), null);
  assert.equal(nightsBetween('2026-12-01 14:00:00', '2026-12-04 12:00:00'), 3);
  assert.equal(nightsBetween('2026-12-01 08:00:00', '2026-12-01 18:00:00'), 1);
  assert.equal(startOfWeek('2026-11-22'), '2026-11-16'); // Sunday -> Monday
});

test('payment status', () => {
  assert.equal(paymentStatus(1000, 0), 'unpaid');
  assert.equal(paymentStatus(1000, 300), 'partial');
  assert.equal(paymentStatus(1000, 1000), 'paid');
});

test('status transitions are terminal after checkout/cancel', () => {
  assert.deepEqual(TRANSITIONS.checked_out, []);
  assert.deepEqual(TRANSITIONS.cancelled, []);
  assert.ok(TRANSITIONS.pending.includes('confirmed'));
});

test('report windows', () => {
  const m = periodWindow('monthly', '2026-11-22');
  assert.deepEqual([m.range.start, m.range.end], ['2026-11-01', '2026-12-01']);
  assert.equal(m.buckets.length, 12);
  const w = periodWindow('weekly', '2026-11-22');
  assert.deepEqual([w.range.start, w.range.end], ['2026-11-16', '2026-11-23']);
  const y = periodWindow('annual', '2026-11-22');
  assert.deepEqual([y.range.start, y.range.end], ['2026-01-01', '2027-01-01']);
});

test('schema splits into statements including both triggers', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'schema.sql'), 'utf8');
  const stmts = splitSql(sql);
  assert.equal(stmts.filter((s) => s.startsWith('CREATE TRIGGER')).length, 2);
  assert.ok(stmts.some((s) => s.startsWith('CREATE TABLE bookings')));
  assert.ok(stmts.every((s) => !/^DELIMITER/m.test(s)));
});
