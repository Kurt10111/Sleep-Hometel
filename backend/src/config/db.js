/**
 * PostgreSQL (Neon) connection with a MySQL-style interface, so the rest of the code keeps
 * writing `pool.query('... WHERE id = ? AND status IN (?)', [id, ['a','b']])` and reading
 * `const [rows] = ...` / `const [r] = ...; r.insertId` exactly as it did with mysql2.
 *
 *  - `?` placeholders become $1, $2 ... (an array expands to a list, an empty array to NULL)
 *  - INSERT gets `RETURNING *` so `insertId` works; UPDATE/DELETE report `affectedRows`
 *  - DATE  -> 'YYYY-MM-DD', TIMESTAMP -> 'YYYY-MM-DD HH:MM:SS' (hotel time), NUMERIC/BIGINT -> number
 *  - JS Date parameters are written as hotel wall-clock time; true/false as 1/0
 *  - Postgres errors get the MySQL codes the app checks (ER_DUP_ENTRY, errno 1644 ...)
 */
const pg = require('pg');
const env = require('./env');

const TZ = env.timezone;

// ---- result types ------------------------------------------------------------------
const num = (v) => (v === null ? null : Number(v));
pg.types.setTypeParser(20, num);                       // BIGINT (COUNT, SUM of ints)
pg.types.setTypeParser(1700, num);                     // NUMERIC / DECIMAL
pg.types.setTypeParser(1082, (v) => v);                // DATE stays 'YYYY-MM-DD'
pg.types.setTypeParser(1114, (v) => v.slice(0, 19));   // TIMESTAMP -> 'YYYY-MM-DD HH:MM:SS'
pg.types.setTypeParser(1184, (v) => hotelClock(new Date(v))); // TIMESTAMPTZ (NOW()) -> hotel time

/** 'YYYY-MM-DD HH:MM:SS' wall-clock time at the hotel for a JS Date. */
function hotelClock(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** "+08:00" style offset of the hotel time zone (kept for callers and tests). */
function hotelOffset(tz = TZ) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
    .formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || 'GMT+08:00';
  const m = name.match(/GMT([+-]\d{2}):?(\d{2})?/);
  return m ? `${m[1]}:${m[2] || '00'}` : '+00:00';
}

// ---- placeholders ------------------------------------------------------------------
function toParam(v) {
  if (v === undefined) return null;
  if (v instanceof Date) return hotelClock(v);
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

/**
 * Turn MySQL `?` placeholders into $n, skipping quoted text and comments.
 * Arrays expand to `$1, $2` (an empty array becomes NULL, so `IN (NULL)` matches nothing).
 */
function translate(sql, params = []) {
  const out = [];
  const values = [];
  let i = 0;
  let p = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "'" || c === '"') {                       // quoted text or identifier
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === c && sql[j + 1] === c) { j += 2; continue; }
        if (sql[j] === c) break;
        j++;
      }
      out.push(sql.slice(i, j + 1)); i = j + 1; continue;
    }
    if (c === '-' && sql[i + 1] === '-') {               // -- comment
      const j = sql.indexOf('\n', i); const end = j === -1 ? sql.length : j;
      out.push(sql.slice(i, end)); i = end; continue;
    }
    if (c === '?') {
      if (p >= params.length) throw new Error(`Missing value for placeholder #${p + 1}`);
      const v = params[p++];
      if (Array.isArray(v) && !Buffer.isBuffer(v)) {
        if (!v.length) out.push('NULL');
        else out.push(v.map((x) => { values.push(toParam(x)); return `$${values.length}`; }).join(', '));
      } else {
        values.push(toParam(v));
        out.push(`$${values.length}`);
      }
      i++; continue;
    }
    out.push(c); i++;
  }
  if (p !== params.length) throw new Error(`Query has ${p} placeholders but ${params.length} values`);
  return { text: out.join(''), values };
}

/** INSERTs without RETURNING get `RETURNING *` so callers can read insertId. */
function withReturning(text) {
  if (!/^\s*INSERT\s/i.test(text) || /\bRETURNING\b/i.test(text)) return text;
  return `${text.replace(/[\s;]+$/, '')} RETURNING *`;
}

// ---- errors ------------------------------------------------------------------------
/** Give Postgres errors the MySQL codes the app already understands. */
function mapError(e) {
  if (!e || !e.code || e.sqlState) return e;
  e.pgCode = e.code;
  e.sqlState = e.code;
  e.sqlMessage = [e.message, e.constraint, e.detail].filter(Boolean).join(' ');
  if (e.code === '23505') e.code = 'ER_DUP_ENTRY';
  else if (e.code === '23503') e.code = /still referenced/.test(e.detail || e.message) ? 'ER_ROW_IS_REFERENCED_2' : 'ER_NO_REFERENCED_ROW_2';
  else if (e.code === '23514') e.code = 'ER_CHECK_CONSTRAINT_VIOLATED';
  else if (/DOUBLE_BOOKING/.test(e.message)) { e.errno = 1644; e.code = 'ER_SIGNAL_EXCEPTION'; }
  return e;
}

/** Run on a pg Pool or PoolClient and shape the result like mysql2. */
/** NOW() as the hotel's wall-clock time, cut to whole seconds: TIMESTAMP(0) would round .5s up into the future. */
const NOW_SQL = "date_trunc('second', LOCALTIMESTAMP)";
const withNow = (sql) => sql.replace(/\bNOW\(\)/gi, NOW_SQL);

async function run(target, sql, params) {
  const { text, values } = translate(withNow(sql), params || []);
  let res;
  try {
    res = await target.query(withReturning(text), values);
  } catch (e) {
    throw mapError(e);
  }
  const results = Array.isArray(res) ? res : [res];      // multi-statement text (no params)
  const last = results[results.length - 1];
  if (['INSERT', 'UPDATE', 'DELETE'].includes(last.command)) {
    const header = { insertId: last.rows?.[0]?.id ?? 0, affectedRows: last.rowCount, rows: last.rows };
    return [header, last.fields];
  }
  return [last.rows || [], last.fields];
}

// ---- pool --------------------------------------------------------------------------
const serverless = Boolean(process.env.VERCEL);
const raw = new pg.Pool({
  connectionString: env.databaseUrl,
  max: serverless ? 3 : 10,
  idleTimeoutMillis: serverless ? 10_000 : 30_000,
  connectionTimeoutMillis: 15_000,
});
// NOW()/LOCALTIMESTAMP follow the database's own time zone, set to the hotel's by the schema
// (ALTER DATABASE ... SET timezone). Poolers like Neon's do not keep per-connection SET, so it lives there.
raw.on('error', (e) => console.error('Database connection error:', e.message));

function wrapClient(client) {
  return {
    query: (sql, params) => run(client, sql, params),
    beginTransaction: async () => { await client.query('BEGIN'); await client.query(`SET LOCAL TIME ZONE '${TZ}'`); },
    commit: () => client.query('COMMIT'),
    rollback: () => client.query('ROLLBACK'),
    release: () => client.release(),
  };
}

/** The database's time zone, so startup can warn when it is not the hotel's. */
async function databaseTimezone() {
  const { rows } = await raw.query('SHOW timezone');
  return rows[0]?.TimeZone || rows[0]?.timezone || '';
}

const pool = {
  query: (sql, params) => run(raw, sql, params),
  getConnection: async () => wrapClient(await raw.connect()),
  end: () => raw.end(),
  raw,
};

/** Run `fn(conn)` inside a transaction; commits on success, rolls back on any error. */
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { databaseTimezone, withNow, pool, withTransaction, hotelOffset, hotelClock, translate, withReturning, mapError };
