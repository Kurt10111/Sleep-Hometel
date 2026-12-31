/**
 * One-time move of the hotel's data from the old MySQL database into PostgreSQL (Neon).
 *
 *   MYSQL_URL=mysql://root:pass@127.0.0.1:3318/bookease \
 *   DATABASE_URL=postgresql://...neon.tech/neondb?sslmode=require \
 *   npm run db:copy-from-mysql
 *
 * - Creates the tables in PostgreSQL if needed, then copies every row, keeping the same ids.
 * - Uploaded images on disk (QR codes, room photos, receipts) are stored in the database
 *   (stored_files) and their links are rewritten; bundled posters (/uploads/sleephometel) stay as they are.
 * - Refuses to run when the PostgreSQL database already has users, unless FORCE_WIPE=1 (wipes it first).
 * - Read-only on the MySQL side.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');
const { pool } = require('../config/db');
const { TABLES, applySchema } = require('./schema');

const PARENTS_FIRST = [...TABLES].reverse();
/** Links that point back at a table copied later (or itself): copied as NULL, then filled in at the end. */
const LATE = { users: ['created_by'], inquiries: ['booking_id'], bookings: ['commission_expense_id'] };
const UPLOADS = path.join(__dirname, '..', '..', 'uploads');
const PROOFS = path.join(__dirname, '..', '..', 'private', 'proofs');
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const BATCH = 200;

const q = (id) => `"${id.replace(/"/g, '""')}"`;
const fileStats = { stored: 0, missing: [] };

/** Store a file from disk in stored_files; returns its id, or null when the file is not there. */
async function storeFromDisk(client, kind, file) {
  const ext = path.extname(file).toLowerCase();
  if (!MIME[ext] || !fs.existsSync(file)) { fileStats.missing.push(file); return null; }
  const data = fs.readFileSync(file);
  const id = `${crypto.randomUUID().replace(/-/g, '')}${ext === '.jpeg' ? '.jpg' : ext}`;
  await client.query('INSERT INTO stored_files (id, kind, mime, size, data) VALUES ($1,$2,$3,$4,$5)', [id, kind, MIME[ext], data.length, data]);
  fileStats.stored++;
  return id;
}

/** /uploads/<name> or /uploads/payment/<name> on disk -> /uploads/f/<id>. Other links are kept. */
async function moveUrl(client, kind, url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/') || url.startsWith('/uploads/sleephometel/') || url.startsWith('/uploads/f/')) return url;
  const rel = url.slice('/uploads/'.length).split('/').map((p) => path.basename(p));
  const id = await storeFromDisk(client, kind, path.join(UPLOADS, ...rel));
  return id ? `/uploads/f/${id}` : url;
}

async function fixFiles(client, table, row) {
  if (table === 'room_images') row.url = await moveUrl(client, 'room', row.url);
  if (table === 'payment_methods' && row.qr_image) row.qr_image = await moveUrl(client, 'qr', row.qr_image);
  if (table === 'payment_proofs' && row.image_file) {
    row.image_file = (await storeFromDisk(client, 'proof', path.join(PROOFS, path.basename(row.image_file)))) || row.image_file;
  }
}

async function pgColumns(client, table) {
  const { rows } = await client.query(
    `SELECT column_name, data_type, is_identity FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position`, [table]);
  return rows;
}

async function main() {
  if (!process.env.MYSQL_URL) throw new Error('Set MYSQL_URL to the old database, e.g. mysql://root:pass@127.0.0.1:3318/bookease');
  const my = await mysql.createConnection({ uri: process.env.MYSQL_URL, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true });
  const client = await pool.raw.connect();
  try {
    await applySchema(client);
    const { rows: [{ n }] } = await client.query('SELECT COUNT(*)::int AS n FROM users');
    if (n > 0 && process.env.FORCE_WIPE !== '1') {
      throw new Error(`The PostgreSQL database already has ${n} user(s). Run with FORCE_WIPE=1 to replace everything in it.`);
    }
    const [myTables] = await my.query('SHOW TABLES');
    const have = new Set(myTables.map((r) => Object.values(r)[0]));

    await client.query('BEGIN');
    await client.query(`TRUNCATE ${TABLES.map(q).join(', ')} RESTART IDENTITY CASCADE`); // also clears the schema's default rows
    const late = [];
    for (const table of PARENTS_FIRST) {
      if (!have.has(table)) { console.log(`  ${table.padEnd(20)} not in MySQL, left empty`); continue; }
      const cols = await pgColumns(client, table);
      const [rows] = await my.query(`SELECT * FROM \`${table}\``);
      const myCols = rows.length ? Object.keys(rows[0]) : [];
      const names = cols.map((c) => c.column_name).filter((c) => !rows.length || myCols.includes(c));
      const skipped = myCols.filter((c) => !cols.some((x) => x.column_name === c));
      if (skipped.length) console.log(`  ${table}: MySQL columns not copied: ${skipped.join(', ')}`);
      const json = new Set(cols.filter((c) => c.data_type === 'jsonb' || c.data_type === 'json').map((c) => c.column_name));
      const lateCols = (LATE[table] || []).filter((c) => names.includes(c));

      for (let i = 0; i < rows.length; i += BATCH) {
        const chunk = rows.slice(i, i + BATCH);
        const values = [];
        const tuples = [];
        for (const row of chunk) {
          await fixFiles(client, table, row);
          for (const c of lateCols) if (row[c] != null) late.push({ table, id: row.id, col: c, value: row[c] });
          tuples.push(`(${names.map((c) => {
            let v = lateCols.includes(c) ? null : row[c];
            if (v != null && json.has(c) && typeof v !== 'string') v = JSON.stringify(v);
            values.push(v === undefined ? null : v);
            return `$${values.length}`;
          }).join(', ')})`);
        }
        await client.query(`INSERT INTO ${q(table)} (${names.map(q).join(', ')}) VALUES ${tuples.join(', ')}`, values);
      }
      const identity = cols.find((c) => c.is_identity === 'YES');
      if (identity) {
        await client.query(`SELECT setval(pg_get_serial_sequence($1, $2), COALESCE((SELECT MAX(${q(identity.column_name)}) FROM ${q(table)}), 0) + 1, false)`,
          [table, identity.column_name]);
      }
      console.log(`  ${table.padEnd(20)} ${rows.length} row(s)`);
    }
    for (const l of late) await client.query(`UPDATE ${q(l.table)} SET ${q(l.col)} = $1 WHERE id = $2`, [l.value, l.id]);
    await client.query('COMMIT');
    console.log(`Done. ${fileStats.stored} image(s) moved into the database.`);
    if (fileStats.missing.length) console.log(`Not found on disk (links kept as they were):\n  ${fileStats.missing.join('\n  ')}`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
    await my.end();
    await pool.end();
  }
}

main().catch((e) => { console.error('Copy failed:', e.message); process.exit(1); });
