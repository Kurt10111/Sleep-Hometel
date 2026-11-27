/**
 * Sales & profit reporting.
 *
 * Revenue recognition: a booking counts as Gross Sales on its check-in date when its
 * status is confirmed / checked_in / checked_out. Cash actually collected (payments
 * ledger) is reported separately so the owner can see receivables.
 */
const { pool } = require('../config/db');
const { REVENUE_STATUSES } = require('./bookingService');
const d = require('../utils/dates');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mLabel = (date) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(2, 4)}`;
const dLabel = (date) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`;

/**
 * For a period type and anchor date return:
 *  - range: the selected period [start, end)
 *  - buckets: the trend series to chart, each [start, end)
 */
function periodWindow(period, anchor) {
  const a = d.isValidDate(anchor) ? anchor : d.today();
  switch (period) {
    case 'daily': {
      const buckets = Array.from({ length: 14 }, (_, i) => {
        const s = d.addDays(a, i - 13);
        return { start: s, end: d.addDays(s, 1), label: dLabel(s) };
      });
      return { range: { start: a, end: d.addDays(a, 1), label: dLabel(a) }, buckets };
    }
    case 'weekly': {
      const ws = d.startOfWeek(a);
      const buckets = Array.from({ length: 12 }, (_, i) => {
        const s = d.addDays(ws, (i - 11) * 7);
        return { start: s, end: d.addDays(s, 7), label: `Wk ${dLabel(s)}` };
      });
      return { range: { start: ws, end: d.addDays(ws, 7), label: `Week of ${dLabel(ws)}` }, buckets };
    }
    case 'annual': {
      const ys = d.startOfYear(a);
      const buckets = Array.from({ length: 12 }, (_, i) => {
        const s = d.addMonths(ys, i);
        return { start: s, end: d.addMonths(s, 1), label: MONTHS[i] };
      });
      return { range: { start: ys, end: d.addMonths(ys, 12), label: ys.slice(0, 4) }, buckets };
    }
    case 'monthly':
    default: {
      const ms = d.startOfMonth(a);
      const buckets = Array.from({ length: 12 }, (_, i) => {
        const s = d.addMonths(ms, i - 11);
        return { start: s, end: d.addMonths(s, 1), label: mLabel(s) };
      });
      return { range: { start: ms, end: d.addMonths(ms, 1), label: mLabel(ms) }, buckets };
    }
  }
}

const sumWhere = (rows, start, end, field = 'total') =>
  rows.filter((r) => r.day >= start && r.day < end).reduce((s, r) => s + Number(r[field]), 0);

async function salesReport(period = 'monthly', anchor) {
  const { range, buckets } = periodWindow(period, anchor);
  const winStart = buckets[0].start < range.start ? buckets[0].start : range.start;
  const winEnd = buckets[buckets.length - 1].end > range.end ? buckets[buckets.length - 1].end : range.end;

  const [salesByDay] = await pool.query(
    `SELECT DATE_FORMAT(check_in, '%Y-%m-%d') AS day, SUM(total_amount) AS total, COUNT(*) AS bookings, SUM(nights) AS nights
       FROM bookings
      WHERE status IN (?) AND check_in >= ? AND check_in < ?
      GROUP BY day`,
    [REVENUE_STATUSES, winStart, winEnd],
  );
  const [expByDay] = await pool.query(
    `SELECT DATE_FORMAT(expense_date, '%Y-%m-%d') AS day, SUM(amount) AS total
       FROM expenses WHERE expense_date >= ? AND expense_date < ? GROUP BY day`,
    [winStart, winEnd],
  );

  const trend = buckets.map((b) => {
    const gross = sumWhere(salesByDay, b.start, b.end);
    const expenses = sumWhere(expByDay, b.start, b.end);
    return { label: b.label, start: b.start, gross, expenses, net: gross - expenses };
  });

  const p = [range.start, range.end];
  const [[collected]] = await pool.query(
    'SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE paid_at >= ? AND paid_at < ?', p);
  const [byCategory] = await pool.query(
    `SELECT c.code, c.name, COALESCE(SUM(e.amount),0) AS total
       FROM expense_categories c
       LEFT JOIN expenses e ON e.category_id = c.id AND e.expense_date >= ? AND e.expense_date < ?
      GROUP BY c.id ORDER BY c.id`, p);
  const [byAgent] = await pool.query(
    `SELECT b.agent_id, COALESCE(u.full_name, 'Direct / Walk-in') AS agent_name, COALESCE(u.commission_rate,0) AS commission_rate,
            COUNT(*) AS bookings, SUM(b.nights) AS nights, SUM(b.total_amount) AS gross,
            ROUND(SUM(b.total_amount) * COALESCE(u.commission_rate,0) / 100, 2) AS commission
       FROM bookings b LEFT JOIN users u ON u.id = b.agent_id
      WHERE b.status IN (?) AND b.check_in >= ? AND b.check_in < ?
      GROUP BY b.agent_id, u.full_name, u.commission_rate
      ORDER BY gross DESC`, [REVENUE_STATUSES, ...p]);
  const [byRoom] = await pool.query(
    `SELECT r.code, r.name, COUNT(b.id) AS bookings, COALESCE(SUM(b.total_amount),0) AS gross
       FROM rooms r
       LEFT JOIN bookings b ON b.room_id = r.id AND b.status IN (?) AND b.check_in >= ? AND b.check_in < ?
      GROUP BY r.id ORDER BY gross DESC`, [REVENUE_STATUSES, ...p]);
  const [byStatus] = await pool.query(
    `SELECT status, COUNT(*) AS count FROM bookings WHERE check_in >= ? AND check_in < ? GROUP BY status`, p);

  const gross = sumWhere(salesByDay, range.start, range.end);
  const bookings = sumWhere(salesByDay, range.start, range.end, 'bookings');
  const expenses = byCategory.reduce((s, r) => s + Number(r.total), 0);
  const commissions = byAgent.reduce((s, r) => s + Number(r.commission), 0);

  return {
    period,
    range,
    totals: {
      gross,
      expenses,
      net: gross - expenses,
      margin: gross ? (gross - expenses) / gross : 0,
      collected: Number(collected.total),
      bookings,
      commissions,
    },
    trend,
    byCategory,
    byAgent,
    byRoom,
    byStatus,
  };
}

module.exports = { periodWindow, salesReport };
