/**
 * Holiday rates and minimum nights (services/rateRules).
 * Admin (rates.request) asks; the owner (rates.approve) decides. The owner's own rules apply at once.
 */
const router = require('express').Router();
const { z } = require('zod');
const { pool, withTransaction } = require('../config/db');
const { ah, parse, ApiError } = require('../utils/http');
const { authenticate, requirePermission, can } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { parseIds } = require('../services/rateRules');
const d = require('../utils/dates');

router.use(authenticate);
const anyRates = requirePermission('rates.request', 'rates.approve');

const COLS = `rr.id, rr.kind, rr.name, to_char(rr.start_date, 'YYYY-MM-DD') AS start_date, to_char(rr.end_date, 'YYYY-MM-DD') AS end_date,
  rr.amount, rr.room_ids, rr.min_nights, rr.status, rr.decided_at, rr.created_at,
  ru.full_name AS requested_by_name, du.full_name AS decided_by_name`;

async function currentMinNights(conn = pool) {
  const [[row]] = await conn.query("SELECT setting_value FROM settings WHERE setting_key = 'min_nights'");
  return Number(row?.setting_value) || 0;
}

/** Make a min-nights rule the live one: write the setting and switch older approved ones off. */
async function applyMinNights(conn, rule) {
  await conn.query(
    "INSERT INTO settings (setting_key, setting_value) VALUES ('min_nights', ?) ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value",
    [String(rule.min_nights)],
  );
  await conn.query("UPDATE rate_rules SET status = 'off' WHERE kind = 'min_nights' AND status = 'approved' AND id <> ?", [rule.id]);
}

/** GET /api/rates: every rule (newest first), rooms to pick from, the live minimum and pending count. */
router.get('/', anyRates, ah(async (_req, res) => {
  const [rules] = await pool.query(
    `SELECT ${COLS} FROM rate_rules rr
       LEFT JOIN users ru ON ru.id = rr.requested_by
       LEFT JOIN users du ON du.id = rr.decided_by
      ORDER BY rr.status = 'pending' DESC, rr.created_at DESC, rr.id DESC LIMIT 200`,
  );
  const [rooms] = await pool.query("SELECT id, code, name, rate_per_night, rate_12h FROM rooms WHERE status <> 'inactive' ORDER BY CAST(NULLIF(regexp_replace(code, '[^0-9]', '', 'g'), '') AS INTEGER) NULLS LAST, code");
  res.json({
    rules: rules.map((r) => ({ ...r, room_ids: parseIds(r.room_ids) })),
    rooms,
    min_nights: await currentMinNights(),
    pending: rules.filter((r) => r.status === 'pending').length,
  });
}));

/** GET /api/rates/pending-count: for the menu badge. */
router.get('/pending-count', anyRates, ah(async (req, res) => {
  // Everything waiting for the owner: rate requests, discounts and extensions
  const [[c]] = await pool.query(
    `SELECT (SELECT COUNT(*) FROM rate_rules WHERE status = 'pending') AS rates,
            (SELECT COUNT(*) FROM bookings WHERE discount_status = 'pending' AND status NOT IN ('cancelled','no_show')) AS discounts,
            (SELECT COUNT(*) FROM booking_extensions WHERE status = 'pending') AS extensions`,
  );
  const rates = Number(c.rates);
  const discounts = can(req.user, 'rates.approve') ? Number(c.discounts) : 0;
  const extensions = can(req.user, 'rates.approve') ? Number(c.extensions) : 0;
  res.json({ pending: rates + discounts + extensions, rates, discounts, extensions });
}));

const holidaySchema = z.object({
  name: z.string({ required_error: 'Give it a name, e.g. Christmas' }).trim().min(2, 'Give it a name, e.g. Christmas').max(120),
  start_date: z.string().refine(d.isValidDate, 'Choose the first date'),
  end_date: z.string().refine(d.isValidDate, 'Choose the last date'),
  amount: z.coerce.number().positive('Enter how much to add per night').max(100000),
  room_ids: z.array(z.coerce.number().int().positive()).optional().nullable(),
});

