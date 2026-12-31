/**
 * Releasing agent commissions writes Expenses: one combined `agent_commission`
 * expense per agent per release (e.g. "ALEX, 3 bookings, 450"). Un-releasing a
 * booking takes its fee back out of that expense and deletes the expense at 0.
 */
const { withTransaction } = require('../config/db');
const { ApiError } = require('../utils/http');
const d = require('../utils/dates');

const round2 = (n) => Math.round(n * 100) / 100;
const AGENT = 'COALESCE(ag.full_name, b.agent_name)';

/**
 * @param {number[]} ids booking ids; already released or fee-less bookings are skipped
 * @param {{ method?: string, date?: string, userId?: number|null }} opts
 * @returns {Promise<{ released: number, expenses: { id: number, agent: string, amount: number }[] }>}
 */
async function releaseCommissions(ids, { method = 'cash', date, userId = null } = {}) {
  if (!ids.length) return { released: 0, expenses: [] };
  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT b.id, b.reference, b.agent_fee, ${AGENT} AS agent
         FROM bookings b LEFT JOIN users ag ON ag.id = b.agent_id
        WHERE b.id IN (?) AND b.agent_fee IS NOT NULL AND b.commission_released_at IS NULL
          AND ${AGENT} IS NOT NULL
        FOR UPDATE OF b`,
      [ids],
    );
    const byAgent = new Map();
    for (const r of rows) {
      if (!byAgent.has(r.agent)) byAgent.set(r.agent, []);
      byAgent.get(r.agent).push(r);
    }
    const [[cat]] = await conn.query("SELECT id FROM expense_categories WHERE code = 'agent_commission'");
    if (!cat) throw ApiError.unprocessable('The Agent Commission expense category is missing. Run npm run db:upgrade.');
    const when = date || d.today();
    const expenses = [];
    for (const [agent, list] of byAgent) {
      const amount = round2(list.reduce((s, r) => s + Number(r.agent_fee), 0));
      if (amount <= 0) {
        // A zero fee is still "released", just with nothing to pay out.
        await conn.query('UPDATE bookings SET commission_released_at = NOW() WHERE id IN (?)', [list.map((r) => r.id)]);
        continue;
      }
      const notes = `Commission for ${list.length} booking${list.length === 1 ? '' : 's'}: ${list.map((r) => r.reference).join(', ')}`;
      const [ins] = await conn.query(
        `INSERT INTO expenses (category_id, subcategory, expense_date, amount, payment_method, payee, notes, recorded_by)
         VALUES (?, 'Agent commission', ?, ?, ?, ?, ?, ?)`,
        [cat.id, when, amount, method, agent, notes, userId],
      );
      await conn.query('UPDATE bookings SET commission_released_at = NOW(), commission_expense_id = ? WHERE id IN (?)',
        [ins.insertId, list.map((r) => r.id)]);
      expenses.push({ id: ins.insertId, agent, amount });
    }
    return { released: rows.length, expenses };
  });
}

/** Un-release one booking: subtract its fee from the linked expense (delete it at 0). */
async function unreleaseCommission(id) {
  return withTransaction(async (conn) => {
    const [[b]] = await conn.query(
      'SELECT id, agent_fee, commission_expense_id FROM bookings WHERE id = ? FOR UPDATE', [id]);
    if (!b) throw ApiError.notFound('Booking not found');
    await conn.query('UPDATE bookings SET commission_released_at = NULL, commission_expense_id = NULL WHERE id = ?', [id]);
    if (!b.commission_expense_id) return;
    const [[e]] = await conn.query('SELECT amount, notes FROM expenses WHERE id = ? FOR UPDATE', [b.commission_expense_id]);
    if (!e) return;
    const left = round2(Number(e.amount) - Number(b.agent_fee || 0));
    const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM bookings WHERE commission_expense_id = ?', [b.commission_expense_id]);
    if (left <= 0 || n === 0) {
      await conn.query('UPDATE bookings SET commission_expense_id = NULL WHERE commission_expense_id = ?', [b.commission_expense_id]);
      await conn.query('DELETE FROM expenses WHERE id = ?', [b.commission_expense_id]);
    } else {
      const [refs] = await conn.query('SELECT reference FROM bookings WHERE commission_expense_id = ? ORDER BY id', [b.commission_expense_id]);
      const notes = `Commission for ${refs.length} booking${refs.length === 1 ? '' : 's'}: ${refs.map((r) => r.reference).join(', ')}`;
      await conn.query('UPDATE expenses SET amount = ?, notes = ? WHERE id = ?', [left, notes, b.commission_expense_id]);
    }
  });
}

/** True when an expense row was written by a commission release (so Expenses must not edit it). */
async function isCommissionExpense(conn, expenseId) {
  const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM bookings WHERE commission_expense_id = ?', [expenseId]);
  return n > 0;
}

module.exports = { releaseCommissions, unreleaseCommission, isCommissionExpense };
