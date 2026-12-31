const { test } = require('node:test');
const assert = require('node:assert/strict');
const { guestPhone, optionalPhone } = require('../src/utils/phone');

test('guestPhone accepts 09 + 9 digits and 639 + 9 digits, stripping spaces and dashes', () => {
  assert.equal(guestPhone.parse('09171234567'), '09171234567');
  assert.equal(guestPhone.parse('639171234567'), '639171234567');
  assert.equal(guestPhone.parse(' 0917-123 4567 '), '09171234567');
});

test('guestPhone rejects letters, wrong lengths and other prefixes', () => {
  for (const bad of ['asdasd', '0917123456', '091712345678', '63917123456', '08171234567', '+639171234567', '']) {
    assert.equal(guestPhone.safeParse(bad).success, false, bad);
  }
});

test('optionalPhone allows empty and null, but checks anything typed', () => {
  assert.equal(optionalPhone.parse(''), null);
  assert.equal(optionalPhone.parse(null), null);
  assert.equal(optionalPhone.parse(undefined), undefined);
  assert.equal(optionalPhone.parse('09171234567'), '09171234567');
  assert.equal(optionalPhone.safeParse('12345').success, false);
});
