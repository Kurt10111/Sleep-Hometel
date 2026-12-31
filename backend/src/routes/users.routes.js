const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { pool } = require('../config/db');
const { ah, parse, ApiError } = require('../utils/http');
const { authenticate, requirePermission, requireRole } = require('../middleware/auth');
const { audit } = require('../services/audit');

router.use(authenticate);

const roleIdByName = async (name) => {
  const [[r]] = await pool.query('SELECT id FROM roles WHERE name = ?', [name]);
  if (!r) throw ApiError.unprocessable(`Unknown role "${name}"`);
  return r.id;
};

/**
 * Owners manage staff accounts, but superadmin accounts stay out of their reach:
 * only a superadmin may edit, reset, deactivate or create a superadmin.
 */
async function guardTarget(req, id) {
  const [[t]] = await pool.query('SELECT r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [id]);
  if (!t) throw ApiError.notFound('User not found');
  if (t.role === 'superadmin' && req.user.role !== 'superadmin') throw ApiError.forbidden('Only a superadmin can change a superadmin account.');
  return t;
}
const guardRole = (req, role) => {
  if (role === 'superadmin' && req.user.role !== 'superadmin') throw ApiError.forbidden('Only a superadmin can give the superadmin role.');
};

/** Agents list for booking forms (any staff who can see all bookings) */
router.get('/agents', requirePermission('bookings.view_all'), ah(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.commission_rate FROM users u JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'agent' AND u.is_active = 1 ORDER BY u.full_name`,
  );
  res.json(rows);
}));

/** Roles + permission matrix (Superadmin) */
router.get('/roles', requirePermission('users.manage', 'users.view'), ah(async (_req, res) => {
  const [rows] = await pool.query('SELECT id, name, label, permissions FROM roles ORDER BY id');
  res.json(rows.map((r) => ({ ...r, permissions: typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions })));
}));

router.put('/roles/:id/permissions', requireRole('superadmin'), ah(async (req, res) => {
  const { permissions } = parse(z.object({ permissions: z.array(z.string().min(1)).max(100) }), req.body);
  const [[role]] = await pool.query('SELECT name FROM roles WHERE id = ?', [req.params.id]);
  if (!role) throw ApiError.notFound('Role not found');
  if (role.name === 'superadmin') throw ApiError.conflict('Superadmin permissions are fixed.');
  await pool.query('UPDATE roles SET permissions = ? WHERE id = ?', [JSON.stringify([...new Set(permissions)]), req.params.id]);
  audit(req, 'role.permissions', 'role', req.params.id, { permissions });
  res.json({ ok: true });
}));

/** List users (Superadmin manages; Owner can view to oversee staff) */
router.get('/', requirePermission('users.manage', 'users.view'), ah(async (req, res) => {
  const { q, role, status } = req.query;
  const where = [];
  const params = [];
  if (q) { where.push('(u.full_name ILIKE ? OR u.email ILIKE ? OR u.username ILIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (role) { where.push('r.name = ?'); params.push(role); }
  if (status === 'active') where.push('u.is_active = 1');
  if (status === 'inactive') where.push('u.is_active = 0');
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.email, u.phone, u.is_active, u.commission_rate, u.last_login_at, u.created_at,
            r.name AS role, r.label AS role_label,
            (SELECT COUNT(*) FROM bookings b WHERE b.booked_by_user_id = u.id) AS bookings_created
       FROM users u JOIN roles r ON r.id = u.role_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY r.id, u.full_name`,
    params,
  );
  res.json(rows);
}));

const userSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,60}$/, '3-60 letters, numbers, . _ -'),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().max(40).optional().nullable(),
  role: z.enum(['superadmin', 'owner', 'admin', 'agent']),
  commission_rate: z.coerce.number().min(0).max(100).optional(),
  password: z.string().min(8, 'Use at least 8 characters'),
});

router.post('/', requirePermission('users.manage'), ah(async (req, res) => {
  const body = parse(userSchema, req.body);
  guardRole(req, body.role);
  const [r] = await pool.query(
    `INSERT INTO users (role_id, full_name, username, email, phone, password_hash, commission_rate, created_by)
     VALUES (?,?,?,?,?,?,?,?)`,
    [await roleIdByName(body.role), body.full_name, body.username, body.email, body.phone || null,
      await bcrypt.hash(body.password, 10), body.commission_rate || 0, req.user.id],
  );
  audit(req, 'user.create', 'user', r.insertId, { username: body.username, role: body.role });
  res.status(201).json({ id: r.insertId });
}));

router.patch('/:id', requirePermission('users.manage'), ah(async (req, res) => {
  const body = parse(userSchema.omit({ password: true }).partial(), req.body);
  const id = Number(req.params.id);
  await guardTarget(req, id);
  guardRole(req, body.role);
  const sets = [];
  const params = [];
  for (const k of ['full_name', 'username', 'email', 'phone', 'commission_rate']) {
    if (body[k] !== undefined) { sets.push(`${k} = ?`); params.push(body[k]); }
  }
  if (body.role) {
    if (id === req.user.id && body.role !== req.user.role) throw ApiError.conflict('You cannot change your own role.');
    sets.push('role_id = ?'); params.push(await roleIdByName(body.role));
  }
  if (!sets.length) return res.json({ ok: true });
  params.push(id);
  const [r] = await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  if (!r.affectedRows) throw ApiError.notFound('User not found');
  audit(req, 'user.update', 'user', id, body);
  res.json({ ok: true });
}));

router.patch('/:id/status', requirePermission('users.manage'), ah(async (req, res) => {
  const { is_active } = parse(z.object({ is_active: z.boolean() }), req.body);
  const id = Number(req.params.id);
  if (id === req.user.id) throw ApiError.conflict('You cannot deactivate your own account.');
  await guardTarget(req, id);
  const [r] = await pool.query('UPDATE users SET is_active = ? WHERE id = ?', [is_active ? 1 : 0, id]);
  if (!r.affectedRows) throw ApiError.notFound('User not found');
  audit(req, is_active ? 'user.activate' : 'user.deactivate', 'user', id);
  res.json({ ok: true });
}));

router.post('/:id/reset-password', requirePermission('users.manage'), ah(async (req, res) => {
  const { password } = parse(z.object({ password: z.string().min(8, 'Use at least 8 characters') }), req.body);
  await guardTarget(req, req.params.id);
  const [r] = await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 10), req.params.id]);
  if (!r.affectedRows) throw ApiError.notFound('User not found');
  audit(req, 'user.reset_password', 'user', req.params.id);
  res.json({ ok: true });
}));

module.exports = router;
