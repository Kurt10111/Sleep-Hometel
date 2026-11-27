const { pool } = require('../config/db');

/** Write an audit entry. Never lets an audit failure break the request. */
async function audit(req, action, entity, entityId, details) {
  try {
    await pool.query(
      'INSERT INTO audit_logs (user_id, action, entity, entity_id, details, ip_address) VALUES (?,?,?,?,?,?)',
      [
        req?.user?.id ?? null,
        action,
        entity,
        entityId != null ? String(entityId) : null,
        details ? JSON.stringify(details) : null,
        req?.ip ?? null,
      ],
    );
  } catch (e) {
    console.warn('audit failed:', e.message);
  }
}

module.exports = { audit };
