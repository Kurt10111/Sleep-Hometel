const router = require('express').Router();
const { z } = require('zod');
const { pool } = require('../config/db');
const { ah, parse, ApiError } = require('../utils/http');
const { authenticate, requirePermission, can } = require('../middleware/auth');
const { audit } = require('../services/audit');
const svc = require('../services/bookingService');
const d = require('../utils/dates');
const { capacityOf, getFees, quote } = require('../services/pricing');
const { surchargesFor, minNightsError, canBypassMinNights } = require('../services/rateRules');
const { sanitizeCommissionInput, hideCommission } = require('../services/commission');
const files = require('../services/files');
const dp = require('../services/downPayment');
const { optionalPhone } = require('../utils/phone');

const { toSqlDateTime } = d;

router.use(authenticate);

const dt = (defTime) =>
  z.string().transform((v, ctx) => {
    const out = toSqlDateTime(v, defTime);
    if (!out) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Use YYYY-MM-DD or YYYY-MM-DDTHH:MM' });
    return out;
  });

const bookingSchema = z.object({
  room_id: z.coerce.number().int().positive(),
  guest_name: z.string().trim().min(2).max(120),
  guest_email: z.string().trim().email().max(160).optional().nullable().or(z.literal('')),
  guest_phone: optionalPhone,
  guests_count: z.coerce.number().int().min(1).max(50).default(1),
  extra_bedding: z.coerce.number().int().min(0).max(50).default(0),
  pets: z.coerce.number().int().min(0).max(10).default(0),
  check_in: dt('14:00'),
  check_out: dt('12:00'),
  eta_hours: z.coerce.number().int().min(0).max(3).optional(),
  stay_type: z.enum(['12h', '22h', 'monthly']).optional(),
  discount_amount: z.coerce.number().min(0).max(9999999).optional().nullable(),
  discount_reason: z.string().trim().max(200).optional().nullable(),
  status: z.enum(['pending', 'confirmed']).optional(),
  source: z.enum(['walk_in', 'agent', 'inquiry', 'phone', 'online', 'other']).optional(),
  agent_id: z.coerce.number().int().positive().optional().nullable(),
  agent_name: z.string().trim().max(80).optional().nullable(),
  agent_fee: z.coerce.number().min(0).max(9999999).optional().nullable(),
  rate_per_night: z.coerce.number().positive().optional(),
  total_amount: z.coerce.number().min(0).optional(),
  amount_paid: z.coerce.number().min(0).optional(),
  payment_method: z.enum(['cash', 'gcash', 'bank_transfer', 'card', 'other']).optional(),
  payment_reference: z.string().max(80).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

const isOwnOnly = (user) => !can(user, 'bookings.view_all');

/** Load a booking and make sure the caller may touch it (agents: only their own). */
async function loadScoped(req) {
  const b = await svc.getBooking(req.params.id);
  if (!b) throw ApiError.notFound('Booking not found');
  if (isOwnOnly(req.user) && b.booked_by_user_id !== req.user.id && b.agent_id !== req.user.id) {
    throw ApiError.notFound('Booking not found');
  }
  return b;
}

/** GET /api/bookings?status=&room_id=&from=&to=&q=&agent_id=&page=&limit= */
router.get('/', requirePermission('bookings.view_all', 'bookings.view_own'), ah(async (req, res) => {
  const { status, room_id, from, to, q, agent_id, month } = req.query;
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 200);
  const where = [];
  const params = [];
  if (isOwnOnly(req.user)) { where.push('(b.booked_by_user_id = ? OR b.agent_id = ?)'); params.push(req.user.id, req.user.id); }
  if (status) { where.push('b.status IN (?)'); params.push(String(status).split(',')); }
  if (room_id) { where.push('b.room_id = ?'); params.push(room_id); }
  if (agent_id) { where.push('b.agent_id = ?'); params.push(agent_id); }
  if (from) { where.push('b.check_out > ?'); params.push(`${from} 00:00:00`); }
  if (to) { where.push('b.check_in < ?'); params.push(`${to} 23:59:59`); }
  if (/^\d{4}-\d{2}$/.test(month || '')) {
    const start = `${month}-01`;
    where.push('b.check_in >= ? AND b.check_in < ?');
    params.push(start, d.addMonths(start, 1));
  }
  if (q) {
    where.push('(b.guest_name ILIKE ? OR b.reference ILIKE ? OR b.guest_email ILIKE ? OR b.guest_phone ILIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // Downpayment and walk-in (paid at the hotel, net of refunds) per booking, like the sheet's columns
  const money = `(SELECT booking_id,
                         SUM(CASE WHEN kind = 'down_payment' THEN amount ELSE 0 END) AS downpayment,
                         SUM(CASE WHEN kind <> 'down_payment' THEN amount ELSE 0 END) AS walkin
                    FROM payments GROUP BY booking_id)`;
  const own = isOwnOnly(req.user);
  // Totals count only real sales (same statuses as the Sales Report); cancelled / pending rows still list
  const rev = `b.status IN (${svc.REVENUE_STATUSES.map((s) => `'${s}'`).join(',')})`;
  const feeSum = own ? `CASE WHEN ${rev} AND b.agent_id = ? THEN b.agent_fee END` : `CASE WHEN ${rev} THEN b.agent_fee END`;
  const [[agg]] = await pool.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN ${rev} THEN b.total_amount END),0) AS total_amount,
            COALESCE(SUM(CASE WHEN ${rev} THEN pm.downpayment END),0) AS downpayment,
            COALESCE(SUM(CASE WHEN ${rev} THEN pm.walkin END),0) AS walkin,
            COALESCE(SUM(CASE WHEN ${rev} THEN b.total_amount - b.amount_paid END),0) AS balance,
            COALESCE(SUM(${feeSum}),0) AS agent_fee
       FROM bookings b LEFT JOIN ${money} pm ON pm.booking_id = b.id ${whereSql}`,
    own ? [req.user.id, ...params] : params,
  );
  const [rows] = await pool.query(
    `SELECT b.*, r.code AS room_code, r.name AS room_name, bu.full_name AS booked_by_name,
            COALESCE(ag.full_name, b.agent_name) AS agent_name,
            COALESCE(pm.downpayment,0) AS downpayment, COALESCE(pm.walkin,0) AS walkin,
            (b.total_amount - b.amount_paid) AS balance,
            (SELECT p.method FROM payments p WHERE p.booking_id = b.id ORDER BY p.paid_at DESC, p.id DESC LIMIT 1) AS payment_mode,
            (SELECT COUNT(*) FROM payment_proofs pp WHERE pp.booking_id = b.id AND pp.status = 'pending') AS proofs_pending
       FROM bookings b
       JOIN rooms r ON r.id = b.room_id
       LEFT JOIN users bu ON bu.id = b.booked_by_user_id
       LEFT JOIN users ag ON ag.id = b.agent_id
       LEFT JOIN ${money} pm ON pm.booking_id = b.id
      ${whereSql}
      ORDER BY b.created_at DESC, b.id DESC
      LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit],
  );
  const { total, ...totals } = agg;
  res.json({ data: rows.map((b) => hideCommission(req.user, b)), page, limit, total, totals });
}));

