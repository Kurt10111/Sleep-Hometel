import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPhone, phoneError, prettyPhone, validPhone } from '../src/phone.js';

test('accepts 09 numbers of 11 digits and 639 numbers of 12 digits', () => {
  assert.equal(validPhone('09171234567'), true);
  assert.equal(validPhone('639171234567'), true);
});

test('rejects wrong lengths, other prefixes and letters', () => {
  for (const bad of ['0917123456', '091712345678', '63917123456', '6391712345678', '08171234567', '19171234567', 'asdasd', '0917abc4567', '+639171234567', '']) {
    assert.equal(validPhone(bad), false, bad);
  }
});

test('cleanPhone keeps digits only and stops at the right length', () => {
  assert.equal(cleanPhone('0917-123 4567'), '09171234567');
  assert.equal(cleanPhone('asd0917'), '0917');
  assert.equal(cleanPhone('091712345678999'), '09171234567');
  assert.equal(cleanPhone('+63 917 123 4567 99'), '639171234567');
});

test('phoneError explains what is wrong', () => {
  assert.equal(phoneError('09171234567'), null);
  assert.match(phoneError('0917'), /11 digits/);
  assert.match(phoneError('63917'), /12 digits/);
  assert.match(phoneError('5551234'), /09 or 639/);
  assert.equal(phoneError('', { optional: true }), null);
  assert.match(phoneError(''), /mobile number/i);
});

test('prettyPhone spaces the number for reading', () => {
  assert.equal(prettyPhone('09171234567'), '0917 123 4567');
  assert.equal(prettyPhone('639171234567'), '63 917 123 4567');
  assert.equal(prettyPhone('12345'), '12345');
});
