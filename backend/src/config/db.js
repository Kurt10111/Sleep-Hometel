const mysql = require('mysql2/promise');
const env = require('./env');

const pool = mysql.createPool({
  ...env.db,
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,      // DATETIME/DATE come back as 'YYYY-MM-DD HH:MM:SS' — no timezone drift
  decimalNumbers: true,   // DECIMAL -> JS number
  namedPlaceholders: false,
});

/**
 * NOW() / CURRENT_TIMESTAMP must be the hotel's clock (payments, receipts, logins), whatever
 * time zone the MySQL server runs in. The Philippines has no daylight saving, so a fixed offset is exact.
 */
function hotelOffset(tz = env.timezone) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
    .formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || 'GMT+08:00';
  const m = name.match(/GMT([+-]\d{2}):?(\d{2})?/);
  return m ? `${m[1]}:${m[2] || '00'}` : '+00:00';
}
const OFFSET = hotelOffset();
pool.on('connection', (conn) => { conn.query(`SET time_zone = '${OFFSET}'`); });

/** Run `fn(conn)` inside a transaction; commits on success, rolls back on any error. */
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { pool, withTransaction, hotelOffset };
