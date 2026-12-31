const { test } = require('node:test');
const assert = require('node:assert/strict');
const { translate, withReturning, mapError, hotelClock, withNow } = require('../src/config/db');

test('? placeholders become $n, arrays expand, empty arrays become NULL', () => {
  const r = translate('SELECT * FROM b WHERE room_id = ? AND status IN (?) AND id NOT IN (?) AND x < ?', [7, ['a', 'b'], [], 3]);
  assert.equal(r.text, 'SELECT * FROM b WHERE room_id = $1 AND status IN ($2, $3) AND id NOT IN (NULL) AND x < $4');
  assert.deepEqual(r.values, [7, 'a', 'b', 3]);
});

test('question marks inside quotes and comments are left alone', () => {
  const r = translate("SELECT 'why?' AS q, \"a?b\" FROM t -- really?\nWHERE id = ?", [1]);
  assert.equal(r.text, "SELECT 'why?' AS q, \"a?b\" FROM t -- really?\nWHERE id = $1");
  assert.deepEqual(r.values, [1]);
});

test('escaped quotes inside a string do not end it', () => {
  const r = translate("SELECT 'it''s ?' , ?", [5]);
  assert.equal(r.text, "SELECT 'it''s ?' , $1");
});

test('booleans become 1/0, undefined becomes NULL, dates become hotel time', () => {
  const r = translate('INSERT INTO t VALUES (?,?,?)', [true, undefined, new Date('2026-12-31T04:00:00Z')]);
  assert.deepEqual(r.values, [1, null, '2026-12-31 12:00:00']);
});

test('placeholder count must match the values', () => {
  assert.throws(() => translate('SELECT ?', []), /Missing value/);
  assert.throws(() => translate('SELECT ?', [1, 2]), /2 values/);
});

test('INSERT gets RETURNING * unless it already has one', () => {
  assert.equal(withReturning('INSERT INTO t (a) VALUES ($1);'), 'INSERT INTO t (a) VALUES ($1) RETURNING *');
  assert.equal(withReturning('INSERT INTO t (a) VALUES ($1) RETURNING id'), 'INSERT INTO t (a) VALUES ($1) RETURNING id');
  assert.equal(withReturning('UPDATE t SET a = 1'), 'UPDATE t SET a = 1');
});

test('postgres errors get the MySQL codes the app checks', () => {
  const dup = mapError(Object.assign(new Error('duplicate key value violates unique constraint "bookings_reference_key"'), { code: '23505', constraint: 'bookings_reference_key' }));
  assert.equal(dup.code, 'ER_DUP_ENTRY');
  assert.match(dup.sqlMessage, /reference/);
  const used = mapError(Object.assign(new Error('update or delete violates foreign key'), { code: '23503', detail: 'Key (id)=(1) is still referenced from table "bookings".' }));
  assert.equal(used.code, 'ER_ROW_IS_REFERENCED_2');
  const chk = mapError(Object.assign(new Error('violates check constraint'), { code: '23514' }));
  assert.equal(chk.code, 'ER_CHECK_CONSTRAINT_VIOLATED');
  const dbl = mapError(Object.assign(new Error('DOUBLE_BOOKING: room already booked'), { code: 'P0001' }));
  assert.equal(dbl.errno, 1644);
});

test('hotelClock writes Manila wall-clock time', () => {
  assert.equal(hotelClock(new Date('2026-12-31T16:30:05Z')), '2027-01-01 00:30:05');
});

test('NOW() becomes the hotel clock cut to whole seconds (never rounded into the future)', () => {
  assert.equal(withNow('UPDATE x SET a = NOW(), b = now() WHERE id = ?'),
    "UPDATE x SET a = date_trunc('second', LOCALTIMESTAMP), b = date_trunc('second', LOCALTIMESTAMP) WHERE id = ?");
  assert.equal(withNow('SELECT known_now() FROM t'), 'SELECT known_now() FROM t');
});
