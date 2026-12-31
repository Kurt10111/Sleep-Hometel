/**
 * Non-destructive upgrade (keeps all data):   npm run db:upgrade
 * database/schema.sql only creates what is missing (IF NOT EXISTS / ON CONFLICT DO NOTHING),
 * so applying it again adds new tables, indexes, triggers and default settings and changes nothing else.
 * Later column additions go at the end of schema.sql as `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.
 */
const { pool } = require('../config/db');
const { applySchema } = require('./schema');

async function main() {
  await applySchema(pool.raw);
  const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = 'public'");
  console.log(`Upgrade finished (${n} tables).`);
}

if (require.main === module) {
  main().catch((e) => { console.error('Upgrade failed:', e.message); process.exitCode = 1; }).finally(() => pool.end());
}

module.exports = { main };
