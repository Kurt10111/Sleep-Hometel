/** Public (no login) endpoints for the guest booking site. */
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { pool } = require('../config/db');
const { ah, parse, ApiError } = require('../utils/http');
const { withImages } = require('./rooms.routes');
const { ACTIVE_STATUSES, createBooking } = require('../services/bookingService');
const { capacityOf, getFees, quote, stayWindow } = require('../services/pricing');
const { surchargesBetween, minNightsError } = require('../services/rateRules');
const { addDays, hoursBetween, isValidDate, now, today } = require('../utils/dates');
const dp = require('../services/downPayment');
const { imageUpload } = require('../utils/imageUpload');
const { guestPhone } = require('../utils/phone');
const files = require('../services/files');

const proofUpload = imageUpload();

const requestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
const PUBLIC_SETTINGS = ['business_name', 'currency', 'default_check_in_time', 'default_check_out_time', 'contact_phone', 'contact_email', 'address', 'map_location',
  'tiktok', 'tiktok_url', 'facebook_url', 'extra_pax_fee', 'extra_bedding_fee', 'extension_hour_fee', 'security_deposit', 'pet_fee',
  'long_stay_discount_percent', 'long_stay_min_nights', 'min_nights'];
const ROOM_COLS = 'id, code, name, room_type, description, amenities, rate_per_night, rate_12h, max_occupancy, max_capacity';
const ORDER = "ORDER BY CAST(NULLIF(regexp_replace(code, '[^0-9]', '', 'g'), '') AS INTEGER) NULLS LAST, code";
const MAX_NIGHTS = 30;
const BOOK_AHEAD_DAYS = 365;

router.get('/settings', ah(async (_req, res) => {
  const [rows] = await pool.query('SELECT setting_key, setting_value FROM settings WHERE setting_key IN (?)', [PUBLIC_SETTINGS]);
  res.json({ ...Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value])), now: now() });
}));

/** What a guest needs to pay the down payment: the percent and the methods that are switched on. */
router.get('/payment-info', ah(async (_req, res) => {
  const methods = await dp.listMethods({ activeOnly: true });
  res.json({
    dp_percent: await dp.getDpPercent(),
    methods: methods.map(({ code, label, account_name, account_number, bank_name, qr_image }) => ({ code, label, account_name, account_number, bank_name, qr_image })),
  });
}));

/** All bookable rooms (home page). */
router.get('/rooms', ah(async (_req, res) => {
  const [rooms] = await pool.query(`SELECT ${ROOM_COLS} FROM rooms WHERE status = 'available' ${ORDER}`);
  res.json((await withImages(rooms)).map((r) => ({ ...r, capacity: capacityOf(r) })));
}));

/** One room + booked ranges for the next 120 days (no guest data). */
router.get('/rooms/:id', ah(async (req, res) => {
  const [rooms] = await pool.query(`SELECT ${ROOM_COLS} FROM rooms WHERE id = ? AND status = 'available'`, [req.params.id]);
  if (!rooms.length) throw ApiError.notFound('Room not found');
  const from = today();
  const [booked] = await pool.query(
    `SELECT check_in, check_out, CASE WHEN status = 'pending' THEN 'pending' ELSE 'booked' END AS hold FROM bookings
      WHERE room_id = ? AND status IN (?) AND check_out > ? AND check_in < ? ORDER BY check_in`,
    [req.params.id, ACTIVE_STATUSES, `${from} 00:00:00`, `${addDays(from, 120)} 00:00:00`],
  );
  const [room] = await withImages(rooms);
  res.json({ ...room, capacity: capacityOf(room), booked });
}));

/* ---------------------------------------------------------------------------
 * Stay search: the guest's choice -> exact window -> every room's fit, price and availability
 * ------------------------------------------------------------------------- */
const staySchema = z.object({
  stay_type: z.enum(['12h', '22h', 'custom'], { required_error: 'Choose overnight, 12 hours or a longer stay' }),
  date: z.string().refine(isValidDate, 'Choose a valid date'),
  time: z.string().regex(/^([01]\d|2[0-3]):00$/, 'Choose a check-in hour').optional(),
  nights: z.coerce.number().int().min(1).max(MAX_NIGHTS).default(1),
  // Longer stay: the guest's own check-out date and hour
  out_date: z.string().refine(isValidDate, 'Choose a valid check-out date').optional(),
  out_time: z.string().regex(/^([01]\d|2[0-3]):00$/, 'Choose a check-out hour').optional(),
  guests: z.coerce.number().int().min(1).max(20),
});

