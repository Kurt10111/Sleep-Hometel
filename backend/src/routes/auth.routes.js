const router = require('express').Router();
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { pool } = require('../config/db');
const { ah, parse, ApiError } = require('../utils/http');
const { signToken, loadUser, authenticate } = require('../middleware/auth');
const { audit } = require('../services/audit');

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

const publicUser = (u) => ({
  id: u.id,
  full_name: u.full_name,
  username: u.username,
  email: u.email,
  phone: u.phone,
  role: u.role,
  role_label: u.role_label,
  permissions: u.permissions,
});

/** POST /api/auth/login  { identifier: email or username, password, remember } */
router.post('/login', loginLimiter, ah(async (req, res) => {
  const body = parse(
    z.object({ identifier: z.string().trim().min(1), password: z.string().min(1), remember: z.boolean().optional() }),
    req.body,
  );
  const [[row]] = await pool.query(
    'SELECT id, password_hash, is_active FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?) LIMIT 1',
    [body.identifier.toLowerCase(), body.identifier.toLowerCase()],
  );
  // Same message for unknown user and wrong password, so accounts can't be enumerated
  if (!row || !(await bcrypt.compare(body.password, row.password_hash))) {
    throw ApiError.unauthorized('Incorrect email/username or password');
  }
  if (!row.is_active) throw ApiError.forbidden('This account has been deactivated. Contact your administrator.');

  await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [row.id]);
  const user = await loadUser(row.id);
  req.user = user;
  audit(req, 'auth.login', 'user', user.id);
  res.json({ token: signToken(user, body.remember), user: publicUser(user) });
}));

router.get('/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/change-password', authenticate, ah(async (req, res) => {
  const body = parse(
    z.object({ current_password: z.string().min(1), new_password: z.string().min(8, 'Use at least 8 characters') }),
    req.body,
  );
  const [[row]] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!(await bcrypt.compare(body.current_password, row.password_hash))) {
    throw ApiError.unprocessable('Current password is incorrect');
  }
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(body.new_password, 10), req.user.id]);
  audit(req, 'auth.change_password', 'user', req.user.id);
  res.json({ ok: true });
}));

module.exports = router;
