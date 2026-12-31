/**
 * Agent commission rules.
 *  - Only the owner (commissions.manage) sets the peso amount or releases it.
 *  - Admin/owner (bookings.view_all) see every commission; an agent sees it only on
 *    bookings credited to them (agent_id), never on others'.
 */
const { can } = require('../middleware/auth');

const COMMISSION_FIELDS = ['agent_fee', 'commission_released_at'];

function sanitizeCommissionInput(user, data) {
  if (can(user, 'commissions.manage')) return data;
  const { agent_fee, ...rest } = data; // eslint-disable-line no-unused-vars
  return rest;
}

function hideCommission(user, booking) {
  if (!booking) return booking;
  if (can(user, 'bookings.view_all') || (booking.agent_id != null && booking.agent_id === user.id)) return booking;
  const copy = { ...booking };
  for (const f of COMMISSION_FIELDS) delete copy[f];
  return copy;
}

function commissionState(b) {
  if (b.agent_fee == null) return 'Not set';
  return b.commission_released_at ? 'Released' : 'Unpaid';
}

module.exports = { sanitizeCommissionInput, hideCommission, commissionState };
