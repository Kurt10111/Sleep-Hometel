/** System settings and audit log (Superadmin). */
const router = require('express').Router();
const { z } = require('zod');
const { pool } = require('../config/db');
const path = require('path');
const { ah, parse, ApiError } = require('../utils/http');
const dp = require('../services/downPayment');
const { imageUpload } = require('../utils/imageUpload');
const { authenticate, requirePermission } = require('../middleware/auth');
const { audit } = require('../services/audit');

router.use(authenticate);

router.get('/settings', requirePermission('settings.manage'), ah(async (_req, res) => {
  const [rows] = await pool.query('SELECT setting_key, setting_value, updated_at FROM settings ORDER BY setting_key');
  res.json(Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value])));
}));

router.put('/settings', requirePermission('settings.manage'), ah(async (req, res) => {
  const body = parse(z.record(z.string().regex(/^[a-z_]{2,64}$/), z.string().max(2000)), req.body);
  for (const [k, v] of Object.entries(body)) {
    await pool.query(
      'INSERT INTO settings (setting_key, setting_value, updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)',
      [k, v, req.user.id],
    );
  }
  audit(req, 'settings.update', 'settings', null, body);
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------------------
 * Payment methods for the online down payment (Superadmin): details, QR code, on/off
 * ------------------------------------------------------------------------- */
dp.ensureDirs();
const qrUpload = imageUpload(dp.QR_DIR);
const qrPath = (file) => `/uploads/payment/${file}`;

async function loadMethod(id) {
  const [[m]] = await pool.query('SELECT * FROM payment_methods WHERE id = ?', [id]);
  if (!m) throw ApiError.notFound('Payment method not found');
  return m;
}
const dropOldQr = (m) => { if (m.qr_image) dp.removeFile(path.join(dp.QR_DIR, path.basename(m.qr_image))); };

router.get('/payment-methods', requirePermission('settings.manage'), ah(async (_req, res) => {
  res.json(await dp.listMethods());
}));

router.patch('/payment-methods/:id', requirePermission('settings.manage'), ah(async (req, res) => {
  const body = parse(z.object({
    label: z.string().trim().min(2).max(60).optional(),
    account_name: z.string().trim().max(120).optional().nullable(),
    account_number: z.string().trim().max(60).optional().nullable(),
    bank_name: z.string().trim().max(80).optional().nullable(),
    is_active: z.boolean().optional(),
  }), req.body);
  const m = { ...(await loadMethod(req.params.id)), ...body };
  if (m.is_active && (!m.account_name || !m.account_number)) {
    throw ApiError.unprocessable('Add the account name and number before switching this method on.');
  }
  const keys = Object.keys(body);
  if (keys.length) {
    await pool.query(`UPDATE payment_methods SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      [...keys.map((k) => (k === 'is_active' ? (body[k] ? 1 : 0) : body[k] || null)), req.params.id]);
  }
  audit(req, 'payment_method.update', 'payment_method', req.params.id, body);
  res.json((await dp.listMethods()).find((x) => x.id === Number(req.params.id)));
}));

router.post('/payment-methods/:id/qr', requirePermission('settings.manage'), qrUpload.single('qr'), ah(async (req, res) => {
  if (!req.file) throw ApiError.unprocessable('Upload the QR code as a JPG, PNG or WebP image.');
  let m;
  try { m = await loadMethod(req.params.id); } catch (e) { dp.removeFile(req.file.path); throw e; }
  await pool.query('UPDATE payment_methods SET qr_image = ? WHERE id = ?', [qrPath(req.file.filename), m.id]);
  dropOldQr(m);
  audit(req, 'payment_method.qr', 'payment_method', m.id);
  res.json((await dp.listMethods()).find((x) => x.id === m.id));
}));

router.delete('/payment-methods/:id/qr', requirePermission('settings.manage'), ah(async (req, res) => {
  const m = await loadMethod(req.params.id);
  await pool.query('UPDATE payment_methods SET qr_image = NULL WHERE id = ?', [m.id]);
  dropOldQr(m);
  audit(req, 'payment_method.qr_removed', 'payment_method', m.id);
  res.json({ ok: true });
}));

/** GET /api/admin/audit-logs?q=&entity=&user_id=&page= */
router.get('/audit-logs', requirePermission('audit.view'), ah(async (req, res) => {
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = 50;
  const where = [];
  const params = [];
  if (req.query.entity) { where.push('a.entity = ?'); params.push(req.query.entity); }
  if (req.query.user_id) { where.push('a.user_id = ?'); params.push(req.query.user_id); }
  if (req.query.q) { where.push('(a.action LIKE ? OR a.entity_id = ?)'); params.push(`%${req.query.q}%`, req.query.q); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM audit_logs a ${w}`, params);
  const [rows] = await pool.query(
    `SELECT a.*, u.full_name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
      ${w} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit],
  );
  res.json({ data: rows, page, limit, total });
}));

module.exports = router;
