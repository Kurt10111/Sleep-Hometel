/**
 * Uploaded images kept in the database (table stored_files), so they survive on hosts
 * with no lasting disk (Vercel). Room photos and QR codes are public; receipts (proof)
 * are only ever sent through the logged-in receipt route.
 */
const crypto = require('crypto');
const { pool } = require('../config/db');

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const PUBLIC_KINDS = ['room', 'qr'];
const PREFIX = '/uploads/f/';

/** Save an uploaded file (multer memory storage) and return its id, e.g. "3f2a…c1.jpg". */
async function saveFile(kind, file, conn = pool) {
  const id = `${crypto.randomUUID().replace(/-/g, '')}${EXT[file.mimetype] || '.img'}`;
  await conn.query('INSERT INTO stored_files (id, kind, mime, size, data) VALUES (?,?,?,?,?)',
    [id, kind, file.mimetype, file.buffer.length, file.buffer]);
  return id;
}

async function getFile(id, conn = pool) {
  const [[row]] = await conn.query('SELECT id, kind, mime, size, data FROM stored_files WHERE id = ?', [String(id)]);
  return row || null;
}

async function deleteFile(id, conn = pool) {
  if (id) await conn.query('DELETE FROM stored_files WHERE id = ?', [String(id)]);
}

/** Public URL for a stored room photo or QR code. */
const fileUrl = (id) => `${PREFIX}${id}`;
/** The stored id inside a URL made by fileUrl, or null for anything else (old paths, outside links). */
const idFromUrl = (url) => (typeof url === 'string' && url.startsWith(PREFIX) ? url.slice(PREFIX.length) : null);

/** Express handler for GET /uploads/f/:id: room photos and QR codes only, never receipts. */
async function servePublic(req, res) {
  const f = /^[a-f0-9]{32}\.(jpg|png|webp|img)$/.test(req.params.id) ? await getFile(req.params.id) : null;
  if (!f || !PUBLIC_KINDS.includes(f.kind)) return res.status(404).json({ error: 'Not found' });
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable'); // ids never get reused
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(f.data);
}

module.exports = { EXT, PUBLIC_KINDS, saveFile, getFile, deleteFile, fileUrl, idFromUrl, servePublic };
