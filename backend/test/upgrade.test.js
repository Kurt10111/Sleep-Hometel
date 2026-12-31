const test = require('node:test');
const assert = require('node:assert/strict');
const { readSchema, TABLES } = require('../src/scripts/schema');

const sql = readSchema();

test('schema creates every table the app uses, and only if missing', () => {
  for (const t of TABLES) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${t} \\(`), t);
  }
  assert.doesNotMatch(sql, /CREATE TABLE (?!IF NOT EXISTS)/, 'every CREATE TABLE is IF NOT EXISTS');
  assert.doesNotMatch(sql, /CREATE INDEX (?!IF NOT EXISTS)/, 'every CREATE INDEX is IF NOT EXISTS');
});

test('default rows never overwrite what the hotel changed', () => {
  const inserts = sql.match(/INSERT INTO[\s\S]*?;/g) || [];
  assert.ok(inserts.length >= 4);
  for (const s of inserts) assert.match(s, /ON CONFLICT .* DO NOTHING;$/s);
});

test('double-booking guard and hotel time zone are in the schema', () => {
  assert.match(sql, /CREATE TRIGGER trg_bookings_no_overlap BEFORE INSERT OR UPDATE ON bookings/);
  assert.match(sql, /DOUBLE_BOOKING/);
  assert.match(sql, /SET timezone TO %L', current_database\(\), 'Asia\/Manila'/);
});

test('every role and down-payment default is seeded', () => {
  for (const r of ['superadmin', 'owner', 'admin', 'agent']) assert.match(sql, new RegExp(`\\('${r}'`));
  assert.match(sql, /'users\.manage'|"users\.manage"/);
  assert.match(sql, /\('dp_percent', '50'\)/);
  assert.match(sql, /\('gcash', 'GCash', 1\)/);
});