/** GET /api/bookings/agent-names: suggestions for the agent box (typed labels + agent logins) */
router.get('/agent-names', requirePermission('bookings.create'), ah(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT name FROM (
        SELECT DISTINCT agent_name AS name FROM bookings WHERE agent_name IS NOT NULL AND agent_name <> ''
        UNION
        SELECT u.full_name FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'agent' AND u.is_active = 1
      ) x ORDER BY name LIMIT 50`,
  );
  res.json(rows.map((r) => r.name));
}));

/** GET /api/bookings/check-availability?room_id=&check_in=&check_out=&exclude_id= */
router.get('/check-availability', requirePermission('rooms.view'), ah(async (req, res) => {
  const checkIn = toSqlDateTime(req.query.check_in, '14:00');
  const checkOut = toSqlDateTime(req.query.check_out, '12:00');
  if (!req.query.room_id || !checkIn || !checkOut) throw ApiError.badRequest('room_id, check_in and check_out are required');
  if (checkOut <= checkIn) throw ApiError.unprocessable('Check-out must be after check-in.');
  const result = await svc.checkAvailability(Number(req.query.room_id), checkIn, checkOut, Number(req.query.exclude_id) || null);
  const [[room]] = await pool.query('SELECT * FROM rooms WHERE id = ?', [req.query.room_id]);
  if (!room) throw ApiError.notFound('Room not found');
  const fees = await getFees();
  const q = quote(room, {
    check_in: checkIn, check_out: checkOut,
    guests_count: Number(req.query.guests_count) || 1, extra_bedding: Number(req.query.extra_bedding) || 0, pets: Number(req.query.pets) || 0,
    eta_hours: Math.min(3, Math.max(0, Number(req.query.eta_hours) || 0)), monthly: req.query.stay_type === 'monthly',
  }, fees, await surchargesFor(room.id, checkIn, checkOut));
  res.json({
    monthly_error: req.query.stay_type === 'monthly' && q.stay_type !== 'monthly'
      ? (room.rate_monthly ? 'A monthly stay is at least 30 nights.' : `Room ${room.code} has no monthly rate yet.`) : null,
    quote: { ...q, capacity: capacityOf(room) },
    min_nights_error: canBypassMinNights(req.user) ? null : minNightsError(q, fees.min_nights),
    available: result.available,
    conflicts: result.conflicts.map(({ reference, check_in, check_out, status }) => ({ reference, check_in, check_out, status })),
  });
}));

/** GET /api/bookings/approvals: discounts and extensions waiting for the owner */
router.get('/approvals', requirePermission('rates.approve'), ah(async (_req, res) => {
  const [discounts] = await pool.query(
    `SELECT b.id, b.reference, b.guest_name, b.check_in, b.check_out, b.eta_hours, b.nights, b.stay_type, b.total_amount,
            b.discount_amount, b.discount_reason, b.discount_status, b.status, r.code AS room_code,
            COALESCE(ag.full_name, b.agent_name, bu.full_name) AS requested_by_name
       FROM bookings b JOIN rooms r ON r.id = b.room_id
       LEFT JOIN users ag ON ag.id = b.agent_id LEFT JOIN users bu ON bu.id = b.booked_by_user_id
      WHERE b.discount_status = 'pending' AND b.status NOT IN ('cancelled','no_show')
      ORDER BY b.created_at DESC LIMIT 200`,
  );
  const [extensions] = await pool.query(
    `SELECT e.id, e.booking_id, e.hours, e.old_check_out, e.new_check_out, e.amount, e.status, e.created_at,
            b.reference, b.guest_name, b.check_in, r.code AS room_code, u.full_name AS requested_by_name
       FROM booking_extensions e JOIN bookings b ON b.id = e.booking_id JOIN rooms r ON r.id = b.room_id
       LEFT JOIN users u ON u.id = e.requested_by
      WHERE e.status = 'pending' ORDER BY e.created_at DESC LIMIT 200`,
  );
  res.json({ discounts, extensions });
}));

/** POST /api/bookings/extensions/:extId/decision {decision} (owner) */
router.post('/extensions/:extId/decision', requirePermission('rates.approve'), ah(async (req, res) => {
  const { decision } = parse(z.object({ decision: z.enum(['approve', 'reject']) }), req.body);
  const out = await svc.decideExtension(Number(req.params.extId), decision, req.user);
  audit(req, `extension.${decision}`, 'booking', out.booking.id, { extension_id: out.id });
  res.json({ ...out, booking: hideCommission(req.user, out.booking) });
}));

router.get('/:id', requirePermission('bookings.view_all', 'bookings.view_own'), ah(async (req, res) => {
  const b = await loadScoped(req);
  const [payments] = await pool.query(
    `SELECT p.*, u.full_name AS received_by_name FROM payments p LEFT JOIN users u ON u.id = p.received_by
      WHERE p.booking_id = ? ORDER BY p.paid_at`,
    [b.id],
  );
  const [extensions] = await pool.query(
    `SELECT e.id, e.hours, e.old_check_out, e.new_check_out, e.amount, e.status, e.created_at, u.full_name AS requested_by_name
       FROM booking_extensions e LEFT JOIN users u ON u.id = e.requested_by WHERE e.booking_id = ? ORDER BY e.id`,
    [b.id],
  );
  res.json(hideCommission(req.user, { ...b, payments, extensions, proofs: await dp.proofsFor(b.id) }));
}));

/** Load a proof and its booking, with the same visibility rule as the booking itself. */
async function loadProof(req) {
  const [[p]] = await pool.query('SELECT * FROM payment_proofs WHERE id = ?', [req.params.proofId]);
  if (!p) throw ApiError.notFound('Proof not found');
  req.params.id = p.booking_id;
  await loadScoped(req);
  return p;
}

/** GET /api/bookings/proofs/:proofId/image: the receipt image, only for staff who can see the booking */
router.get('/proofs/:proofId/image', requirePermission('bookings.view_all', 'bookings.view_own'), ah(async (req, res) => {
  const p = await loadProof(req);
  const f = await files.getFile(p.image_file);
  if (!f || f.kind !== 'proof') throw ApiError.notFound('Receipt image not found');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', f.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(f.data);
}));

/** POST /api/bookings/proofs/:proofId/decision {decision: verify|reject}: verify records the DP as a payment */
router.post('/proofs/:proofId/decision', requirePermission('payments.record'), ah(async (req, res) => {
  const { decision } = parse(z.object({ decision: z.enum(['verify', 'reject']) }), req.body);
  await loadProof(req);
  const out = await dp.decideProof(Number(req.params.proofId), decision, req.user);
  audit(req, `payment_proof.${out.status}`, 'booking', out.booking_id, { proof_id: out.id, reference_no: out.reference_no, amount: out.amount });
  res.json({ ok: true, status: out.status });
}));

router.post('/', requirePermission('bookings.create'), ah(async (req, res) => {
  const data = sanitizeCommissionInput(req.user, parse(bookingSchema, req.body));
  if (req.user.role === 'agent') {
    // Agents always book for themselves, at list price, and their bookings await admin approval.
    Object.assign(data, { agent_id: req.user.id, source: 'agent', status: 'pending' });
    delete data.agent_name;
    delete data.rate_per_night;
    delete data.total_amount;
  } else if (!can(req.user, 'bookings.approve')) {
    data.status = 'pending';
    delete data.total_amount;
  }
  if (data.agent_id) data.source = data.source || 'agent';
  data.discount_approved = can(req.user, 'rates.approve');
  const booking = await svc.createBooking(data, req.user);
  audit(req, 'booking.create', 'booking', booking.id, { reference: booking.reference, room: booking.room_code });
  res.status(201).json(hideCommission(req.user, booking));
}));

router.patch('/:id', requirePermission('bookings.update', 'bookings.update_own'), ah(async (req, res) => {
  const current = await loadScoped(req);
  const patch = sanitizeCommissionInput(req.user,
    parse(bookingSchema.omit({ status: true, amount_paid: true, payment_method: true, payment_reference: true }).partial(), req.body));
  // A released commission is already in Expenses: un-release first, then change the fee
  if (current.commission_released_at && 'agent_fee' in patch && Number(patch.agent_fee) !== Number(current.agent_fee)) {
    throw ApiError.unprocessable('Un-release the commission before changing it.');
  }
  // Commission is usually set after the stay, so a commission-only change works on any booking status
  if (Object.keys(patch).length === 1 && 'agent_fee' in patch) {
    await pool.query('UPDATE bookings SET agent_fee = ? WHERE id = ?', [patch.agent_fee, current.id]);
    audit(req, 'commission.set', 'booking', current.id, patch);
    return res.json(hideCommission(req.user, await svc.getBooking(current.id)));
  }
  // Once the owner has set a commission, only the owner may change who receives it
  const norm = (v) => (v || '').trim().toLowerCase();
  if ('agent_name' in patch && current.agent_fee != null && !can(req.user, 'commissions.manage')
      && norm(patch.agent_name) !== norm(current.agent_name)) {
    throw ApiError.forbidden('Only the owner can change the agent once a commission is set.');
  }
  if (!can(req.user, 'bookings.update')) {
    if (current.status !== 'pending') throw ApiError.forbidden('Only pending bookings can be edited by agents. Ask an admin.');
    delete patch.agent_id; delete patch.agent_name; delete patch.source; delete patch.rate_per_night; delete patch.total_amount;
  }
  if (!can(req.user, 'bookings.approve')) { delete patch.rate_per_night; delete patch.total_amount; }
  if ('discount_amount' in patch) {
    const same = Number(patch.discount_amount || 0) === Number(current.discount_amount || 0)
      && (patch.discount_reason || null) === (current.discount_reason || null);
    if (same) { delete patch.discount_amount; delete patch.discount_reason; } else patch.discount_approved = can(req.user, 'rates.approve');
  }
  const booking = await svc.updateBooking(current.id, patch, req.user);
  audit(req, 'booking.update', 'booking', booking.id, patch);
  res.json(hideCommission(req.user, booking));
}));

/** POST /api/bookings/:id/status { status } */
router.post('/:id/status', requirePermission('bookings.approve', 'bookings.cancel', 'bookings.cancel_own'), ah(async (req, res) => {
  const { status } = parse(
    z.object({ status: z.enum(['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show']) }),
    req.body,
  );
  const b = await loadScoped(req);
  const u = req.user;
  const allowed =
    can(u, 'bookings.approve') ||
    (status === 'cancelled' && (can(u, 'bookings.cancel') || (can(u, 'bookings.cancel_own') && b.status === 'pending')));
  if (!allowed) throw ApiError.forbidden('You cannot set this status.');
  const updated = await svc.changeStatus(b.id, status, u);
  audit(req, `booking.${status}`, 'booking', b.id, { from: b.status, to: status });
  res.json(hideCommission(u, updated));
}));

router.post('/:id/payments', requirePermission('payments.record'), ah(async (req, res) => {
  const body = parse(
    z.object({
      amount: z.coerce.number().refine((n) => n !== 0, 'Amount cannot be zero'),
      method: z.enum(['cash', 'gcash', 'maya', 'bank_transfer', 'card', 'other']).default('cash'),
      kind: z.enum(['down_payment', 'balance', 'full', 'refund']).optional(),
      reference_no: z.string().max(80).optional().nullable(),
    }),
    req.body,
  );
  const b = await loadScoped(req);
  const updated = await svc.recordPayment(b.id, body, req.user);
  audit(req, 'booking.payment', 'booking', b.id, body);
  res.status(201).json(hideCommission(req.user, updated));
}));

/** POST /api/bookings/:id/extend {hours}: owner applies at once; an agent's extension waits for the owner */
router.post('/:id/extend', requirePermission('bookings.update', 'bookings.update_own'), ah(async (req, res) => {
  const { hours } = parse(z.object({ hours: z.coerce.number().int().min(1).max(24 * 30) }), req.body);
  const b = await loadScoped(req);
  const out = await svc.extendStay(b.id, hours, req.user, can(req.user, 'bookings.approve'));
  audit(req, 'booking.extend', 'booking', b.id, out.extension);
  res.status(201).json({ ...out, booking: hideCommission(req.user, out.booking) });
}));

/** POST /api/bookings/:id/discount-decision {decision} (owner) */
router.post('/:id/discount-decision', requirePermission('rates.approve'), ah(async (req, res) => {
  const { decision } = parse(z.object({ decision: z.enum(['approve', 'reject']) }), req.body);
  const updated = await svc.decideDiscount(Number(req.params.id), decision);
  audit(req, `discount.${decision}`, 'booking', updated.id, { amount: updated.discount_amount });
  res.json(hideCommission(req.user, updated));
}));

/** POST /api/bookings/:id/commission-release { released }: owner marks the agent commission paid */
router.post('/:id/commission-release', requirePermission('commissions.manage'), ah(async (req, res) => {
  const { released } = parse(z.object({ released: z.boolean() }), req.body);
  const updated = await svc.setCommissionReleased(Number(req.params.id), released, { userId: req.user.id });
  audit(req, released ? 'commission.release' : 'commission.unrelease', 'booking', updated.id, { agent_fee: updated.agent_fee });
  res.json(updated);
}));

module.exports = router;
module.exports.bookingSchema = bookingSchema;
