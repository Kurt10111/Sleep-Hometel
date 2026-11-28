/**
 * Commissions tab: the owner sets fees and releases them in batches; admin can look.
 * Releasing writes one combined agent_commission expense per agent (services/commissionRelease).
 */
const router = require('express').Router();
const { z } = require('zod');
const { pool } = require('../config/db');
const { ah, parse } = require('../utils/http');
const { authenticate, requirePermission } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { REVENUE_STATUSES } = require('../services/bookingService');
const { releaseCommissions } = require('../services/commissionRelease');
const d = require('../utils/dates');

router.use(authenticate);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? m : d.today().slice(0, 7));
const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const AGENT = 'COALESCE(ag.full_name, b.agent_name)';
const STATE_SQL = {
  not_set: ' AND b.agent_fee IS NULL',
  unpaid: ' AND b.agent_fee IS NOT NULL AND b.commission_released_at IS NULL',
  released: ' AND b.commission_released_at IS NOT NULL',
};

/** GET /api/commissions?month=YYYY-MM&agent=NAME&state=not_set|unpaid|released */
router.get('/', requirePermission('commissions.manage', 'reports.view'), ah(async (req, res) => {
  const month = monthOf(req.query.month);
  const start = `${month}-01`;
  const end = d.addMonths(start, 1);
  const base = `FROM bookings b JOIN rooms r ON r.id = b.room_id LEFT JOIN users ag ON ag.id = b.agent_id
                WHERE b.status IN (?) AND b.check_in >= ? AND b.check_in < ? AND ${AGENT} IS NOT NULL`;
  const params = [REVENUE_STATUSES, start, end];
  const [agents] = await pool.query(`SELECT DISTINCT ${AGENT} AS name ${base} ORDER BY name`, params);

  let where = '';
  const extra = [];
  if (req.query.agent) { where += ` AND ${AGENT} = ?`; extra.push(String(req.query.agent)); }
  where += STATE_SQL[req.query.state] || '';
  const [rows] = await pool.query(
    `SELECT b.id, b.reference, b.guest_name, b.check_in, b.check_out, b.stay_type, b.nights, b.status,
            r.code AS room_code, b.total_amount, b.agent_fee, b.commission_released_at, ${AGENT} AS agent_name
       ${base}${where}
      ORDER BY agent_name, b.check_in`,
    [...params, ...extra],
  );
  const sum = (f) => Math.round(rows.filter(f).reduce((s, b) => s + Number(b.agent_fee || 0), 0) * 100) / 100;
  res.json({
    month, label: monthLabel(month),
    agents: agents.map((a) => a.name),
    rows,
    totals: {
      bookings: rows.length,
      earned: sum(() => true),
      released: sum((b) => b.commission_released_at),
      unpaid: sum((b) => !b.commission_released_at),
    },
  });
}));

const releaseSchema = z.object({
  booking_ids: z.array(z.coerce.number().int().positive()).min(1, 'Choose at least one booking').max(500),
  payment_method: z.enum(['cash', 'gcash', 'bank_transfer', 'card', 'check', 'other']).default('cash'),
  expense_date: z.string().refine(d.isValidDate, 'Choose a valid date').optional(),
});

/** POST /api/commissions/release: owner pays out; one combined expense per agent */
router.post('/release', requirePermission('commissions.manage'), ah(async (req, res) => {
  const b = parse(releaseSchema, req.body);
  const out = await releaseCommissions(b.booking_ids, { method: b.payment_method, date: b.expense_date, userId: req.user.id });
  for (const e of out.expenses) audit(req, 'commission.release', 'expense', e.id, { agent: e.agent, amount: e.amount });
  res.json(out);
}));

module.exports = router;
