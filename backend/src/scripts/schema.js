/** Shared by db:migrate and db:upgrade: read and apply database/schema.sql. */
const fs = require('fs');
const path = require('path');

const SCHEMA_FILE = path.join(__dirname, '..', '..', '..', 'database', 'schema.sql');

/** Every table, children first, so DROP works without CASCADE surprises. */
const TABLES = [
  'audit_logs', 'settings', 'rate_rules', 'bank_deposits', 'stored_files', 'payment_proofs', 'payment_methods',
  'payments', 'booking_extensions', 'expenses', 'expense_categories', 'bookings', 'inquiries', 'room_images',
  'rooms', 'users', 'roles',
];

const readSchema = () => fs.readFileSync(SCHEMA_FILE, 'utf8');

/** Applies the whole file in one go (Postgres runs multi-statement text when there are no parameters). */
async function applySchema(raw) {
  await raw.query(readSchema());
}

module.exports = { SCHEMA_FILE, TABLES, readSchema, applySchema };
