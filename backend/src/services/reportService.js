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
    `SELECT MIN(b.agent_id) AS agent_id, COALESCE(u.full_name, b.agent_name, 'Direct / Walk-in') AS agent_name,
            COUNT(*) AS bookings, SUM(b.nights) AS nights, SUM(b.total_amount) AS gross,
            COALESCE(SUM(b.agent_fee),0) AS commission,
            COALESCE(SUM(CASE WHEN b.commission_released_at IS NOT NULL THEN b.agent_fee END),0) AS released
       FROM bookings b LEFT JOIN users u ON u.id = b.agent_id
      WHERE b.status IN (?) AND b.check_in >= ? AND b.check_in < ?
      GROUP BY COALESCE(u.full_name, b.agent_name, 'Direct / Walk-in')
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

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/**
 * The Sleep Hometel spreadsheet's summary block. Pure arithmetic so it can be tested
 * against the sheet: Total Sales = Total Cash Collected + Balance Receivable.
 */
function sheetSummary({ sales, downpayment, walkin, expenses, deposits, target, agentFees, agentIncentive }) {
  const collected = r2(downpayment + walkin);
  const lessExpenses = r2(collected - expenses);
  return {
    total_sales: r2(sales),
    downpayment: r2(downpayment),
    walkin: r2(walkin),
    total_cash_collected: collected,
    balance_receivable: r2(sales - collected),
    cash_less_expenses: lessExpenses,
    cash_in_bank: r2(deposits),
    cash_on_hand: r2(lessExpenses - deposits),
    target_sales: r2(target),
    target_pct: target > 0 ? sales / target : 0,
    agent_fees_set: r2(agentFees),
    agent_incentive_expense: r2(agentIncentive),
  };
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Sheet summary for one month (bookings by check-in date, payments tied to those bookings). */
async function monthSummary(month) {
  const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(month || '') ? month : d.today().slice(0, 7);
  const start = `${m}-01`;
  const end = d.addMonths(start, 1);
  const [[sales]] = await pool.query(
    `SELECT COALESCE(SUM(b.total_amount),0) AS sales, COALESCE(SUM(b.agent_fee),0) AS agent_fees,
            COALESCE(SUM(pm.downpayment),0) AS downpayment, COALESCE(SUM(pm.walkin),0) AS walkin
       FROM bookings b
       LEFT JOIN (SELECT booking_id,
                         SUM(CASE WHEN kind = 'down_payment' THEN amount ELSE 0 END) AS downpayment,
                         SUM(CASE WHEN kind <> 'down_payment' THEN amount ELSE 0 END) AS walkin
                    FROM payments GROUP BY booking_id) pm ON pm.booking_id = b.id
      WHERE b.status IN (?) AND b.check_in >= ? AND b.check_in < ?`,
    [REVENUE_STATUSES, start, end],
  );
  const [[exp]] = await pool.query(
    `SELECT COALESCE(SUM(e.amount),0) AS total,
            COALESCE(SUM(CASE WHEN c.code = 'agent_commission' THEN e.amount END),0) AS incentive
       FROM expenses e JOIN expense_categories c ON c.id = e.category_id
      WHERE e.expense_date >= ? AND e.expense_date < ?`, [start, end]);
  const [[dep]] = await pool.query(
    'SELECT COALESCE(SUM(amount),0) AS total FROM bank_deposits WHERE deposit_date >= ? AND deposit_date < ?', [start, end]);
  const [[target]] = await pool.query("SELECT setting_value AS v FROM settings WHERE setting_key = 'monthly_target_sales'");
  return {
    month: m,
    label: `${SHORT_MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`,
    ...sheetSummary({
      sales: Number(sales.sales), downpayment: Number(sales.downpayment), walkin: Number(sales.walkin),
      expenses: Number(exp.total), deposits: Number(dep.total), target: Number(target?.v || 0),
      agentFees: Number(sales.agent_fees), agentIncentive: Number(exp.incentive),
    }),
  };
}

module.exports = { periodWindow, salesReport, sheetSummary, monthSummary };
