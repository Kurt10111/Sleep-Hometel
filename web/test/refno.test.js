import test from 'node:test';
import assert from 'node:assert/strict';
import { findReference } from '../src/refno.js';

const ref = (text) => findReference(text)?.ref ?? null;

test('GCash: "Ref No." with spaced digit groups, date after it', () => {
  const text = `Sent via GCash
Amount 850.00
Total Amount Sent P850.00
Ref No. 1012 345 678901 Dec 31, 2026 3:45 PM`;
  assert.equal(ref(text), '1012345678901');
  assert.equal(findReference(text).sure, true);
});

test('GCash: number on the line after the label', () => {
  assert.equal(ref('Reference No.\n7021 456 112233\nDec 30, 2026'), '7021456112233');
});

test('Maya: "Reference ID" with letters and digits', () => {
  assert.equal(ref('Payment successful\nReference ID 6A1B 2C3D 4E5F\nAmount PHP 850.00'), '6A1B2C3D4E5F');
});

test('Bank / InstaPay: "Transaction Ref. No.:" mixed reference', () => {
  assert.equal(ref('InstaPay Transfer\nTransaction Ref. No.: FT24365ABCD\nSent to SLEEP HOMETEL'), 'FT24365ABCD');
});

test('OCR misreads inside a numeric reference are fixed (O->0, l->1, S->5)', () => {
  assert.equal(ref('Ref No. 1O12 345 67890l'), '1012345678901');
  assert.equal(ref('Ref No: 2S14 778 001122'), '2514778001122');
});

test('a label without a number next to it is skipped', () => {
  assert.equal(ref('Transaction Date Dec 31, 2026\nRef No. 5012 345 600001'), '5012345600001');
});

test('no label: falls back to the longest 10-16 digit number, not a phone number', () => {
  const r = findReference('GCash\n09171234567\n+63 917 123 4567\nP850.00\n1012 345 678901');
  assert.equal(r.ref, '1012345678901');
  assert.equal(r.sure, false);
});

test('nothing usable returns null', () => {
  assert.equal(findReference('Thank you!\nP850.00\nDec 31, 2026'), null);
  assert.equal(findReference(''), null);
  assert.equal(findReference(null), null);
});