async function insertRule(req, fields) {
  const auto = can(req.user, 'rates.approve');
  return withTransaction(async (conn) => {
    const [r] = await conn.query(
      `INSERT INTO rate_rules (kind, name, start_date, end_date, amount, room_ids, min_nights, status, requested_by, decided_by, decided_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [fields.kind, fields.name || null, fields.start_date || null, fields.end_date || null, fields.amount ?? null,
        fields.room_ids ? JSON.stringify(fields.room_ids) : null, fields.min_nights ?? null,
        auto ? 'approved' : 'pending', req.user.id, auto ? req.user.id : null, auto ? new Date() : null],
    );
    if (auto && fields.kind === 'min_nights') await applyMinNights(conn, { id: r.insertId, min_nights: fields.min_nights });
    return { id: r.insertId, status: auto ? 'approved' : 'pending' };
  });
}

/** POST /api/rates/holiday {name, start_date, end_date, amount, room_ids?} */
router.post('/holiday', anyRates, ah(async (req, res) => {
  const b = parse(holidaySchema, req.body);
  if (b.end_date < b.start_date) throw ApiError.unprocessable('The last date must be on or after the first date.');
  if (b.end_date < d.today()) throw ApiError.unprocessable('Those dates have already passed.');
  if (d.daysBetween(b.start_date, b.end_date) > 366) throw ApiError.unprocessable('A holiday rate can cover up to one year.');
  const roomIds = b.room_ids && b.room_ids.length ? [...new Set(b.room_ids)] : null;
  if (roomIds) {
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM rooms WHERE id IN (?)', [roomIds]);
    if (Number(n) !== roomIds.length) throw ApiError.unprocessable('One of the chosen rooms does not exist.');
  }
  const out = await insertRule(req, { kind: 'holiday', ...b, room_ids: roomIds });
  audit(req, 'rate.holiday_request', 'rate_rule', out.id, { ...b, status: out.status });
  res.status(201).json(out);
}));

/** POST /api/rates/min-nights {min_nights} (0 = no minimum) */
router.post('/min-nights', anyRates, ah(async (req, res) => {
  const { min_nights } = parse(z.object({ min_nights: z.coerce.number().int().min(0).max(30) }), req.body);
  if (min_nights === await currentMinNights()) throw ApiError.unprocessable('That is already the minimum.');
  const out = await insertRule(req, { kind: 'min_nights', name: 'Minimum nights', min_nights });
  audit(req, 'rate.min_nights_request', 'rate_rule', out.id, { min_nights, status: out.status });
  res.status(201).json(out);
}));

/** POST /api/rates/:id/decision {decision: approve|reject} (owner) */
router.post('/:id/decision', requirePermission('rates.approve'), ah(async (req, res) => {
  const { decision } = parse(z.object({ decision: z.enum(['approve', 'reject']) }), req.body);
  const out = await withTransaction(async (conn) => {
    const [[rule]] = await conn.query('SELECT * FROM rate_rules WHERE id = ? FOR UPDATE', [req.params.id]);
    if (!rule) throw ApiError.notFound('Rule not found');
    if (rule.status !== 'pending') throw ApiError.conflict('This request was already decided.');
    const status = decision === 'approve' ? 'approved' : 'rejected';
    await conn.query('UPDATE rate_rules SET status = ?, decided_by = ?, decided_at = NOW() WHERE id = ?', [status, req.user.id, rule.id]);
    if (status === 'approved' && rule.kind === 'min_nights') await applyMinNights(conn, rule);
    return { id: rule.id, status };
  });
  audit(req, `rate.${decision}`, 'rate_rule', out.id);
  res.json(out);
}));

/** POST /api/rates/:id/off: stop an approved holiday rate (owner). */
router.post('/:id/off', requirePermission('rates.approve'), ah(async (req, res) => {
  const [[rule]] = await pool.query('SELECT id, kind, status FROM rate_rules WHERE id = ?', [req.params.id]);
  if (!rule) throw ApiError.notFound('Rule not found');
  if (rule.kind !== 'holiday' || rule.status !== 'approved') throw ApiError.conflict('Only an approved holiday rate can be switched off.');
  await pool.query("UPDATE rate_rules SET status = 'off' WHERE id = ?", [rule.id]);
  audit(req, 'rate.off', 'rate_rule', rule.id);
  res.json({ id: rule.id, status: 'off' });
}));

module.exports = router;
