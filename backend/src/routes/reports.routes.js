const router = require('express').Router();
const { pool } = require('../config/db');
const { ah } = require('../utils/http');
const { authenticate, requirePermission, can } = require('../middleware/auth');
const { salesReport } = require('../services/reportService');
const { REVENUE_STATUSES, ACTIVE_STATUSES } = require('../services/bookingService');
const d = require('../utils/dates');

router.use(authenticate);

/** GET /api/reports/sales?period=daily|weekly|monthly|annual&date=YYYY-MM-DD */
router.get('/sales', requirePermission('reports.view'), ah(async (req, res) => {
  const period = ['daily', 'weekly', 'monthly', 'annual'].includes(req.query.period) ? req.query.period : 'monthly';
  res.json(await salesReport(period, req.query.date));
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
       SUM(status IN ('confirmed','pending') AND check_in >= ? AND check_in < ?) AS arrivals_today,
       SUM(status = 'checked_in' AND check_out >= ? AND check_out < ?) AS departures_today,
       SUM(status = 'checked_in') AS in_house,
       SUM(status = 'pending') AS pending
     FROM bookings WHERE 1=1 ${scope}`,
    [today, tomorrow, today, tomorrow, ...sp],
  );
  const [[rooms]] = await pool.query(
    `SELECT COUNT(*) AS total,
            SUM(status = 'available' AND id NOT IN (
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
