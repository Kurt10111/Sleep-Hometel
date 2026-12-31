/**
 * Seeds demo accounts, rooms with photos, ~14 months of bookings, expenses and inquiries.
 * Safe to re-run after `npm run db:migrate` (it expects empty business tables).
 */
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const d = require('../utils/dates');
const { nightsBetween } = require('../utils/dates');

const PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

const USERS = [
  { role: 'superadmin', full_name: 'Sam Superadmin', username: 'superadmin', email: 'superadmin@sleephometel.test' },
  { role: 'owner', full_name: 'Olivia Owner', username: 'owner', email: 'owner@sleephometel.test' },
  { role: 'admin', full_name: 'Adrian Admin', username: 'admin', email: 'admin@sleephometel.test' },
  { role: 'agent', full_name: 'Alex Agent', username: 'agent', email: 'agent@sleephometel.test', commission_rate: 10 },
  { role: 'agent', full_name: 'Bea Booker', username: 'agent2', email: 'agent2@sleephometel.test', commission_rate: 8 },
];

// Sleep Hometel's 8 rooms. Each room's photo is its official poster, used as-is.
// Posters live in backend/seed-assets and are copied into uploads/ when seeding.
const fs = require('fs');
const path = require('path');
const ASSETS = path.join(__dirname, '..', '..', 'seed-assets');
const UPLOADS = path.join(__dirname, '..', '..', 'uploads', 'sleephometel');
const poster = (file) => `/uploads/sleephometel/${file}`;

const BASE_AMENITIES = ['Fully air-conditioned', 'Clean bathroom', 'Smart TV', 'Free Wi-Fi', 'Guest kit', 'Electric kettle & sink', 'Utensils, plates & glass', 'Free rooftop access'];
const withBase = (extra) => [...extra, ...BASE_AMENITIES];
const ROOMS = [
  { code: 'R1', cap: 5, name: 'Family Room', room_type: 'Family Room', rate: 1699, rate12: 999, max: 3,
    amenities: withBase(['1 single bed', '1 queen-size bed', 'Small balcony', 'Table and chairs']),
    description: 'Family room good for 3 guests, with a single bed, a queen-size bed, a small balcony and a dining table.' },
  { code: 'R2', cap: 6, name: 'Twin Room', room_type: 'Twin Room', rate: 1499, rate12: 899, max: 2,
    amenities: withBase(['2 single beds']),
    description: 'Twin room good for 2 guests, with two single beds.' },
  { code: 'R3', cap: 4, name: 'Queen Room', room_type: 'Queen Room', rate: 1499, rate12: 899, max: 2,
    amenities: withBase(['1 queen-size bed']),
    description: 'Queen room good for 2 guests.' },
  { code: 'R4', cap: 3, name: 'Queen Room', room_type: 'Queen Room', rate: 1499, rate12: 899, max: 2,
    amenities: withBase(['1 queen-size bed', 'Small balcony', 'Table']),
    description: 'Queen room good for 2 guests, with a small balcony.' },
  { code: 'R5', cap: 7, name: 'Family Room', room_type: 'Family Room', rate: 1799, rate12: 1099, max: 4,
    amenities: withBase(['1 single bed', '1 queen-size bed', '1 sofa / sofa bed', 'Small balcony', 'Center table']),
    description: 'Family room good for 4 guests, with a single bed, a queen-size bed, a sofa bed and a small balcony.' },
  { code: 'R6', cap: 6, name: 'Twin Room', room_type: 'Twin Room', rate: 1499, rate12: 899, max: 2,
    amenities: withBase(['2 single beds']),
    description: 'Twin room good for 2 guests, with two single beds.' },
  { code: 'R7', cap: 4, name: 'Queen Room', room_type: 'Queen Room', rate: 1499, rate12: 899, max: 2,
    amenities: withBase(['1 queen-size bed', 'Table and chairs']),
    description: 'Queen room good for 2 guests, with a table and chairs.' },
  { code: 'R8', cap: 3, name: 'Queen Room', room_type: 'Queen Room', rate: 1499, rate12: 899, max: 2,
    amenities: withBase(['1 queen-size bed', 'Small balcony', 'Table']),
    description: 'Queen room good for 2 guests, with a small balcony.' },
].map((r, i) => ({ ...r, images: [`room-${i + 1}.webp`] }));

function copyPosters() {
  fs.mkdirSync(UPLOADS, { recursive: true });
  for (const f of fs.readdirSync(ASSETS)) fs.copyFileSync(path.join(ASSETS, f), path.join(UPLOADS, f));
}

