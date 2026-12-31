const router = require('express').Router();
const { z } = require('zod');
const { pool } = require('../config/db');
const { ah, parse, ApiError } = require('../utils/http');
const { authenticate, requirePermission, can } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { ACTIVE_STATUSES } = require('../services/bookingService');
const { isValidDate, addDays, today } = require('../utils/dates');
const files = require('../services/files');
const { imageUpload } = require('../utils/imageUpload');

const upload = imageUpload();

/** Shared helper: attach images to a list of rooms */
async function withImages(rooms) {
  if (!rooms.length) return rooms;
  const [imgs] = await pool.query(
    'SELECT id, room_id, url, caption, sort_order FROM room_images WHERE room_id IN (?) ORDER BY sort_order, id',
    [rooms.map((r) => r.id)],
  );
  return rooms.map((r) => ({
    ...r,
    amenities: typeof r.amenities === 'string' ? JSON.parse(r.amenities) : r.amenities || [],
    images: imgs.filter((i) => i.room_id === r.id),
  }));
}

router.use(authenticate);

router.get('/', requirePermission('rooms.view'), ah(async (_req, res) => {
  const [rooms] = await pool.query('SELECT * FROM rooms ORDER BY code');
  res.json(await withImages(rooms));
}));

/**
 * GET /api/rooms/availability?from=YYYY-MM-DD&days=14
 * Timeline data: every room plus the active bookings that touch the window.
 * Agents only see guest names on bookings they created.
 */
router.get('/availability', requirePermission('rooms.view'), ah(async (req, res) => {
  const from = isValidDate(req.query.from) ? req.query.from : today();
  const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 62);
  const to = addDays(from, days);
  const [rooms] = await pool.query('SELECT id, code, name, room_type, rate_per_night, rate_12h, rate_monthly, max_occupancy, max_capacity, status FROM rooms ORDER BY code');
  const [bookings] = await pool.query(
    `SELECT id, reference, room_id, guest_name, check_in, check_out, status, booked_by_user_id
       FROM bookings
      WHERE status IN (?) AND check_in < ? AND check_out > ?
      ORDER BY check_in`,
    [ACTIVE_STATUSES.concat('checked_out'), `${to} 00:00:00`, `${from} 00:00:00`],
  );
  const seeAll = can(req.user, 'bookings.view_all');
  res.json({
    from,
    to,
    days,
    rooms,
    bookings: bookings.map((b) => ({
      ...b,
      guest_name: seeAll || b.booked_by_user_id === req.user.id ? b.guest_name : 'Reserved',
    })),
  });
}));

router.get('/:id', requirePermission('rooms.view'), ah(async (req, res) => {
  const [rooms] = await pool.query('SELECT * FROM rooms WHERE id = ?', [req.params.id]);
  if (!rooms.length) throw ApiError.notFound('Room not found');
  res.json((await withImages(rooms))[0]);
}));

const roomSchema = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(2).max(120),
  room_type: z.string().trim().max(60).default('Standard'),
  description: z.string().max(5000).optional().nullable(),
  amenities: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  rate_per_night: z.coerce.number().positive(),
  rate_12h: z.coerce.number().positive().optional().nullable(),
  rate_monthly: z.coerce.number().positive().optional().nullable(),
  max_occupancy: z.coerce.number().int().min(1).max(50),
  max_capacity: z.coerce.number().int().min(1).max(50).optional().nullable(),
  status: z.enum(['available', 'maintenance', 'inactive']).default('available'),
});

router.post('/', requirePermission('rooms.manage'), ah(async (req, res) => {
  const b = parse(roomSchema, req.body);
  const [r] = await pool.query(
    `INSERT INTO rooms (code, name, room_type, description, amenities, rate_per_night, rate_12h, rate_monthly, max_occupancy, max_capacity, status)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [b.code, b.name, b.room_type, b.description || null, JSON.stringify(b.amenities), b.rate_per_night, b.rate_12h || null, b.rate_monthly || null, b.max_occupancy, b.max_capacity || null, b.status],
  );
  audit(req, 'room.create', 'room', r.insertId, { code: b.code });
  res.status(201).json({ id: r.insertId });
}));

router.patch('/:id', requirePermission('rooms.manage'), ah(async (req, res) => {
  const b = parse(roomSchema.partial(), req.body);
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(b)) {
    if (v === undefined) continue;
    sets.push(`${k} = ?`);
    params.push(k === 'amenities' ? JSON.stringify(v) : v);
  }
  if (!sets.length) return res.json({ ok: true });
  const [r] = await pool.query(`UPDATE rooms SET ${sets.join(', ')} WHERE id = ?`, [...params, req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Room not found');
  audit(req, 'room.update', 'room', req.params.id, b);
  res.json({ ok: true });
}));

router.delete('/:id', requirePermission('rooms.manage'), ah(async (req, res) => {
  // Rooms with booking history cannot be deleted (FK); set them inactive instead.
  const [r] = await pool.query('DELETE FROM rooms WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Room not found');
  audit(req, 'room.delete', 'room', req.params.id);
  res.json({ ok: true });
}));

/** Add an image by URL (JSON) or file upload (multipart field "image") */
router.post('/:id/images', requirePermission('rooms.manage'), upload.single('image'), ah(async (req, res) => {
  let url = req.file ? null : parse(z.object({ url: z.string().url().max(500) }), req.body).url;
  const [[room]] = await pool.query('SELECT id FROM rooms WHERE id = ?', [req.params.id]);
  if (!room) throw ApiError.notFound('Room not found');
  if (req.file) url = files.fileUrl(await files.saveFile('room', req.file));
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM room_images WHERE room_id = ?', [req.params.id]);
  const [r] = await pool.query('INSERT INTO room_images (room_id, url, caption, sort_order) VALUES (?,?,?,?)', [
    req.params.id, url, req.body.caption || null, n,
  ]);
  audit(req, 'room.image_add', 'room', req.params.id, { url });
  res.status(201).json({ id: r.insertId, url });
}));

router.delete('/:id/images/:imageId', requirePermission('rooms.manage'), ah(async (req, res) => {
  const [[img]] = await pool.query('SELECT url FROM room_images WHERE id = ? AND room_id = ?', [req.params.imageId, req.params.id]);
  await pool.query('DELETE FROM room_images WHERE id = ? AND room_id = ?', [req.params.imageId, req.params.id]);
  if (img) await files.deleteFile(files.idFromUrl(img.url));
  audit(req, 'room.image_delete', 'room', req.params.id, { imageId: req.params.imageId });
  res.json({ ok: true });
}));

module.exports = router;
module.exports.withImages = withImages;