/** Validates the stay and returns its exact window. Throws a guest-friendly error otherwise. */
function resolveStay(s) {
  if (s.stay_type === 'custom' && (!s.out_date || !s.out_time)) throw ApiError.unprocessable('Choose your check-out date and time.');
  const win = stayWindow(s);
  if (s.stay_type === 'custom') {
    const hrs = hoursBetween(win.check_in, win.check_out);
    if (hrs < 22) throw ApiError.unprocessable('A longer stay must be at least 22 hours. Please choose a later check-out.');
    if (hrs > MAX_NIGHTS * 24) throw ApiError.unprocessable(`Stays can be up to ${MAX_NIGHTS} nights.`);
  }
  const current = now();
  if (win.check_in < current) throw ApiError.unprocessable('That check-in time has already passed. Please choose a later time.');
  if (s.date > addDays(current.slice(0, 10), BOOK_AHEAD_DAYS)) throw ApiError.unprocessable(`We take bookings up to ${BOOK_AHEAD_DAYS} days ahead.`);
  return win;
}

/**
 * GET /api/public/search?stay_type=22h&date=2026-11-27&nights=1&guests=4
 * GET /api/public/search?stay_type=12h&date=2026-11-27&time=20:00&guests=2
 * Every room, grouped by how well it fits the party:
 *   fit = 'standard' (good for that many), 'extra' (fits with extra-guest charges), 'too_small'
 */
router.get('/search', ah(async (req, res) => {
  const s = parse(staySchema, req.query);
  const win = resolveStay(s);
  const [rooms] = await pool.query(`SELECT ${ROOM_COLS} FROM rooms WHERE status = 'available' ${ORDER}`);
  const [busy] = await pool.query(
    'SELECT room_id, MIN(CASE WHEN status = \'pending\' THEN 1 ELSE 0 END) AS only_pending FROM bookings WHERE status IN (?) AND check_in < ? AND check_out > ? GROUP BY room_id',
    [ACTIVE_STATUSES, win.check_out, win.check_in],
  );
  // 'pending' = held only by a booking waiting for approval; 'booked' = confirmed or occupied
  const holdOf = new Map(busy.map((r) => [r.room_id, Number(r.only_pending) ? 'pending' : 'booked']));
  const fees = await getFees();
  const nights = s.stay_type === '12h' ? 0 : s.stay_type === 'custom'
    ? Math.max(1, Math.floor((hoursBetween(win.check_in, win.check_out) + 2) / 24)) : s.nights;
  const tooShort = minNightsError({ stay_type: s.stay_type === '12h' ? '12h' : '22h', nights }, fees.min_nights);
  if (tooShort) throw ApiError.unprocessable(tooShort);
  const rulesFor = await surchargesBetween(win.check_in, win.check_out);
  const list = (await withImages(rooms)).map((r) => {
    const cap = capacityOf(r);
    const fit = s.guests <= r.max_occupancy ? 'standard' : s.guests <= cap ? 'extra' : 'too_small';
    return {
      ...r,
      capacity: cap,
      fit,
      available: !holdOf.has(r.id),
      hold: holdOf.get(r.id) || null,
      // Price with no bed sets (cheapest); the guest can add bed sets in the next step
      quote: fit === 'too_small' ? null : quote(r, { ...win, guests_count: s.guests, extra_bedding: 0 }, fees, rulesFor(r.id)),
    };
  });
  res.json({ ...win, stay_type: s.stay_type, nights, guests: s.guests, fees, rooms: list });
}));

/* ---------------------------------------------------------------------------
 * Booking request: holds the room immediately as a PENDING booking through the
 * same locked overlap check staff use, so two guests can never get the same slot.
 * ------------------------------------------------------------------------- */
const phone = guestPhone;
const requestSchema = staySchema.extend({
  room_id: z.coerce.number().int().positive(),
  extra_bedding: z.coerce.number().int().min(0).max(20).default(0),
  pets: z.coerce.number().int().min(0, 'Pets cannot be negative').max(3, 'Up to 3 small pets per room').default(0),
  guest_name: z.string({ required_error: 'Enter your full name' }).trim().min(2, 'Enter your full name').max(120),
  guest_phone: phone,
  guest_email: z.string().trim().email('Enter a valid email').max(160).optional().nullable().or(z.literal('')),
  notes: z.string().trim().max(1000).optional().nullable(),
  website: z.string().max(0).optional(), // honeypot: bots fill it, humans never see it
  // Down payment: how they paid and the receipt's reference no. (the receipt image comes as the "proof" file)
  method_code: z.string({ required_error: 'Choose how you paid the down payment' }).trim().min(1, 'Choose how you paid the down payment').max(32),
  reference_no: z.string({ required_error: 'Enter the reference number on your receipt' }).trim().max(80),
});

/**
 * POST /api/public/bookings (multipart/form-data): booking fields + "proof" (receipt image).
 * A booking is only accepted with a down-payment receipt; staff verify it before the money counts.
 */
router.post('/bookings', requestLimiter, proofUpload.single('proof'), ah(async (req, res) => {
  res.status(201).json(await bookWithProof(req.body, req.file));
}));

