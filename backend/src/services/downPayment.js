/**
 * Online down payment: how much a guest pays up front, the methods they can pay with,
 * and the receipts (proofs) staff verify before the money counts as paid.
 */
const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');
const { ApiError } = require('../utils/http');
const { recordPayment } = require('./bookingService');

/** Receipts hold names and account numbers: kept outside the public uploads folder. */
const PROOF_DIR = path.join(__dirname, '..', '..', 'private', 'proofs');
/** QR codes are meant for guests, so they live in the public uploads folder. */
const QR_DIR = path.join(__dirname, '..', '..', 'uploads', 'payment');
const DEFAULT_PERCENT = 50;

const percentOf = (p) => {
  const n = Number(p);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_PERCENT;
  return Math.min(100, n);
};

/** DP = percent of the total, rounded up to the whole peso. */
const dpAmount = (total, percent) => Math.ceil((Number(total) || 0) * percentOf(percent) / 100);

/** Same receipt number however it was typed: no spaces or dashes, uppercase. */
const normalizeRef = (s) => String(s ?? '').trim().toUpperCase().replace(/[\s-]+/g, '');

/** 6-40 letters/digits with at least 4 digits (GCash 13 digits, Maya 12, bank refs mixed). */
const validRef = (ref) => /^[A-Z0-9]{6,40}$/.test(ref) && (ref.match(/\d/g) || []).length >= 4;

async function getDpPercent(conn = pool) {
  const [[row]] = await conn.query("SELECT setting_value FROM settings WHERE setting_key = 'dp_percent'");
  return percentOf(row?.setting_value);
}

async function listMethods({ activeOnly = false } = {}, conn = pool) {
  const [rows] = await conn.query(
    `SELECT id, code, label, account_name, account_number, bank_name, qr_image, is_active
       FROM payment_methods ${activeOnly ? 'WHERE is_active = 1' : ''} ORDER BY sort_order, id`,
  );
  return rows.map((r) => ({ ...r, is_active: !!r.is_active }));
}

/** Throws 409 when this receipt number is already on another booking's (not rejected) proof. */
async function assertRefUnused(ref, conn = pool) {
  const [[hit]] = await conn.query("SELECT id FROM payment_proofs WHERE reference_no = ? AND status <> 'rejected' LIMIT 1", [ref]);
  if (hit) throw ApiError.conflict('This reference number was already used for another booking. Please check your receipt.');
}

async function proofsFor(bookingId, conn = pool) {
  const [rows] = await conn.query(
    `SELECT p.id, p.method_code, pm.label AS method_label, p.amount, p.reference_no, p.status, p.created_at,
            p.decided_at, u.full_name AS decided_by_name
       FROM payment_proofs p
       LEFT JOIN payment_methods pm ON pm.code = p.method_code
       LEFT JOIN users u ON u.id = p.decided_by
      WHERE p.booking_id = ? ORDER BY p.id`,
    [bookingId],
  );
  return rows;
}

/**
 * Verify: records the DP as a payment with the receipt's reference no.
 * Reject: marks the proof invalid (no money recorded).
 */
async function decideProof(proofId, decision, actor) {
  const status = decision === 'verify' ? 'verified' : 'rejected';
  const [[p]] = await pool.query('SELECT * FROM payment_proofs WHERE id = ?', [proofId]);
  if (!p) throw ApiError.notFound('Proof not found');
  // Claim it atomically so two clicks can never record the DP twice
  const [r] = await pool.query(
    "UPDATE payment_proofs SET status = ?, decided_by = ?, decided_at = NOW() WHERE id = ? AND status = 'pending'",
    [status, actor.id, proofId],
  );
  if (!r.affectedRows) throw ApiError.conflict('This proof was already checked.');
  if (status === 'rejected') return { ...p, status };
  try {
    const booking = await recordPayment(p.booking_id, {
      amount: Number(p.amount), method: p.method_code, kind: 'down_payment', reference_no: p.reference_no,
    }, actor);
    const [[pay]] = await pool.query('SELECT id FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1', [p.booking_id]);
    await pool.query('UPDATE payment_proofs SET payment_id = ? WHERE id = ?', [pay?.id || null, proofId]);
    return { ...p, status, booking };
  } catch (e) {
    await pool.query("UPDATE payment_proofs SET status = 'pending', decided_by = NULL, decided_at = NULL WHERE id = ?", [proofId]);
    throw e;
  }
}

const ensureDirs = () => { fs.mkdirSync(PROOF_DIR, { recursive: true }); fs.mkdirSync(QR_DIR, { recursive: true }); };
const removeFile = (file) => { if (file) { try { fs.rmSync(file, { force: true }); } catch { /* already gone */ } } };

module.exports = {
  PROOF_DIR, QR_DIR, DEFAULT_PERCENT,
  dpAmount, normalizeRef, validRef, getDpPercent, listMethods, assertRefUnused, proofsFor, decideProof, ensureDirs, removeFile,
};
