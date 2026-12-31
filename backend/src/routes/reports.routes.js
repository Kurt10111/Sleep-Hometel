const router = require('express').Router();
const { pool } = require('../config/db');
const { ah } = require('../utils/http');
const { authenticate, requirePermission, can } = require('../middleware/auth');
const { z } = require('zod');
const { parse, ApiError } = require('../utils/http');
const { audit } = require('../services/audit');
const { salesReport, monthSummary } = require('../services/reportService');
const { REVENUE_STATUSES, ACTIVE_STATUSES } = require('../services/bookingService');
const d = require('../utils/dates');

router.use(authenticate);

/** GET /api/reports/sales?period=daily|weekly|monthly|annual&date=YYYY-MM-DD */
router.get('/sales', requirePermission('reports.view'), ah(async (req, res) => {
  const period = ['daily', 'weekly', 'monthly', 'annual'].includes(req.query.period) ? req.query.period : 'monthly';
  res.json(await salesReport(period, req.query.date));
}));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? m : d.today().slice(0, 7));
const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** GET /api/reports/summary?month=YYYY-MM: the spreadsheet's summary block */
router.get('/summary', requirePermission('reports.view'), ah(async (req, res) => {
  res.json(await monthSummary(req.query.month));
}));

/** GET /api/reports/deposits?month=YYYY-MM: bank deposits (Cash in Bank) */
router.get('/deposits', requirePermission('reports.view'), ah(async (req, res) => {
  const start = `${monthOf(req.query.month)}-01`;
  const [rows] = await pool.query(
    `SELECT bd.*, u.full_name AS recorded_by_name FROM bank_deposits bd LEFT JOIN users u ON u.id = bd.recorded_by
      WHERE bd.deposit_date >= ? AND bd.deposit_date < ? ORDER BY bd.deposit_date, bd.id`,
    [start, d.addMonths(start, 1)],
  );
  res.json(rows);
}));

router.post('/deposits', requirePermission('commissions.manage'), ah(async (req, res) => {
  const b = parse(z.object({
    deposit_date: z.string().refine(d.isValidDate, 'Use YYYY-MM-DD'),
    amount: z.coerce.number().positive().max(99999999),
    notes: z.string().trim().max(255).optional().nullable(),
  }), req.body);
  const [r] = await pool.query('INSERT INTO bank_deposits (deposit_date, amount, notes, recorded_by) VALUES (?,?,?,?)',
    [b.deposit_date, b.amount, b.notes || null, req.user.id]);
  audit(req, 'deposit.create', 'bank_deposit', r.insertId, b);
  res.status(201).json({ id: r.insertId });
}));

router.delete('/deposits/:id', requirePermission('commissions.manage'), ah(async (req, res) => {
  const [r] = await pool.query('DELETE FROM bank_deposits WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Deposit not found');
  audit(req, 'deposit.delete', 'bank_deposit', req.params.id);
  res.json({ ok: true });
}));

/** PUT /api/reports/target { amount }: monthly sales target */
router.put('/target', requirePermission('commissions.manage'), ah(async (req, res) => {
  const { amount } = parse(z.object({ amount: z.coerce.number().min(0).max(999999999) }), req.body);
  await pool.query(
    `INSERT INTO settings (setting_key, setting_value, updated_by) VALUES ('monthly_target_sales', ?, ?)
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_by = EXCLUDED.updated_by`,
    [String(amount), req.user.id]);
  audit(req, 'target.update', 'settings', 'monthly_target_sales', { amount });
  res.json({ ok: true });
}));

/** GET /api/reports/my-commissions?month=YYYY-MM: an agent's credited bookings and commission */
router.get('/my-commissions', requirePermission('bookings.view_own'), ah(async (req, res) => {
  const month = monthOf(req.query.month);
  const start = `${month}-01`;
  const [rows] = await pool.query(
    `SELECT b.id, b.created_at, b.guest_name, r.code AS room_code, b.stay_type, b.nights, b.total_amount,
            b.agent_fee, b.commission_released_at, b.status, b.check_in
       FROM bookings b JOIN rooms r ON r.id = b.room_id
      WHERE b.agent_id = ? AND b.status IN (?) AND b.check_in >= ? AND b.check_in < ?
      ORDER BY b.check_in`,
    [req.user.id, REVENUE_STATUSES, start, d.addMonths(start, 1)],
  );
  const sum = (f) => rows.filter(f).reduce((s, b) => s + Number(b.agent_fee || 0), 0);
  res.json({
    month, label: monthLabel(month), bookings: rows.length,
    earned: sum(() => true), released: sum((b) => b.commission_released_at), unpaid: sum((b) => !b.commission_released_at),
    rows,
  });
}));

