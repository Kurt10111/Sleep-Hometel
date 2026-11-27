const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { pool } = require('../config/db');
const { ApiError } = require('../utils/http');

function signToken(user, remember = false) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, {
    expiresIn: remember ? env.jwtRememberExpires : env.jwtExpires,
  });
}

/** Load the user fresh on every request so deactivation / permission edits take effect immediately. */
async function loadUser(id) {
  const [rows] = await pool.query(
    `SELECT u.id, u.full_name, u.username, u.email, u.phone, u.is_active, u.commission_rate,
            r.name AS role, r.label AS role_label, r.permissions
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.id = ?`,
    [id],
  );
  const u = rows[0];
  if (!u) return null;
  u.permissions = typeof u.permissions === 'string' ? JSON.parse(u.permissions) : u.permissions;
  return u;
}

function readToken(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

/** Require a valid JWT for an active user. */
async function authenticate(req, _res, next) {
  try {
    const token = readToken(req);
    if (!token) throw ApiError.unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch {
      throw ApiError.unauthorized('Session expired, please sign in again');
    }
    const user = await loadUser(payload.sub);
    if (!user || !user.is_active) throw ApiError.unauthorized('Account is inactive');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

const can = (user, perm) => !!user && (user.permissions.includes('*') || user.permissions.includes(perm));
const canAny = (user, perms) => perms.some((p) => can(user, p));

/** Allow the request if the user holds ANY of the listed permissions. */
const requirePermission = (...perms) => (req, _res, next) =>
  canAny(req.user, perms) ? next() : next(ApiError.forbidden());

/** Allow the request only for the listed role names. */
const requireRole = (...roles) => (req, _res, next) =>
  roles.includes(req.user?.role) ? next() : next(ApiError.forbidden());

module.exports = { signToken, loadUser, authenticate, can, canAny, requirePermission, requireRole };
