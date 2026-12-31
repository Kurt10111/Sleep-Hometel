/**
 * Creates the first superadmin on a fresh install (no demo data).
 *   npm run create-superadmin -- <username> "<Full Name>" <email>
 * Prints a random password once. Sign in, then change it from the key button next to Sign out.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const randomPassword = () => {
  const pick = (n) => Array.from(crypto.randomBytes(n), (b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${pick(4)}-${pick(4)}-${pick(4)}-${crypto.randomInt(10, 100)}`;
};

async function main() {
  const [username, fullName, email] = process.argv.slice(2);
  if (!username || !fullName || !email) {
    console.error('Usage: npm run create-superadmin -- <username> "<Full Name>" <email>');
    process.exit(1);
  }
  if (!/^[a-z0-9._-]{3,60}$/.test(username)) throw new Error('Username: 3-60 lowercase letters, numbers, . _ -');
  const [[role]] = await pool.query("SELECT id FROM roles WHERE name = 'superadmin'");
  if (!role) throw new Error('No roles found. Run npm run db:migrate on the empty database first.');
  const password = randomPassword();
  await pool.query(
    'INSERT INTO users (role_id, full_name, username, email, password_hash) VALUES (?,?,?,?,?)',
    [role.id, fullName, username.toLowerCase(), email.toLowerCase(), await bcrypt.hash(password, 10)],
  );
  console.log(`Superadmin "${username}" created.`);
  console.log(`Password (shown once): ${password}`);
}

main()
  .catch((e) => { console.error('Failed:', e.code === 'ER_DUP_ENTRY' ? 'that username or email already exists' : e.message); process.exitCode = 1; })
  .finally(() => pool.end());