/**
 * GET /api/reports/overview
 * Role-aware dashboard numbers. Financial figures only for users with reports.view;
 * agents get their own booking performance.
 */
router.get('/overview', requirePermission('dashboard.view'), ah(async (req, res) => {
  const today = d.today();
  const tomorrow = d.addDays(today, 1);
  const own = !can(req.user, 'bookings.view_all');
  const scope = own ? ' AND (booked_by_user_id = ? OR agent_id = ?)' : '';
  const sp = own ? [req.user.id, req.user.id] : [];

  const [[ops]] = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status IN ('confirmed','pending') AND check_in >= ? AND check_in < ?) AS arrivals_today,
       COUNT(*) FILTER (WHERE status = 'checked_in' AND check_out >= ? AND check_out < ?) AS departures_today,
       COUNT(*) FILTER (WHERE status = 'checked_in') AS in_house,
       COUNT(*) FILTER (WHERE status = 'pending') AS pending
     FROM bookings WHERE 1=1 ${scope}`,
    [today, tomorrow, today, tomorrow, ...sp],
  );
  const [[rooms]] = await pool.query(
    `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (WHERE status = 'available' AND id NOT IN (
              SELECT room_id FROM bookings WHERE status IN (?) AND check_in < ? AND check_out > ?)) AS free_tonight
       FROM rooms WHERE status <> 'inactive'`,
    [ACTIVE_STATUSES, `${tomorrow} 00:00:00`, `${today} 18:00:00`],
  );
  const [upcoming] = await pool.query(
    `SELECT b.id, b.reference, b.guest_name, b.check_in, b.check_out, b.status, r.code AS room_code
       FROM bookings b JOIN rooms r ON r.id = b.room_id
      WHERE b.status IN ('pending','confirmed') AND b.check_in >= ? ${scope.replace(/booked_by_user_id|agent_id/g, (m) => `b.${m}`)}
      ORDER BY b.check_in LIMIT 8`,
    [today, ...sp],
  );

  const out = {
    today,
    operations: {
      arrivals_today: Number(ops.arrivals_today || 0),
      departures_today: Number(ops.departures_today || 0),
      in_house: Number(ops.in_house || 0),
      pending: Number(ops.pending || 0),
      rooms_total: Number(rooms.total || 0),
      rooms_free_tonight: Number(rooms.free_tonight || 0),
    },
    upcoming,
  };

  if (can(req.user, 'inquiries.manage')) {
    const [[inq]] = await pool.query("SELECT COUNT(*) AS n FROM inquiries WHERE status = 'new'");
    out.operations.new_inquiries = inq.n;
  }

  if (can(req.user, 'reports.view')) {
    const month = await salesReport('monthly', today);
    out.finance = { month: month.range.label, ...month.totals, trend: month.trend.slice(-6) };
  }

  if (own) {
    const ms = d.startOfMonth(today);
    const [[mine]] = await pool.query(
      `SELECT COUNT(*) AS bookings, COALESCE(SUM(b.total_amount),0) AS value,
              ROUND(COALESCE(SUM(b.total_amount),0) * ? / 100, 2) AS est_commission
         FROM bookings b
        WHERE (b.booked_by_user_id = ? OR b.agent_id = ?) AND b.status IN (?) AND b.check_in >= ? AND b.check_in < ?`,
      [req.user.commission_rate || 0, req.user.id, req.user.id, REVENUE_STATUSES, ms, d.addMonths(ms, 1)],
    );
    out.mine = { month: ms.slice(0, 7), ...mine, commission_rate: req.user.commission_rate };
  }

  res.json(out);
}));

module.exports = router;
