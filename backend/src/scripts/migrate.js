/**
 * Fresh install: drops every table, then applies database/schema.sql.
 * Refuses on a database that already has accounts unless FORCE_WIPE=1.
 * For an existing database use `npm run db:upgrade` instead (keeps all data).
 */
const { pool } = require('../config/db');
const { TABLES, applySchema } = require('./schema');

async function main() {
  const [[{ has }]] = await pool.query("SELECT to_regclass('public.users') IS NOT NULL AS has");
  if (has && process.env.FORCE_WIPE !== '1') {
    const [[{ c }]] = await pool.query('SELECT COUNT(*) AS c FROM users');
    if (Number(c) > 0) {
      console.error(`Refusing to wipe this database: it has ${c} account(s) and its bookings would be lost.`);
      console.error('For an existing database use: npm run db:upgrade (keeps all data).');
      console.error('To really erase everything, run again with FORCE_WIPE=1.');
      process.exitCode = 1;
      return;
    }
  }
  await pool.raw.query(`DROP TABLE IF EXISTS ${TABLES.join(', ')} CASCADE`);
  await applySchema(pool.raw);
  console.log('Schema applied (fresh database).');
}

if (require.main === module) {
  main().catch((e) => { console.error('Migration failed:', e.message); process.exitCode = 1; }).finally(() => pool.end());
}

module.exports = { main };
