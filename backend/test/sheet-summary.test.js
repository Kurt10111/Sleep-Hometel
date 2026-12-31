const test = require('node:test');
const assert = require('node:assert/strict');
const { sheetSummary } = require('../src/services/reportService');

const zero = { sales: 0, downpayment: 0, walkin: 0, expenses: 0, deposits: 0, target: 0, agentFees: 0, agentIncentive: 0 };

test('matches the November sheet', () => {
  const s = sheetSummary({ ...zero, sales: 169388, downpayment: 18346, walkin: 128874, expenses: 4081, target: 210000 });
  assert.equal(s.total_sales, 169388);
  assert.equal(s.total_cash_collected, 147220);
  assert.equal(s.balance_receivable, 22168);
  assert.equal(s.cash_less_expenses, 143139);
  assert.equal(s.cash_in_bank, 0);
  assert.equal(s.cash_on_hand, 143139);
  assert.equal(Math.round(s.target_pct * 100), 81);
});

test('bank deposits move cash from hand to bank', () => {
  const s = sheetSummary({ ...zero, sales: 1000, walkin: 1000, deposits: 600 });
  assert.equal(s.cash_in_bank, 600);
  assert.equal(s.cash_on_hand, 400);
});

test('refund lowers collected and raises balance', () => {
  const s = sheetSummary({ ...zero, sales: 1000, downpayment: 300, walkin: 700 - 200 });
  assert.equal(s.total_cash_collected, 800);
  assert.equal(s.balance_receivable, 200);
});

test('empty month is all zeros', () => {
  const s = sheetSummary(zero);
  for (const [k, v] of Object.entries(s)) assert.equal(v, 0, k);
});