async function bookWithProof(body, file) {
  const b = parse(requestSchema, body);
  const methods = await dp.listMethods({ activeOnly: true });
  if (!methods.length) throw ApiError.unprocessable("Online payment isn't available right now. Please message or call us to book.");
  const method = methods.find((m) => m.code === b.method_code);
  if (!method) throw ApiError.unprocessable('That payment method is not available right now. Please choose another.');
  if (!file) throw ApiError.unprocessable('Upload a photo or screenshot of your receipt (JPG, PNG or WebP).');
  const ref = dp.normalizeRef(b.reference_no);
  if (!dp.validRef(ref)) throw ApiError.unprocessable('Enter the reference number exactly as it appears on your receipt.');
  await dp.assertRefUnused(ref);
  const win = resolveStay(b);
  const [[room]] = await pool.query(`SELECT ${ROOM_COLS}, status FROM rooms WHERE id = ?`, [b.room_id]);
  if (!room || room.status !== 'available') throw ApiError.unprocessable('That room is not available for booking.');
  if (b.guests > capacityOf(room)) throw ApiError.unprocessable(`This room can accommodate up to ${capacityOf(room)} guests.`);

  let booking;
  try {
    booking = await createBooking({
      room_id: room.id,
      guest_name: b.guest_name,
      guest_phone: b.guest_phone,
      guest_email: b.guest_email || null,
      guests_count: b.guests,
      extra_bedding: b.extra_bedding,
      pets: b.pets,
      check_in: win.check_in,
      check_out: win.check_out,
      status: 'pending',
      source: 'online',
      notes: b.notes ? `Guest note: ${b.notes}` : null,
    }, { id: null, role: 'guest' });
  } catch (e) {
    if (e.status === 409 || /DOUBLE_BOOKING/.test(e.message)) {
      throw ApiError.conflict('Sorry, someone just booked this room for that time. Please go back and choose another room or time.');
    }
    throw e;
  }
  const percent = await dp.getDpPercent();
  const dpDue = Math.min(dp.dpAmount(booking.total_amount, percent), Number(booking.total_amount));
  let fileId = null;
  try {
    fileId = await files.saveFile('proof', file);
    await pool.query(
      'INSERT INTO payment_proofs (booking_id, method_code, amount, reference_no, image_file) VALUES (?,?,?,?,?)',
      [booking.id, method.code, dpDue, ref, fileId],
    );
  } catch (e) {
    await pool.query('DELETE FROM bookings WHERE id = ?', [booking.id]); // no hold without its receipt
    await files.deleteFile(fileId).catch(() => {}); // and no receipt without its booking
    throw e;
  }
  return {
    reference: booking.reference,
    room: `${room.code} ${room.name}`,
    check_in: booking.check_in,
    check_out: booking.check_out,
    total_amount: booking.total_amount,
    dp_percent: percent,
    dp_amount: dpDue,
    balance: Number(booking.total_amount) - dpDue,
    payment_method: method.label,
    payment_reference: ref,
    message: 'We received your down payment receipt. We will check it and call or text you to confirm your booking.',
  };
}

/* ---------------------------------------------------------------------------
 * Questions (no room hold). Dates are optional.
 * ------------------------------------------------------------------------- */
const questionSchema = z.object({
  room_id: z.coerce.number().int().positive().optional().nullable(),
  guest_name: z.string({ required_error: 'Enter your name' }).trim().min(2, 'Enter your name').max(120),
  guest_phone: phone,
  guest_email: z.string().trim().email('Enter a valid email').max(160).optional().nullable().or(z.literal('')),
  date: z.string().refine(isValidDate, 'Choose a valid date').optional().nullable().or(z.literal('')),
  guests_count: z.coerce.number().int().min(1).max(20).default(1),
  notes: z.string({ required_error: 'Type your question' }).trim().min(3, 'Type your question').max(2000),
  website: z.string().max(0).optional(),
});

router.post('/inquiries', requestLimiter, ah(async (req, res) => {
  const b = parse(questionSchema, req.body);
  if (b.date && b.date < today()) throw ApiError.unprocessable('That date has already passed.');
  const [r] = await pool.query(
    `INSERT INTO inquiries (kind, room_id, guest_name, guest_email, guest_phone, guests_count, check_in, check_out, notes)
     VALUES ('question',?,?,?,?,?,?,?,?)`,
    [
      b.room_id || null, b.guest_name, b.guest_email ? b.guest_email.toLowerCase() : null, b.guest_phone, b.guests_count,
      b.date ? `${b.date} 14:00:00` : null, b.date ? `${addDays(b.date, 1)} 12:00:00` : null, b.notes,
    ],
  );
  res.status(201).json({ id: r.insertId, message: 'Thanks! We received your question and will get back to you soon.' });
}));

module.exports = router;
