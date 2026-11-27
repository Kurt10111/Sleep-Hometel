const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeCommissionInput, hideCommission, commissionState } = require('../src/services/commission');

const owner = { id: 1, permissions: ['bookings.view_all', 'commissions.manage'] };
const admin = { id: 2, permissions: ['bookings.view_all', 'bookings.create'] };
const agent = { id: 7, permissions: ['bookings.view_own'] };

test('only the owner may set agent_fee', () => {
  assert.equal(sanitizeCommissionInput(admin, { agent_fee: 300, guest_name: 'X' }).agent_fee, undefined);
  assert.equal(sanitizeCommissionInput(admin, { agent_fee: 300, guest_name: 'X' }).guest_name, 'X');
  assert.equal(sanitizeCommissionInput(owner, { agent_fee: 300 }).agent_fee, 300);
  assert.equal(sanitizeCommissionInput(agent, { agent_fee: 1 }).agent_fee, undefined);
});

test('admin sees commission; agent sees only their own', () => {
  assert.equal(hideCommission(admin, { id: 1, agent_fee: 300 }).agent_fee, 300);
  assert.equal(hideCommission(agent, { id: 1, agent_id: 7, agent_fee: 300 }).agent_fee, 300);
  const other = hideCommission(agent, { id: 2, agent_id: 9, agent_fee: 300, commission_released_at: 'x', booked_by_user_id: 7 });
  assert.ok(!('agent_fee' in other));
  assert.ok(!('commission_released_at' in other));
});

test('commission state labels', () => {
  assert.equal(commissionState({ agent_fee: null }), 'Not set');
  assert.equal(commissionState({ agent_fee: 200, commission_released_at: null }), 'Unpaid');
  assert.equal(commissionState({ agent_fee: 200, commission_released_at: '2026-11-20 10:00:00' }), 'Released');
});
