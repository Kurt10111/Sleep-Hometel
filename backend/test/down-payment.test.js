const test = require('node:test');
const assert = require('node:assert/strict');
const { dpAmount, normalizeRef, validRef } = require('../src/services/downPayment');

test('DP is the percent of the total, rounded up to the peso', () => {
  assert.equal(dpAmount(1699, 50), 850);
  assert.equal(dpAmount(1500, 50), 750);
  assert.equal(dpAmount(999, 30), 300);
  assert.equal(dpAmount(0, 50), 0);
});

test('DP percent is clamped to 1-100 and defaults to 50', () => {
  assert.equal(dpAmount(1000, undefined), 500);
  assert.equal(dpAmount(1000, 'abc'), 500);
  assert.equal(dpAmount(1000, 0), 500);
  assert.equal(dpAmount(1000, 150), 1000);
});

test('reference numbers are compared without spaces, dashes or case', () => {
  assert.equal(normalizeRef(' 1012 345 678901 '), '1012345678901');
  assert.equal(normalizeRef('ab-12 cd'), 'AB12CD');
  assert.equal(normalizeRef(null), '');
});

test('a reference number needs 6-40 letters/digits with at least 4 digits', () => {
  assert.equal(validRef('1012345678901'), true);
  assert.equal(validRef('FT2412ABCD9'), true);
  assert.equal(validRef('12345'), false);
  assert.equal(validRef('ABCDEFGH'), false);
  assert.equal(validRef('1234#5678'), false);
});
