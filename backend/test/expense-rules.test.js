const test = require('node:test');
const assert = require('node:assert/strict');
const { OWNER_ONLY, assertCategoryAllowed } = require('../src/services/expenseRules');

const owner = { permissions: ['expenses.manage', 'commissions.manage'] };
const admin = { permissions: ['expenses.manage'] };
const MSG = 'Only the owner can record salary and agent commission.';

test('owner-only categories', () => {
  assert.deepEqual(OWNER_ONLY, ['salary', 'agent_commission']);
});
test('admin may log general and food', () => {
  assert.doesNotThrow(() => assertCategoryAllowed(admin, 'general'));
  assert.doesNotThrow(() => assertCategoryAllowed(admin, 'food'));
});
test('admin may not log salary or agent commission', () => {
  assert.throws(() => assertCategoryAllowed(admin, 'salary'), (e) => e.status === 403 && e.message === MSG);
  assert.throws(() => assertCategoryAllowed(admin, 'agent_commission'), (e) => e.status === 403 && e.message === MSG);
});
test('owner may log salary', () => {
  assert.doesNotThrow(() => assertCategoryAllowed(owner, 'salary'));
});
