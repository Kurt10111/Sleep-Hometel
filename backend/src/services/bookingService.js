/**
 * Booking service: the ONLY place bookings are written.
 *
 * Double-booking prevention happens in three layers:
 *  1. Inside a transaction we lock the room row with SELECT ... FOR UPDATE.
 *     Every writer for the same room queues on that lock, so two agents pressing
 *     "Book" at the same moment are serialised and the second one sees the first booking.
 *  2. With the lock held we look for any ACTIVE booking whose range overlaps.
 *  3. BEFORE INSERT/UPDATE triggers in MySQL re-check the overlap and SIGNAL an error
 *     for any write that bypasses this service.
 *
 * Overlap rule (half-open intervals):
 *   existing.check_in < new.check_out AND existing.check_out > new.check_in
 * so a 12:00 check-out and a 12:00 (or 14:00) check-in on the same day do not conflict.
 */
const { withTransaction, pool } = require('../config/db');
const { ApiError } = require('../utils/http');
const { capacityOf, getFees, quote } = require('./pricing');
const { surchargesFor, minNightsError, canBypassMinNights } = require('./rateRules');

/** Refuse stays below the hotel-wide minimum, except for the owner. */
function enforceMinNights(q, fees, actor) {
  if (canBypassMinNights(actor)) return;
  const msg = minNightsError(q, fees.min_nights);
  if (msg) throw ApiError.unprocessable(msg);
}

const ACTIVE_STATUSES = ['pending', 'confirmed', 'checked_in'];
const REVENUE_STATUSES = ['confirmed', 'checked_in', 'checked_out'];
const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['checked_in', 'cancelled', 'no_show', 'pending'],
  checked_in: ['checked_out'],
  checked_out: [],
  cancelled: [],
  no_show: [],
};

/** Pure overlap test, exported for unit tests. Works on 'YYYY-MM-DD HH:MM:SS' strings (they sort lexically). */
function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart;
}

function paymentStatus(total, paid) {
  if (paid <= 0) return 'unpaid';
  if (paid + 0.005 < total) return 'partial';
  return 'paid';
}

const round2 = (n) => Math.round(n * 100) / 100;

function makeReference() {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `BK-${ymd}-${Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0')}`;
}

/**
 * Active bookings for `roomId` that overlap [checkIn, checkOut).
 * Pass `lock = true` inside a transaction (after locking the room).
 */
async function findConflicts(conn, roomId, checkIn, checkOut, excludeId = null, lock = true) {
  const params = [roomId, ACTIVE_STATUSES, checkOut, checkIn];
  if (excludeId) params.push(excludeId);
  const [rows] = await conn.query(
    `SELECT id, reference, guest_name, check_in, check_out, status
       FROM bookings
      WHERE room_id = ?
        AND status IN (?)
        AND check_in < ? AND check_out > ?
        ${excludeId ? 'AND id <> ?' : ''}
      ${lock ? 'FOR UPDATE' : ''}`,
    params,
  );
  return rows;
}

async function lockRoom(conn, roomId) {
  const [[room]] = await conn.query('SELECT * FROM rooms WHERE id = ? FOR UPDATE', [roomId]);
  if (!room) throw ApiError.notFound('Room not found');
  return room;
}

function conflictError(conflicts, showGuests) {
  return ApiError.conflict('This room is already booked for the selected dates.', {
    code: 'DOUBLE_BOOKING',
    conflicts: conflicts.map((c) => ({
      reference: c.reference,
      check_in: c.check_in,
      check_out: c.check_out,
      status: c.status,
      ...(showGuests ? { guest_name: c.guest_name } : {}),
    })),
  });
}

/** Read-only availability check used by the UI before submitting. */
async function checkAvailability(roomId, checkIn, checkOut, excludeId = null) {
  const conflicts = await findConflicts(pool, roomId, checkIn, checkOut, excludeId, false);
  return { available: conflicts.length === 0, conflicts };
}

/**
 * Create a booking atomically.
 * @param {object} data   validated input, dates already normalised to SQL datetimes
 * @param {object} actor  req.user
 * @param {object} [opts] { conn } to join an outer transaction (used by inquiry conversion)
 */