const FIRST = ['Maria', 'Jose', 'Ana', 'Mark', 'Grace', 'Paolo', 'Kim', 'Luis', 'Carla', 'Ben', 'Joy', 'Rafael', 'Nina', 'Tom', 'Ella'];
const LAST = ['Santos', 'Reyes', 'Cruz', 'Garcia', 'Lim', 'Tan', 'Mendoza', 'Flores', 'Dela Cruz', 'Navarro', 'Ramos'];

let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (a, b) => a + Math.floor(rand() * (b - a + 1));

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Seeding loads demo accounts and fake bookings. It is disabled when NODE_ENV=production.');
    console.error('For a fresh install use: npm run create-superadmin');
    process.exit(1);
  }
  const conn = await pool.getConnection();
  try {
    const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM users');
    if (n > 0) {
      console.log('Users already exist; run `npm run db:migrate` first for a clean seed.');
      return;
    }
    const [roles] = await conn.query('SELECT id, name FROM roles');
    const roleId = Object.fromEntries(roles.map((r) => [r.name, r.id]));
    const hash = await bcrypt.hash(PASSWORD, 10);

    const userIds = {};
    for (const u of USERS) {
      const [r] = await conn.query(
        'INSERT INTO users (role_id, full_name, username, email, password_hash, commission_rate) VALUES (?,?,?,?,?,?)',
        [roleId[u.role], u.full_name, u.username, u.email, hash, u.commission_rate || 0],
      );
      userIds[u.username] = r.insertId;
    }

    copyPosters();
    const rooms = [];
    for (const room of ROOMS) {
      const [r] = await conn.query(
        `INSERT INTO rooms (code, name, room_type, description, amenities, rate_per_night, rate_12h, max_occupancy, max_capacity)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [room.code, room.name, room.room_type, room.description, JSON.stringify(room.amenities), room.rate, room.rate12, room.max, room.cap],
      );
      rooms.push({ ...room, id: r.insertId });
      for (const [i, id] of room.images.entries()) {
        await conn.query('INSERT INTO room_images (room_id, url, sort_order) VALUES (?,?,?)', [r.insertId, poster(id), i]);
      }
    }

    // Bookings: walk each room's calendar from ~14 months ago to ~6 weeks ahead, leaving random gaps
    const today = d.today();
    // A booking is received 1-20 days before its stay, but never later than yesterday (no future timestamps)
    const madeOn = (stay) => { const m = d.addDays(stay, -between(1, 20)); return m < today ? m : d.addDays(today, -between(1, 5)); };
    const start = d.addMonths(d.startOfMonth(today), -13);
    const horizon = d.addDays(today, 45);
    const staff = [userIds.admin, userIds.owner];
    const agents = [userIds.agent, userIds.agent2];
    let count = 0;

    for (const room of rooms) {
      let cursor = d.addDays(start, between(0, 4));
      while (cursor < horizon) {
        const nights = between(1, 4);
        const ci = `${cursor} 14:00:00`;
        const coDate = d.addDays(cursor, nights);
        const co = `${coDate} 12:00:00`;
        const viaAgent = rand() < 0.45;
        const agentId = viaAgent ? pick(agents) : null;
        let status;
        if (coDate <= today) {
          const x = rand();
          status = x < 0.88 ? 'checked_out' : x < 0.95 ? 'cancelled' : 'no_show';
        } else if (cursor <= today) {
          status = 'checked_in';
        } else {
          status = rand() < 0.7 ? 'confirmed' : 'pending';
        }
        const total = nightsBetween(ci, co) * room.rate;
        const paid = status === 'checked_out' || status === 'checked_in' ? total
          : status === 'confirmed' ? Math.round(total * 0.3) : 0;
        const guest = `${pick(FIRST)} ${pick(LAST)}`;
        // Typed agent labels (no login) on some walk-ins; the owner sets a peso commission on about half
        const agentName = !viaAgent && rand() < 0.3 ? pick(['MITCH', 'GAB', 'SIBSIB']) : null;
        const agentFee = (agentId || agentName) && rand() < 0.6 ? pick([100, 150, 200, 300]) : null;
        const released = agentFee && coDate < d.addDays(today, -7) && rand() < 0.7 ? `${coDate} 18:00:00` : null;
        const [r] = await conn.query(
          `INSERT INTO bookings (reference, room_id, guest_name, guest_email, guest_phone, guests_count, check_in, check_out,
              nights, rate_per_night, total_amount, amount_paid, payment_status, status, source, booked_by_user_id, agent_id,
              agent_name, agent_fee, commission_released_at, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            `BK-SEED-${String(++count).padStart(4, '0')}`, room.id, guest,
            `${guest.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`, `09${between(100000000, 999999999)}`,
            between(1, room.max), ci, co, nightsBetween(ci, co), room.rate, total, paid,
            paid === 0 ? 'unpaid' : paid < total ? 'partial' : 'paid', status,
            viaAgent ? 'agent' : pick(['walk_in', 'phone', 'online']),
            agentId || pick(staff), agentId, agentName, agentFee, released, `${madeOn(cursor)} 10:00:00`,
          ],
        );
        if (paid > 0) {
          await conn.query(
            'INSERT INTO payments (booking_id, amount, method, kind, paid_at, received_by) VALUES (?,?,?,?,?,?)',
            [r.insertId, paid, pick(['cash', 'gcash', 'bank_transfer']), paid < total ? 'down_payment' : 'full', ci, userIds.admin],
          );
        }
        // Next stay: sometimes same-day turnover (checkout 12:00 -> check-in 14:00), else a gap
        cursor = d.addDays(coDate, rand() < 0.25 ? 0 : between(1, 5));
      }
    }

    // Expenses: monthly salaries & utilities, frequent general and food spending
    let month = start;
    while (month <= today) {
      const add = (code, sub, day, amount, method, payee, notes = sub) =>
        conn.query(
          `INSERT INTO expenses (category_id, subcategory, expense_date, amount, payment_method, payee, receipt_ref, notes, recorded_by)
           VALUES ((SELECT id FROM expense_categories WHERE code = ?),?,?,?,?,?,?,?,?)`,
          [code, sub, day, amount, method, payee, `OR-${between(10000, 99999)}`, notes,
            ['salary', 'agent_commission'].includes(code) ? userIds.owner : userIds.admin],
        );
      const day = (n) => {
        const x = d.addDays(month, n - 1);
        return x > today ? null : x;
      };
      for (const [n, payee] of [[15, 'Front desk staff'], [28, 'Housekeeping staff']]) {
        if (day(n)) await add('salary', 'Wages', day(n), between(28000, 34000), 'bank_transfer', payee);
      }
      if (day(28)) await add('agent_commission', 'Commission release', day(28), between(800, 2000), 'cash', 'Agents', 'Agent commissions');
      if (day(10)) await add('utilities', 'Electricity', day(10), between(9000, 15000), 'bank_transfer', 'Power Co.');
      if (day(12)) await add('utilities', 'Water', day(12), between(1500, 3200), 'gcash', 'Water District');
      if (day(5)) await add('utilities', 'Internet', day(5), 2499, 'card', 'Fiber ISP');
      for (let i = 0; i < 4; i++) {
        const dd = day(between(1, 28));
        if (!dd) continue;
        const [sub, lo, hi] = pick([['Laundry', 400, 1500], ['Metro', 1500, 3500], ['Door accessories', 100, 600], ['Cleaning supplies', 300, 1200]]);
        await add('general', sub, dd, between(lo, hi), 'cash', null, `${sub} (${between(lo, hi)})`);
        const fd = day(between(1, 28));
        if (fd) await add('food', 'Snack', fd, between(100, 250), 'cash', null, 'Snack');
      }
      month = d.addMonths(month, 1);
    }

    // Inquiries waiting for the admin
    for (let i = 0; i < 4; i++) {
      const room = pick(rooms);
      const ci = d.addDays(today, between(50, 80));
      const guest = `${pick(FIRST)} ${pick(LAST)}`;
      await conn.query(
        `INSERT INTO inquiries (room_id, guest_name, guest_email, guest_phone, guests_count, check_in, check_out, notes)
         VALUES (?,?,?,?,?,?,?,?)`,
        [room.id, guest, `${guest.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`, '09171234567', 2,
          `${ci} 14:00:00`, `${d.addDays(ci, between(1, 3))} 12:00:00`, pick(['Early check-in if possible', 'Celebrating an anniversary', null])],
      );
    }

    console.log(`Seeded ${USERS.length} users, ${rooms.length} rooms, ${count} bookings.`);
    console.log(`All demo accounts use the password: ${PASSWORD}`);
    for (const u of USERS) console.log(`  ${u.role.padEnd(10)} ${u.username.padEnd(11)} ${u.email}`);
  } finally {
    conn.release();
    await pool.end();
  }
}

main().catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
