const router = require('express').Router();
const { z } = require('zod');
const { pool } = require('../config/db');
const { ah, parse, ApiError } = require('../utils/http');
const { authenticate, requirePermission } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { isValidDate, addMonths } = require('../utils/dates');
const { CATEGORY_CODES, assertCategoryAllowed } = require('../services/expenseRules');
const { isCommissionExpense } = require('../services/commissionRelease');

const LINKED = 'This expense comes from released commissions. Un-release them in Commissions.';

/** `month=YYYY-MM` is shorthand for from = 1st, to = last day of that month. */
function applyMonth(query) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(query.month || '')) return query;
  const start = `${query.month}-01`;
  const last = new Date(`${addMonths(start, 1)}T00:00:00Z`);
  last.setUTCDate(0);
  return { ...query, from: start, to: last.toISOString().slice(0, 10) };
}

const codeOf = async (id) => {
  const [[row]] = await pool.query(
    'SELECT c.code FROM expenses e JOIN expense_categories c ON c.id = e.category_id WHERE e.id = ?', [id]);
  if (!row) throw ApiError.notFound('Expense not found');
  return row.code;
};

router.use(authenticate, requirePermission('expenses.view'));

router.get('/categories', ah(async (_req, res) => {
  const [rows] = await pool.query('SELECT * FROM expense_categories ORDER BY id');
  res.json(rows);
}));

function buildFilters(query) {
  const where = [];
  const params = [];
  if (query.category) { where.push('c.code = ?'); params.push(query.category); }
  if (query.room_id) { where.push('e.room_id = ?'); params.push(query.room_id); }
  if (query.method) { where.push('e.payment_method = ?'); params.push(query.method); }
  if (isValidDate(query.from)) { where.push('e.expense_date >= ?'); params.push(query.from); }
  if (isValidDate(query.to)) { where.push('e.expense_date <= ?'); params.push(query.to); }
  if (query.q) {
    where.push('(e.notes ILIKE ? OR e.payee ILIKE ? OR e.receipt_ref ILIKE ? OR e.subcategory ILIKE ?)');
    params.push(`%${query.q}%`, `%${query.q}%`, `%${query.q}%`, `%${query.q}%`);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

/** GET /api/expenses?category=&from=&to=&q=&room_id=&page=&limit= */
router.get('/', ah(async (req, res) => {
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 200);
  const f = buildFilters(applyMonth(req.query));
  const base = `FROM expenses e JOIN expense_categories c ON c.id = e.category_id ${f.sql}`;
  const [[agg]] = await pool.query(`SELECT COUNT(*) AS total, COALESCE(SUM(e.amount),0) AS sum ${base}`, f.params);
  const [rows] = await pool.query(
    `SELECT e.*, EXISTS(SELECT 1 FROM bookings bk WHERE bk.commission_expense_id = e.id) AS from_commission, c.code AS category_code, c.name AS category_name, r.code AS room_code, u.full_name AS recorded_by_name
       FROM expenses e
       JOIN expense_categories c ON c.id = e.category_id
       LEFT JOIN rooms r ON r.id = e.room_id
       LEFT JOIN users u ON u.id = e.recorded_by
      ${f.sql}
      ORDER BY e.expense_date DESC, e.id DESC
      LIMIT ? OFFSET ?`,
    [...f.params, limit, (page - 1) * limit],
  );
  res.json({ data: rows, page, limit, total: agg.total, sum: agg.sum });
}));

/** GET /api/expenses/summary?from=&to=  -> totals by category and by month */
router.get('/summary', ah(async (req, res) => {
  const q = applyMonth(req.query);
  const f = buildFilters({ from: q.from, to: q.to });
  const [byCategory] = await pool.query(
    `SELECT c.code, c.name, COALESCE(SUM(e.amount),0) AS total, COUNT(e.id) AS entries
       FROM expense_categories c
       LEFT JOIN expenses e ON e.category_id = c.id ${f.sql ? f.sql.replace('WHERE', 'AND') : ''}
      GROUP BY c.id ORDER BY c.id`,
    f.params,
  );
  const [byMonth] = await pool.query(
    `SELECT to_char(e.expense_date, 'YYYY-MM') AS month, c.code, SUM(e.amount) AS total
       FROM expenses e JOIN expense_categories c ON c.id = e.category_id ${f.sql}
      GROUP BY month, c.code ORDER BY month`,
    f.params,
  );
  res.json({ byCategory, byMonth, total: byCategory.reduce((s, r) => s + Number(r.total), 0) });
}));

const expenseSchema = z.object({
  category: z.enum(CATEGORY_CODES),
  subcategory: z.string().trim().max(80).optional().nullable(),
  expense_date: z.string().refine(isValidDate, 'Use YYYY-MM-DD'),
  amount: z.coerce.number().positive().max(99999999),
  payment_method: z.enum(['cash', 'gcash', 'bank_transfer', 'card', 'check', 'other']).default('cash'),
  payee: z.string().trim().max(120).optional().nullable(),
  receipt_ref: z.string().trim().max(120).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  room_id: z.coerce.number().int().positive().optional().nullable(),
});

const categoryId = async (code) => {
  const [[c]] = await pool.query('SELECT id FROM expense_categories WHERE code = ?', [code]);
  if (!c) throw ApiError.unprocessable('Unknown category');
  return c.id;
};

router.post('/', requirePermission('expenses.manage'), ah(async (req, res) => {
  const b = parse(expenseSchema, req.body);
  assertCategoryAllowed(req.user, b.category);
  const [r] = await pool.query(
    `INSERT INTO expenses (category_id, subcategory, expense_date, amount, payment_method, payee, receipt_ref, notes, room_id, recorded_by)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [await categoryId(b.category), b.subcategory || null, b.expense_date, b.amount, b.payment_method,
      b.payee || null, b.receipt_ref || null, b.notes || null, b.room_id || null, req.user.id],
  );
  audit(req, 'expense.create', 'expense', r.insertId, { amount: b.amount, category: b.category });
  res.status(201).json({ id: r.insertId });
}));

router.patch('/:id', requirePermission('expenses.manage'), ah(async (req, res) => {
  const b = parse(expenseSchema.partial(), req.body);
  assertCategoryAllowed(req.user, await codeOf(req.params.id));
  if (b.category) assertCategoryAllowed(req.user, b.category);
  if (await isCommissionExpense(pool, req.params.id)) throw ApiError.conflict(LINKED);
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(b)) {
    if (v === undefined) continue;
    if (k === 'category') { sets.push('category_id = ?'); params.push(await categoryId(v)); continue; }
    sets.push(`${k} = ?`); params.push(v === '' ? null : v);
  }
  if (!sets.length) return res.json({ ok: true });
  const [r] = await pool.query(`UPDATE expenses SET ${sets.join(', ')} WHERE id = ?`, [...params, req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('Expense not found');
  audit(req, 'expense.update', 'expense', req.params.id, b);
  res.json({ ok: true });
}));

router.delete('/:id', requirePermission('expenses.manage'), ah(async (req, res) => {
  const [[row]] = await pool.query('SELECT amount, expense_date FROM expenses WHERE id = ?', [req.params.id]);
  if (!row) throw ApiError.notFound('Expense not found');
  assertCategoryAllowed(req.user, await codeOf(req.params.id));
  if (await isCommissionExpense(pool, req.params.id)) throw ApiError.conflict(LINKED);
  await pool.query('DELETE FROM expenses WHERE id = ?', [req.params.id]);
  audit(req, 'expense.delete', 'expense', req.params.id, row);
  res.json({ ok: true });
}));

module.exports = router;