async function createBooking(data, actor, opts = {}) {
  const run = async (conn) => {
    if (data.check_out <= data.check_in) throw ApiError.unprocessable('Check-out must be after check-in.');
    const room = await lockRoom(conn, data.room_id);
    if (room.status !== 'available') throw ApiError.conflict(`Room ${room.code} is not accepting bookings (${room.status}).`);
    if (data.guests_count > capacityOf(room)) {
      throw ApiError.unprocessable(`Room ${room.code} can accommodate at most ${capacityOf(room)} guests.`);
    }

    const status = data.status || 'pending';
    if (ACTIVE_STATUSES.includes(status)) {
      const conflicts = await findConflicts(conn, room.id, data.check_in, data.check_out);
      if (conflicts.length) throw conflictError(conflicts, actor.role !== 'agent');
    }

    const fees = await getFees(conn);
    const q = quote(
      data.rate_per_night ? { ...room, rate_per_night: data.rate_per_night } : room,
      { check_in: data.check_in, check_out: data.check_out, guests_count: data.guests_count, extra_bedding: data.extra_bedding || 0, pets: data.pets || 0 },
      fees,
      await surchargesFor(room.id, data.check_in, data.check_out, conn),
    );
    enforceMinNights(q, fees, actor);
    const { nights, rate } = q;
    const total = round2(data.total_amount ?? q.total);
    const paid = data.amount_paid || 0;
    if (paid > total) throw ApiError.unprocessable('Amount paid cannot exceed the booking total.');

    await resolveAgent(conn, data);

    let insertId;
    for (let attempt = 0; attempt < 5 && !insertId; attempt++) {
      try {
        const [r] = await conn.query(
          `INSERT INTO bookings (reference, room_id, guest_name, guest_email, guest_phone, guests_count,
              check_in, check_out, stay_type, nights, extra_bedding, pets, discount, holiday_charge, rate_per_night, total_amount, amount_paid, payment_status,
              status, source, booked_by_user_id, agent_id, agent_name, agent_fee, inquiry_id, notes)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            makeReference(), room.id, data.guest_name, data.guest_email || null, data.guest_phone || null, data.guests_count,
            data.check_in, data.check_out, q.stay_type, nights, q.extra_bedding, q.pets, q.discount, q.holiday_charge, rate, total, paid, paymentStatus(total, paid),
            status, data.source || 'walk_in', actor.id || null, data.agent_id || null, data.agent_name || null, data.agent_fee ?? null,
            data.inquiry_id || null, data.notes || null,
          ],
        );
        insertId = r.insertId;
      } catch (e) {
        if (e.code !== 'ER_DUP_ENTRY' || !/reference/.test(e.sqlMessage || '')) throw e;
      }
    }
    if (!insertId) throw new Error('Could not generate a unique booking reference');

    if (paid > 0) {
      await conn.query(
        'INSERT INTO payments (booking_id, amount, method, kind, reference_no, received_by) VALUES (?,?,?,?,?,?)',
        [insertId, paid, data.payment_method || 'cash', paid >= total ? 'full' : 'down_payment', data.payment_reference || null, actor.id || null],
      );
    }
    return getBooking(insertId, conn);
  };
  return opts.conn ? run(opts.conn) : withTransaction(run);
}

/** Update booking details (room, dates, guest info, notes). Re-checks overlap with locks held. */
async function updateBooking(id, patch, actor) {
  return withTransaction(async (conn) => {
    const [[current]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [id]);
    if (!current) throw ApiError.notFound('Booking not found');
    if (['checked_out', 'cancelled', 'no_show'].includes(current.status)) {
      throw ApiError.conflict(`A ${current.status.replace('_', ' ')} booking can no longer be edited.`);
    }
    if ('agent_name' in patch) await resolveAgent(conn, patch);
    const next = { ...current, ...patch };
    if (next.check_out <= next.check_in) throw ApiError.unprocessable('Check-out must be after check-in.');
    const room = await lockRoom(conn, next.room_id);
    if (next.room_id !== current.room_id && room.status !== 'available') {
      throw ApiError.conflict(`Room ${room.code} is not accepting bookings (${room.status}).`);
    }
    if (next.guests_count > capacityOf(room)) {
      throw ApiError.unprocessable(`Room ${room.code} can accommodate at most ${capacityOf(room)} guests.`);
    }

    const datesChanged =
      next.room_id !== current.room_id || next.check_in !== current.check_in || next.check_out !== current.check_out;
    if (datesChanged) {
      const conflicts = await findConflicts(conn, next.room_id, next.check_in, next.check_out, id);
      if (conflicts.length) throw conflictError(conflicts, actor.role !== 'agent');
    }

    const repriced = datesChanged || patch.rate_per_night != null
      || next.guests_count !== current.guests_count || next.extra_bedding !== current.extra_bedding
      || Number(next.pets || 0) !== Number(current.pets || 0);
    const keepRate = next.room_id === current.room_id && patch.rate_per_night == null;
    const fees = await getFees(conn);
    const q = quote(
      { ...room, rate_per_night: patch.rate_per_night ?? (keepRate && current.stay_type === '22h' ? current.rate_per_night : room.rate_per_night) },
      { check_in: next.check_in, check_out: next.check_out, guests_count: next.guests_count, extra_bedding: next.extra_bedding || 0, pets: next.pets || 0 },
      fees,
      await surchargesFor(next.room_id, next.check_in, next.check_out, conn),
    );
    if (datesChanged) enforceMinNights(q, fees, actor);
    const { nights, rate } = repriced ? q : { nights: current.nights, rate: current.rate_per_night };
    const total = round2(patch.total_amount ?? (repriced ? q.total : current.total_amount));

    await conn.query(
      `UPDATE bookings SET room_id=?, guest_name=?, guest_email=?, guest_phone=?, guests_count=?, check_in=?, check_out=?,
              stay_type=?, nights=?, extra_bedding=?, pets=?, discount=?, holiday_charge=?, rate_per_night=?, total_amount=?, payment_status=?, agent_id=?,
              agent_name=?, agent_fee=?, source=?, notes=?
        WHERE id = ?`,
      [
        next.room_id, next.guest_name, next.guest_email, next.guest_phone, next.guests_count, next.check_in, next.check_out,
        repriced ? q.stay_type : current.stay_type, nights, repriced ? q.extra_bedding : current.extra_bedding, repriced ? q.pets : current.pets, repriced ? q.discount : current.discount,
        repriced ? q.holiday_charge : current.holiday_charge,
        rate, total, paymentStatus(total, current.amount_paid), next.agent_id, next.agent_name || null, next.agent_fee ?? null, next.source, next.notes, id,
      ],
    );
    return getBooking(id, conn);
  });
}

async function changeStatus(id, status) {
  return withTransaction(async (conn) => {
    const [[b]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [id]);
    if (!b) throw ApiError.notFound('Booking not found');
    if (b.status === status) return getBooking(id, conn);
    if (!TRANSITIONS[b.status].includes(status)) {
      throw ApiError.conflict(`Cannot change a booking from "${b.status}" to "${status}".`);
    }
    // Moving between active states never changes the date range, so no re-check is needed;
    // the trigger still guards it.
    await conn.query('UPDATE bookings SET status = ?, cancelled_at = ? WHERE id = ?', [
      status,
      status === 'cancelled' ? new Date() : b.cancelled_at,
      id,
    ]);
    return getBooking(id, conn);
  });
}

async function recordPayment(id, { amount, method, kind, reference_no }, actor) {
  return withTransaction(async (conn) => {
    const [[b]] = await conn.query('SELECT * FROM bookings WHERE id = ? FOR UPDATE', [id]);
    if (!b) throw ApiError.notFound('Booking not found');
    const newPaid = round2(b.amount_paid + amount);
    if (newPaid < 0) throw ApiError.unprocessable('Refund exceeds the amount paid.');
    await conn.query(
      'INSERT INTO payments (booking_id, amount, method, kind, reference_no, received_by) VALUES (?,?,?,?,?,?)',
      [
        id, amount, method,
        kind || (amount < 0 ? 'refund' : newPaid >= b.total_amount ? 'balance' : 'down_payment'),
        reference_no || null, actor.id,
      ],
    );
    const ps = amount < 0 && newPaid === 0 ? 'refunded' : paymentStatus(b.total_amount, newPaid);
    await conn.query('UPDATE bookings SET amount_paid = ?, payment_status = ? WHERE id = ?', [newPaid, ps, id]);
    return getBooking(id, conn);
  });
}

/**
 * A typed agent name that matches an active agent login links the booking to that agent
 * (so they can see it and its commission); otherwise the name is kept as a plain label.
 * Mutates and returns `data`.
 */
async function resolveAgent(conn, data) {
  const name = typeof data.agent_name === 'string' ? data.agent_name.trim() : '';
  if (!name) {
    if ('agent_name' in data) { data.agent_name = null; data.agent_id = null; } // cleared: walk-in, no agent credit
    return data;
  }
  const [[u]] = await conn.query(
    `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'agent' AND u.is_active = 1 AND (LOWER(u.full_name) = LOWER(?) OR LOWER(u.username) = LOWER(?)) LIMIT 1`,
    [name, name],
  );
  if (u) { data.agent_id = u.id; data.agent_name = null; } else { data.agent_id = null; data.agent_name = name; }
  return data;
}

/** Owner marks an agent commission paid (released) or not. */
/** Single-booking release/un-release; writes or adjusts the agent_commission expense. */
async function setCommissionReleased(id, released, { userId = null, method = 'cash' } = {}) {
  const [[b]] = await pool.query('SELECT id, agent_fee FROM bookings WHERE id = ?', [id]);
  if (!b) throw ApiError.notFound('Booking not found');
  if (b.agent_fee == null) throw ApiError.unprocessable('Set the commission first.');
  const { releaseCommissions, unreleaseCommission } = require('./commissionRelease');
  if (released) await releaseCommissions([id], { userId, method });
  else await unreleaseCommission(id);
  return getBooking(id);
}

async function getBooking(id, conn = pool) {
  const [[row]] = await conn.query(
    `SELECT b.*, r.code AS room_code, r.name AS room_name,
            bu.full_name AS booked_by_name, COALESCE(ag.full_name, b.agent_name) AS agent_name
       FROM bookings b
       JOIN rooms r ON r.id = b.room_id
       LEFT JOIN users bu ON bu.id = b.booked_by_user_id
       LEFT JOIN users ag ON ag.id = b.agent_id
      WHERE b.id = ?`,
    [id],
  );
  return row || null;
}

module.exports = {
  ACTIVE_STATUSES, REVENUE_STATUSES, TRANSITIONS,
  rangesOverlap, paymentStatus, findConflicts, checkAvailability,
  createBooking, updateBooking, changeStatus, recordPayment, getBooking, resolveAgent, setCommissionReleased,
};
