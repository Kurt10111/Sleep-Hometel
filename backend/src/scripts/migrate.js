/**
 * Applies database/schema.sql (drops and recreates all tables!).
 * Understands the mysql-client `DELIMITER` directive so triggers load correctly.
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../config/env');

function splitSql(sql) {
  const statements = [];
  let delimiter = ';';
  let buf = '';
  for (const raw of sql.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const m = line.trim().match(/^DELIMITER\s+(\S+)/i);
    if (m) { delimiter = m[1]; continue; }
    if (!buf && (line.trim().startsWith('--') || !line.trim())) continue;
    buf += `${raw}\n`;
    if (line.endsWith(delimiter)) {
      statements.push(buf.trimEnd().slice(0, -delimiter.length).trim());
      buf = '';
    }
  }
  if (buf.trim()) statements.push(buf.trim());
  return statements.filter(Boolean);
}

async function main() {
  const file = path.join(__dirname, '..', '..', '..', 'database', 'schema.sql');
  const sql = fs.readFileSync(file, 'utf8').replace(/\bbookease\b/g, env.db.database);
  const conn = await mysql.createConnection({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password });
  // Safety lock: this wipes every table. Refuse on a database that already has accounts unless told explicitly.
  const [[{ n }]] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [env.db.database, 'users']);
  if (Number(n) > 0 && process.env.FORCE_WIPE !== '1') {
    const [[{ c }]] = await conn.query(`SELECT COUNT(*) AS c FROM \`${env.db.database}\`.users`);
    if (Number(c) > 0) {
      await conn.end();
      console.error(`Refusing to wipe "${env.db.database}": it has ${c} account(s) and its bookings would be lost.`);
      console.error('For an existing database use: npm run db:upgrade (keeps all data).');
      console.error('To really erase everything, run again with FORCE_WIPE=1.');
      process.exit(1);
    }
  }
  const statements = splitSql(sql);
  for (const stmt of statements) await conn.query(stmt);
  await conn.end();
  console.log(`Schema applied to "${env.db.database}" (${statements.length} statements).`);
}

if (require.main === module) {
  main().catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });
}

module.exports = { splitSql };
