const router = require('express').Router();
const { z } = require('zod');
const { pool, withTransaction } = require('../config/db');
const { ah, parse, ApiError } = require('../utils/http');
const { authenticate, requirePermission } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { createBooking, checkAvailability } = require('../services/bookingService');

router.use(authenticate, requirePermission('inquiries.manage'));

router.get('/', ah(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.status) { where.push('i.status = ?'); params.push(req.query.status); }
  if (req.query.q) { where.push('(i.guest_name ILIKE ? OR i.guest_email ILIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  const [rows] = await pool.query(
    `SELECT i.*, r.code AS room_code, r.name AS room_name, u.full_name AS handled_by_name, b.reference AS booking_reference
       FROM inquiries i
       LEFT JOIN rooms r ON r.id = i.room_id
       LEFT JOIN users u ON u.id = i.handled_by
       LEFT JOIN bookings b ON b.id = i.booking_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY CASE i.status WHEN 'new' THEN 1 WHEN 'contacted' THEN 2 WHEN 'converted' THEN 3 ELSE 4 END, i.created_at DESC
      LIMIT 300`,
    params,
  );
  // Flag whether the requested room is still free, so staff see clashes before converting
  const withAvail = await Promise.all(rows.map(async (r) => {
    if (!r.room_id || !r.check_in || !['new', 'contacted'].includes(r.status)) return r;
    const { available } = await checkAvailability(r.room_id, r.check_in, r.check_out);
    return { ...r, room_available: available };
  }));
  res.json(withAvail);
}));

router.patch('/:id', ah(async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['new', 'contacted', 'declined']) }), req.body);
  const [r] = await pool.query(
    "UPDATE inquiries SET status = ?, handled_by = ? WHERE id = ? AND status <> 'converted'",
    [status, req.user.id, req.params.id],
  );
  if (!r.affectedRows) throw ApiError.conflict('Inquiry not found or already converted');
  audit(req, `inquiry.${status}`, 'inquiry', req.params.id);
  res.json({ ok: true });
}));

/**
 * POST /api/inquiries/:id/convert { room_id?, status?, amount_paid?, payment_method? }
 * Converts the inquiry into a real booking through the same locked overlap check,
 * so an approval can never create a double booking.
 */
router.post('/:id/convert', ah(async (req, res) => {
  const body = parse(
    z.object({
      room_id: z.coerce.number().int().positive().optional(),
      status: z.enum(['pending', 'confirmed']).default('confirmed'),
      amount_paid: z.coerce.number().min(0).optional(),
      payment_method: z.enum(['cash', 'gcash', 'bank_transfer', 'card', 'other']).optional(),
    }),
    req.body,
  );
  const booking = await withTransaction(async (conn) => {
    const [[inq]] = await conn.query('SELECT * FROM inquiries WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!inq) throw ApiError.notFound('Inquiry not found');
    if (inq.status === 'converted') throw ApiError.conflict('Inquiry already converted');
    if (!inq.check_in || !inq.check_out) throw ApiError.unprocessable('This question has no dates. Create the booking from the Bookings page instead.');
    const roomId = body.room_id || inq.room_id;
    if (!roomId) throw ApiError.unprocessable('Choose a room for this inquiry');
    const b = await createBooking(
      {
        room_id: roomId,
        guest_name: inq.guest_name,
        guest_email: inq.guest_email,
        guest_phone: inq.guest_phone,
        guests_count: inq.guests_count,
        extra_bedding: inq.extra_bedding || 0,
        check_in: inq.check_in,
        check_out: inq.check_out,
        status: body.status,
        source: 'inquiry',
        inquiry_id: inq.id,
        amount_paid: body.amount_paid,
        payment_method: body.payment_method,
        notes: inq.notes,
      },
      req.user,
      { conn },
    );
    await conn.query("UPDATE inquiries SET status = 'converted', booking_id = ?, handled_by = ? WHERE id = ?", [
      b.id, req.user.id, inq.id,
    ]);
    return b;
  });
  audit(req, 'inquiry.convert', 'inquiry', req.params.id, { booking: booking.reference });
  res.status(201).json(booking);
}));

module.exports = router;
