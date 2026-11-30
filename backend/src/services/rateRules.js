/**
 * Holiday rates and the hotel-wide minimum stay.
 *
 *  - A holiday rule adds a fixed peso amount per night for the nights inside its dates
 *    (a 12-hour stay starting on one of those dates pays it once). It only counts once the
 *    owner approves it; overlapping rules use the bigger amount (see pricing.quote).
 *  - Minimum nights is one number kept in settings ('min_nights', 0 = none). When it is 1 or
 *    more, 12-hour stays are off and shorter stays are refused for everyone but the owner.
 *  - Admin requests both; the owner approves. Rules the owner creates apply straight away.
 */
const { pool } = require('../config/db');

const parseIds = (v) => {
  if (v == null) return null;
  if (Array.isArray(v)) return v.map(Number);
  try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(Number) : null; } catch { return null; }
};

/** Empty or missing room list = every room. */
function appliesToRoom(rule, roomId) {
  const ids = parseIds(rule.room_ids);
  return !ids || ids.length === 0 || ids.includes(Number(roomId));
}

/** Approved holiday rules for `roomId` that touch the stay's dates (as plain {start_date, end_date, amount}). */
async function surchargesFor(roomId, checkIn, checkOut, conn = pool) {
  const [rows] = await conn.query(
    `SELECT id, name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, amount, room_ids
       FROM rate_rules
      WHERE kind = 'holiday' AND status = 'approved' AND start_date <= ? AND end_date >= ?`,
    [checkOut.slice(0, 10), checkIn.slice(0, 10)],
  );
  return rows.filter((r) => appliesToRoom(r, roomId)).map((r) => ({ ...r, amount: Number(r.amount) }));
}

/** All approved holiday rules touching a date range, for pricing many rooms at once. */
async function surchargesBetween(checkIn, checkOut, conn = pool) {
  const [rows] = await conn.query(
    `SELECT id, name, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date, DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date, amount, room_ids
       FROM rate_rules
      WHERE kind = 'holiday' AND status = 'approved' AND start_date <= ? AND end_date >= ?`,
    [checkOut.slice(0, 10), checkIn.slice(0, 10)],
  );
  const rules = rows.map((r) => ({ ...r, amount: Number(r.amount) }));
  return (roomId) => rules.filter((r) => appliesToRoom(r, roomId));
}

/** Guest-facing reason a stay is below the minimum, or null when it is fine. */
function minNightsError({ stay_type, nights }, minNights) {
  const min = Math.max(0, Math.floor(Number(minNights) || 0));
  if (!min) return null;
  const label = `${min} night${min > 1 ? 's' : ''}`;
  if (stay_type === '12h') return `12-hour stays are not available right now. The minimum stay is ${label}.`;
  if ((nights || 0) < min) return `The minimum stay is ${label}. Please choose a later check-out.`;
  return null;
}

const canBypassMinNights = (actor) => ['owner', 'superadmin'].includes(actor?.role);

module.exports = { appliesToRoom, surchargesFor, surchargesBetween, minNightsError, canBypassMinNights, parseIds };
