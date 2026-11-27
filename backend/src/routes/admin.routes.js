/** System settings and audit log (Superadmin). */
const router = require('express').Router();
const { z } = require('zod');
const { pool } = require('../config/db');
const { ah, parse } = require('../utils/http');
const { authenticate, requirePermission } = require('../middleware/auth');
const { audit } = require('../services/audit');
const { qrSvg, lanAddresses } = require('../services/qr');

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

/** GET /api/admin/qr/network: this computer's Wi-Fi addresses, for building the guest link. */
router.get('/qr/network', requirePermission('dashboard.view'), ah(async (_req, res) => {
  res.json({ addresses: lanAddresses() });
}));

/** GET /api/admin/qr?text=http://...: QR code SVG for a guest link. */
router.get('/qr', requirePermission('dashboard.view'), ah(async (req, res) => {
  const { text } = parse(z.object({
    text: z.string().trim().max(500).regex(/^https?:\/\/\S+$/i, 'Enter a link that starts with http:// or https://'),
  }), req.query);
  res.json({ text, ...qrSvg(text) });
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
