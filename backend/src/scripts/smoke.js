/**
 * End-to-end smoke test against a running API with seeded data.
 *   npm run db:reset && npm start      (in one terminal)
 *   npm run smoke                      (in another)
 * Set API_URL to point elsewhere (default http://localhost:4000).
 */
const { pool } = require('../config/db');
const d = require('../utils/dates');

const API = (process.env.API_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '');
const PASSWORD = process.env.SEED_PASSWORD || 'Password123!';
let failures = 0;

function check(name, cond, extra = '') {
  console.log(`${cond ? '  ok ' : 'FAIL '} ${name}${extra && !cond ? `  -> ${extra}` : ''}`);
  if (!cond) failures++;
}

async function call(token, method, path, body) {
  const res = await fetch(`${API}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
// 1x1 PNG: stands in for a receipt / QR photo
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
/** multipart request; `file` = [field, mimetype] attaches the PNG */
async function upload(token, method, path, fields = {}, file = null) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) fd.append(k, String(v));
  if (file) fd.append(file[0], new Blob([PNG], { type: file[1] || 'image/png' }), 'receipt.png');
  const res = await fetch(`${API}/api${path}`, { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, body: fd });
  return { status: res.status, body: await res.json().catch(() => null), type: res.headers.get('content-type') };
}
let refSeq = 0;
const freshRef = () => `1012${String(Date.now()).slice(-6)}${String(++refSeq).padStart(3, '0')}`;
const guestBook = (fields, withProof = true) => upload(null, 'POST', '/public/bookings',
  { method_code: 'gcash', reference_no: freshRef(), ...fields }, withProof ? ['proof', 'image/png'] : null);
const login = async (id) => (await call(null, 'POST', '/auth/login', { identifier: id, password: PASSWORD })).body?.token;

async function main() {
  // ---------- clock: database times are the hotel's local time ----------
  const [[clock]] = await pool.query("SELECT to_char(LOCALTIMESTAMP, 'YYYY-MM-DD HH24:MI:SS') AS t");
  const drift = Math.abs(new Date(clock.t.replace(' ', 'T')) - new Date(d.now().replace(' ', 'T'))) / 60000;
  check('database NOW() is hotel local time (within 2 min)', drift < 2, `db ${clock.t} vs hotel ${d.now()}`);

  // ---------- auth ----------
  const bad = await call(null, 'POST', '/auth/login', { identifier: 'owner', password: 'nope' });
  check('wrong password rejected (401)', bad.status === 401);
  const [sa, owner, admin, agent, agent2] = await Promise.all(['superadmin', 'owner', 'admin', 'agent', 'agent2'].map(login));
  check('all 5 seeded accounts can sign in', [sa, owner, admin, agent, agent2].every(Boolean));
  check('unauthenticated request blocked (401)', (await call(null, 'GET', '/bookings')).status === 401);

  // ---------- RBAC ----------
  check('agent cannot read expenses (403)', (await call(agent, 'GET', '/expenses')).status === 403);
  check('agent cannot read sales reports (403)', (await call(agent, 'GET', '/reports/sales')).status === 403);
  check('agent cannot manage users (403)', (await call(agent, 'GET', '/users')).status === 403);
  check('admin cannot manage users (403)', (await call(admin, 'POST', '/users', {})).status === 403);
  check('owner can view users', (await call(owner, 'GET', '/users')).status === 200);
  check('owner cannot open audit log (403)', (await call(owner, 'GET', '/admin/audit-logs')).status === 403);
  check('superadmin can open audit log', (await call(sa, 'GET', '/admin/audit-logs')).status === 200);

  // ---------- accounts: owner manages staff, never superadmins; everyone changes their own password ----------
  const acct = `smk${Date.now().toString(36)}`;
  const newUser = (role, suffix = '') => ({ full_name: 'Smoke Account', username: acct + suffix, email: `${acct}${suffix}@test.local`, role, password: 'FirstPass1!' });
  const made = await call(owner, 'POST', '/users', newUser('agent'));
  check('owner creates an agent account (201)', made.status === 201, JSON.stringify(made.body));
  check('owner creates an admin account (201)', (await call(owner, 'POST', '/users', newUser('admin', 'a'))).status === 201);
  check('owner cannot create a superadmin (403)', (await call(owner, 'POST', '/users', newUser('superadmin', 's'))).status === 403);
  const saId = (await call(sa, 'GET', '/auth/me')).body?.user?.id;
  check('owner cannot reset a superadmin password (403)', (await call(owner, 'POST', `/users/${saId}/reset-password`, { password: 'Whatever123' })).status === 403);
  check('owner cannot deactivate a superadmin (403)', (await call(owner, 'PATCH', `/users/${saId}/status`, { is_active: false })).status === 403);
  check('owner cannot edit a superadmin (403)', (await call(owner, 'PATCH', `/users/${saId}`, { full_name: 'Changed Name' })).status === 403);
  check('owner cannot promote to superadmin (403)', (await call(owner, 'PATCH', `/users/${made.body?.id}`, { role: 'superadmin' })).status === 403);
  check('owner resets the new agent password', (await call(owner, 'POST', `/users/${made.body?.id}/reset-password`, { password: 'SecondPass2!' })).status === 200);
  const fresh = (await call(null, 'POST', '/auth/login', { identifier: acct, password: 'SecondPass2!' })).body?.token;
  check('new agent signs in with the reset password', !!fresh);
  check('change own password needs the current one (422)', (await call(fresh, 'POST', '/auth/change-password', { current_password: 'wrong-one', new_password: 'ThirdPass3!' })).status === 422);
  check('agent changes own password', (await call(fresh, 'POST', '/auth/change-password', { current_password: 'SecondPass2!', new_password: 'ThirdPass3!' })).status === 200);
  check('old password no longer works (401)', (await call(null, 'POST', '/auth/login', { identifier: acct, password: 'SecondPass2!' })).status === 401);
  check('owner deactivates the agent', (await call(owner, 'PATCH', `/users/${made.body?.id}/status`, { is_active: false })).status === 200);
  const ownList = await call(agent, 'GET', '/bookings?limit=200');
  const me = (await call(agent, 'GET', '/auth/me')).body.user;
  check('agent only sees own bookings', ownList.body.data.every((b) => b.booked_by_user_id === me.id || b.agent_id === me.id));

  // ---------- booking + double-booking ----------
  const [[room]] = await pool.query("SELECT id, code FROM rooms WHERE status='available' ORDER BY id DESC LIMIT 1");
  const base = d.addDays(d.today(), 200 + Math.floor(Math.random() * 120)); // far future, clear dates (base + 30 stays inside the 365-day window)
  await pool.query('DELETE FROM bookings WHERE room_id = ? AND check_in >= ? AND check_in < ?', [room.id, base, d.addDays(base, 10)]);
  const mk = (tok, ci, co, extra = {}) => call(tok, 'POST', '/bookings', {
    room_id: room.id, guest_name: 'Smoke Test', guests_count: 1, check_in: ci, check_out: co, ...extra,
  });

  const first = await mk(owner, base, d.addDays(base, 3), { status: 'confirmed', amount_paid: 500 });
  check('owner creates confirmed booking (201)', first.status === 201, JSON.stringify(first.body));
  check('down payment -> partial', first.body?.payment_status === 'partial');

  const overlap = await mk(agent, d.addDays(base, 1), d.addDays(base, 2));
  check('overlapping booking rejected (409 DOUBLE_BOOKING)', overlap.status === 409 && overlap.body?.details?.code === 'DOUBLE_BOOKING');
  check('agent does not see other guest names in conflict', overlap.body?.details?.conflicts?.every((c) => !c.guest_name));

  const turnover = await mk(agent, `${d.addDays(base, 3)}T14:00`, d.addDays(base, 5));
  check('same-day turnover (checkout 12:00, check-in 14:00) allowed', turnover.status === 201, JSON.stringify(turnover.body));
  check('agent booking is pending and credited to agent', turnover.body?.status === 'pending' && turnover.body?.agent_id === me.id);

  const early = await mk(owner, `${d.addDays(base, 2)}T08:00`, `${d.addDays(base, 3)}T11:00`);
  check('partial-day overlap rejected', early.status === 409);

  // race: 8 parallel requests for the same free slot -> exactly 1 wins
  const raceStart = d.addDays(base, 6);
  const race = await Promise.all(Array.from({ length: 8 }, (_, i) => mk(i % 2 ? agent : agent2, raceStart, d.addDays(raceStart, 2))));
  check('concurrent requests: exactly one succeeds', race.filter((r) => r.status === 201).length === 1, race.map((r) => r.status).join(','));
  check('concurrent requests: the rest get 409', race.filter((r) => r.status === 409).length === 7);

  // trigger: bypass the API entirely
  let triggerBlocked = false;
  try {
    await pool.query(
      `INSERT INTO bookings (reference, room_id, guest_name, check_in, check_out, nights, rate_per_night, total_amount, status)
       VALUES ('BK-RAW-TEST', ?, 'Raw insert', ?, ?, 1, 1, 1, 'confirmed')`,
      [room.id, `${d.addDays(base, 1)} 14:00:00`, `${d.addDays(base, 2)} 12:00:00`]);
  } catch (e) { triggerBlocked = /DOUBLE_BOOKING/.test(e.sqlMessage || ''); }
  check('DB trigger blocks raw overlapping INSERT', triggerBlocked);

  // agent cannot see / edit another agent's booking
  const raceWinner = race.find((r) => r.status === 201).body;
  const otherAgent = raceWinner.agent_id === me.id ? agent2 : agent;
  check("agent cannot open another agent's booking (404)", (await call(otherAgent, 'GET', `/bookings/${raceWinner.id}`)).status === 404);

  // status flow + payments
  check('agent cannot confirm (403)', (await call(agent, 'POST', `/bookings/${turnover.body.id}/status`, { status: 'confirmed' })).status === 403);
  check('owner confirms agent booking', (await call(owner, 'POST', `/bookings/${turnover.body.id}/status`, { status: 'confirmed' })).body?.status === 'confirmed');
  check('invalid transition rejected (409)', (await call(owner, 'POST', `/bookings/${turnover.body.id}/status`, { status: 'checked_out' })).status === 409);
  const paid = await call(owner, 'POST', `/bookings/${first.body.id}/payments`, { amount: first.body.total_amount - 500, method: 'gcash' });
  check('balance payment -> paid', paid.body?.payment_status === 'paid');
  const cancelled = await call(owner, 'POST', `/bookings/${turnover.body.id}/status`, { status: 'cancelled' });
  check('cancel releases the room', cancelled.body?.status === 'cancelled'
    && (await mk(owner, d.addDays(base, 3), d.addDays(base, 5))).status === 201);

  // date edit into a clash is rejected
  const moved = await call(owner, 'PATCH', `/bookings/${first.body.id}`, { check_out: d.addDays(base, 4) });
  check('extending into another booking rejected (409)', moved.status === 409);

  // ---------- public site: search, booking hold, questions ----------
  const pub = await call(null, 'GET', '/public/rooms');
  check('public rooms list works without login', pub.status === 200 && pub.body.length > 0);
  const srch = await call(null, 'GET', `/public/search?stay_type=22h&date=${base}&nights=1&guests=1`);
  check('public search flags the booked room unavailable', srch.status === 200 && srch.body.rooms.find((r) => r.id === room.id)?.available === false, JSON.stringify(srch.body).slice(0, 200));
  const guestReq = { room_id: room.id, guest_name: 'Online Guest', guest_phone: '09170000000', stay_type: '22h', nights: 1, guests: 1 };

  // ---------- online down payment: methods (superadmin) ----------
  const [gcashM, mayaM] = (await call(sa, 'GET', '/admin/payment-methods')).body || [];
  check('superadmin lists payment methods (GCash, Maya, Bank)', gcashM?.code === 'gcash' && mayaM?.code === 'maya');
  check('owner cannot change payment methods (403)', (await call(owner, 'PATCH', `/admin/payment-methods/${gcashM.id}`, { is_active: true })).status === 403);
  await call(sa, 'PATCH', `/admin/payment-methods/${mayaM.id}`, { account_name: null, account_number: null, is_active: false });
  check('method needs name and number before switching on (422)', (await call(sa, 'PATCH', `/admin/payment-methods/${mayaM.id}`, { is_active: true })).status === 422);
  check('superadmin switches GCash on', (await call(sa, 'PATCH', `/admin/payment-methods/${gcashM.id}`, { account_name: 'Sleep Hometel', account_number: '09171234567', is_active: true })).body?.is_active === true);
  const qr = await upload(sa, 'POST', `/admin/payment-methods/${gcashM.id}/qr`, {}, ['qr', 'image/png']);
  check('superadmin uploads the GCash QR code', qr.status === 200 && /^\/uploads\/f\/[a-f0-9]{32}\.png$/.test(qr.body?.qr_image || ''), JSON.stringify(qr.body));
  check('QR code is publicly viewable', (await fetch(`${API}${qr.body?.qr_image}`)).status === 200);
  check('wrong file type for QR rejected (422)', (await upload(sa, 'POST', `/admin/payment-methods/${gcashM.id}/qr`, {}, ['qr', 'text/plain'])).status === 422);
  const info = (await call(null, 'GET', '/public/payment-info')).body;
  check('guests see only switched-on methods and the DP percent', info?.dp_percent === 50 && info.methods.length === 1 && info.methods[0].code === 'gcash' && !!info.methods[0].qr_image, JSON.stringify(info));

  const clash = await guestBook({ ...guestReq, date: base });
  check('public booking for a taken night rejected (409)', clash.status === 409);
  const holdDate = d.addDays(base, 30);
  const holdRef = freshRef();
  const hold = await guestBook({ ...guestReq, date: holdDate, reference_no: `${holdRef.slice(0, 4)} ${holdRef.slice(4, 7)} ${holdRef.slice(7)}` });
  check('public booking request holds the room as pending (201)', hold.status === 201, JSON.stringify(hold.body));
  check('booking reply shows the 50% DP and the balance', hold.body?.dp_amount === Math.ceil(hold.body?.total_amount / 2) && hold.body?.balance === hold.body?.total_amount - hold.body?.dp_amount, JSON.stringify(hold.body));
  check('reference no. stored without spaces', hold.body?.payment_reference === holdRef);

  // ---------- online down payment: guest rules ----------
  const dpDate = d.addDays(base, 34);
  check('booking without a receipt rejected (422)', (await guestBook({ ...guestReq, date: dpDate }, false)).status === 422);
  check('booking with a switched-off method rejected (422)', (await guestBook({ ...guestReq, date: dpDate, method_code: 'maya' })).status === 422);
  check('booking with an unreadable reference rejected (422)', (await guestBook({ ...guestReq, date: dpDate, reference_no: 'ABC' })).status === 422);
  const dup = await guestBook({ ...guestReq, date: dpDate, reference_no: holdRef });
  check('the same receipt reference cannot be used twice (409)', dup.status === 409, JSON.stringify(dup.body));
  check('a refused booking does not hold the room', (await call(null, 'GET', `/public/search?stay_type=22h&date=${dpDate}&nights=1&guests=1`)).body?.rooms?.find((r) => r.id === room.id)?.available === true);

  // ---------- online down payment: staff check the proof ----------
  const holdId = (await call(owner, 'GET', `/bookings?q=${hold.body?.reference}`)).body?.data?.[0]?.id;
  const listed = (await call(owner, 'GET', `/bookings?q=${hold.body?.reference}`)).body?.data?.[0];
  check('bookings list flags the proof waiting for checking', Number(listed?.proofs_pending) === 1);
  const detail = (await call(owner, 'GET', `/bookings/${holdId}`)).body;
  const proof = detail?.proofs?.[0];
  check('booking details include the pending proof', proof?.status === 'pending' && proof?.reference_no === holdRef && Number(proof?.amount) === hold.body?.dp_amount, JSON.stringify(detail?.proofs));
  const img = await fetch(`${API}/api/bookings/proofs/${proof?.id}/image`, { headers: { Authorization: `Bearer ${owner}` } });
  check('owner can open the receipt image', img.status === 200 && /image\/png/.test(img.headers.get('content-type') || ''));
  check('receipt image needs sign-in (401)', (await fetch(`${API}/api/bookings/proofs/${proof?.id}/image`)).status === 401);
  check("agent cannot open a receipt for someone else's booking (404)", (await fetch(`${API}/api/bookings/proofs/${proof?.id}/image`, { headers: { Authorization: `Bearer ${agent}` } })).status === 404);
  check('the receipt file name is never sent to the browser', proof && !('image_file' in proof));
  const [[proofRow]] = await pool.query('SELECT image_file FROM payment_proofs WHERE id = ?', [proof?.id || 0]);
  check('receipt is not served on the public file route (404)', !!proofRow && (await fetch(`${API}/uploads/f/${proofRow.image_file}`)).status === 404);
  check('agent cannot verify a proof (403)', (await call(agent, 'POST', `/bookings/proofs/${proof?.id}/decision`, { decision: 'verify' })).status === 403);
  check('owner verifies the proof', (await call(owner, 'POST', `/bookings/proofs/${proof?.id}/decision`, { decision: 'verify' })).body?.status === 'verified');
  const afterVerify = (await call(owner, 'GET', `/bookings/${holdId}`)).body;
  check('verified DP is recorded as a down payment with the reference', afterVerify?.payments?.some((p) => p.kind === 'down_payment' && p.reference_no === holdRef && p.method === 'gcash' && Number(p.amount) === hold.body?.dp_amount)
    && Number(afterVerify?.amount_paid) === hold.body?.dp_amount && afterVerify?.payment_status === 'partial', JSON.stringify(afterVerify?.payments));
  check('a proof cannot be verified twice (409)', (await call(owner, 'POST', `/bookings/proofs/${proof?.id}/decision`, { decision: 'verify' })).status === 409);
  const second = await guestBook({ ...guestReq, date: dpDate });
  const secondId = (await call(owner, 'GET', `/bookings?q=${second.body?.reference}`)).body?.data?.[0]?.id;
  const secondProof = (await call(owner, 'GET', `/bookings/${secondId}`)).body?.proofs?.[0];
  check('owner rejects a proof', (await call(owner, 'POST', `/bookings/proofs/${secondProof?.id}/decision`, { decision: 'reject' })).body?.status === 'rejected');
  check('rejected proof records no payment', Number((await call(owner, 'GET', `/bookings/${secondId}`)).body?.amount_paid) === 0);
  await call(owner, 'POST', `/bookings/${secondId}/status`, { status: 'cancelled' });

  // All methods off: online booking pauses
  await call(sa, 'PATCH', `/admin/payment-methods/${gcashM.id}`, { is_active: false });
  const paused = await guestBook({ ...guestReq, date: dpDate });
  check('with every method off, online booking pauses (422)', paused.status === 422 && /isn't available/.test(paused.body?.error || ''), JSON.stringify(paused.body));
  check('payment info shows no methods', (await call(null, 'GET', '/public/payment-info')).body?.methods?.length === 0);
  await call(sa, 'DELETE', `/admin/payment-methods/${gcashM.id}/qr`);
  check('staff cannot book over a guest hold (409)', (await mk(owner, holdDate, d.addDays(holdDate, 1))).status === 409);
  check('public search marks a confirmed room as booked', srch.body?.rooms?.find((r) => r.id === room.id)?.hold === 'booked');
  const heldSrch = await call(null, 'GET', `/public/search?stay_type=22h&date=${holdDate}&nights=1&guests=1`);
  const heldRoom = heldSrch.body?.rooms?.find((r) => r.id === room.id);
  check('public search marks a room held for approval as pending', heldRoom?.available === false && heldRoom?.hold === 'pending', JSON.stringify(heldRoom || heldSrch.body).slice(0, 200));

  const phoneDate = d.addDays(base, 33);
  // Guest-side number rule: covered by test/phone.test.js (the public limiter allows only 10 requests a run).
  check('staff booking with a bad number refused (422)', (await mk(owner, phoneDate, d.addDays(phoneDate, 1), { guest_phone: '12345' })).status === 422);
  const ph639 = await mk(owner, phoneDate, d.addDays(phoneDate, 1), { guest_phone: '63 917-000-0000' });
  check('staff booking with a 639 number saved as digits', ph639.status === 201 && ph639.body?.guest_phone === '639170000000', JSON.stringify(ph639.body).slice(0, 200));
  check('staff booking without a number still allowed', (await call(owner, 'PATCH', `/bookings/${ph639.body?.id}`, { guest_phone: '' })).status === 200);

  const noDate = await call(null, 'POST', '/public/inquiries', { guest_name: 'Asker', guest_phone: '09170000000', notes: 'Do you allow pets?' });
  check('public question without dates accepted (201)', noDate.status === 201, JSON.stringify(noDate.body));
  check('question without dates cannot be converted (422)', (await call(owner, 'POST', `/inquiries/${noDate.body.id}/convert`, { room_id: room.id })).status === 422);

  const inqDate = d.addDays(base, 20);
  const inq = await call(null, 'POST', '/public/inquiries', { room_id: room.id, guest_name: 'Guest Inquiry', guest_phone: '09170000000', guests_count: 1, date: inqDate, notes: 'Is this room free?' });
  check('public question with a date accepted (201)', inq.status === 201, JSON.stringify(inq.body));
  const blocker = await mk(owner, inqDate, d.addDays(inqDate, 1), { status: 'confirmed' });
  const conv1 = await call(owner, 'POST', `/inquiries/${inq.body.id}/convert`, {});
  check('converting inquiry into a now-taken room rejected (409)', blocker.status === 201 && conv1.status === 409);
  await call(owner, 'POST', `/bookings/${blocker.body.id}/status`, { status: 'cancelled' });
  const conv2 = await call(owner, 'POST', `/inquiries/${inq.body.id}/convert`, {});
  check('inquiry converts once the room is free', conv2.status === 201 && conv2.body?.source === 'inquiry');
  check('agent cannot see inquiries (403)', (await call(agent, 'GET', '/inquiries')).status === 403);

  // ---------- expenses ----------
  const exp = await call(admin, 'POST', '/expenses', { category: 'utilities', subcategory: 'Water', expense_date: d.today(), amount: 1234.5, payment_method: 'gcash' });
  check('admin logs expense', exp.status === 201);
  check('admin edits expense', (await call(admin, 'PATCH', `/expenses/${exp.body.id}`, { amount: 1300 })).status === 200);
  const sum = await call(owner, 'GET', `/expenses/summary?from=${d.startOfMonth(d.today())}&to=${d.today()}`);
  check('expense summary has the sheet categories', ['general', 'food', 'utilities', 'salary', 'agent_commission'].every((c) => sum.body.byCategory.some((x) => x.code === c)));
  const OWNER_MSG = 'Only the owner can record salary and agent commission.';
  const adminSalary = await call(admin, 'POST', '/expenses', { category: 'salary', expense_date: d.today(), amount: 100 });
  check('admin cannot log salary (403)', adminSalary.status === 403 && adminSalary.body?.error === OWNER_MSG, JSON.stringify(adminSalary.body));
  const salaryRows = await call(admin, 'GET', '/expenses?category=salary&from=2000-01-01');
  check('admin can still see salary rows', salaryRows.status === 200 && salaryRows.body.data.length > 0);
  check('admin cannot edit a salary row (403)', (await call(admin, 'PATCH', `/expenses/${salaryRows.body.data[0]?.id}`, { amount: 1 })).status === 403);
  const gen = await call(admin, 'POST', '/expenses', { category: 'general', expense_date: d.today(), amount: 440, notes: 'Smoke laundry' });
  check('admin logs a general expense', gen.status === 201);
  check('admin cannot move it to salary (403)', (await call(admin, 'PATCH', `/expenses/${gen.body?.id}`, { category: 'salary' })).status === 403);
  check('owner logs agent commission', (await call(owner, 'POST', '/expenses', { category: 'agent_commission', expense_date: d.today(), amount: 250, notes: 'Smoke commission' })).status === 201);
  await pool.query("DELETE FROM expenses WHERE notes IN ('Smoke laundry', 'Smoke commission')");
  const monthSum = await call(admin, 'GET', `/expenses?month=${d.today().slice(0, 7)}&limit=200`);
  check('expense month filter', monthSum.status === 200 && monthSum.body.data.every((x) => x.expense_date.slice(0, 7) === d.today().slice(0, 7)));
  check('admin deletes expense', (await call(admin, 'DELETE', `/expenses/${exp.body.id}`)).status === 200);

  // ---------- reports ----------
  for (const period of ['daily', 'weekly', 'monthly', 'annual']) {
    const r = await call(owner, 'GET', `/reports/sales?period=${period}`);
    const t = r.body?.totals;
    check(`${period} report: net = gross - expenses`, r.status === 200 && Math.abs(t.net - (t.gross - t.expenses)) < 0.01);
  }
  const annual = (await call(owner, 'GET', '/reports/sales?period=annual')).body;
  check('annual report has 12 monthly buckets and agent breakdown', annual.trend.length === 12 && annual.byAgent.length > 0);
  const ov = await call(agent, 'GET', '/reports/overview');
  check('agent overview has no finance block', ov.status === 200 && !ov.body.finance && !!ov.body.mine);
  check('owner overview has finance block', !!(await call(owner, 'GET', '/reports/overview')).body.finance);

  // ---------- agent commission (owner sets, admin sees, credited agent sees, others don't) ----------
  {
    const ci = d.addDays(base, 8);
    const c = await mk(owner, ci, d.addDays(ci, 1), { status: 'confirmed', agent_name: me.full_name });
    check('owner booking with agent name (201)', c.status === 201, JSON.stringify(c.body));
    const id = c.body?.id;
    check('typed agent name links the agent login', c.body?.agent_id === me.id);
    await call(agent, 'PATCH', `/bookings/${id}`, { agent_fee: 999 });
    check('agent cannot set commission', (await call(owner, 'GET', `/bookings/${id}`)).body?.agent_fee == null);
    check('owner sets commission', (await call(owner, 'PATCH', `/bookings/${id}`, { agent_fee: 250 })).status === 200);
    check('admin sees commission', Number((await call(admin, 'GET', `/bookings/${id}`)).body?.agent_fee) === 250);
    check('credited agent sees commission', Number((await call(agent, 'GET', `/bookings/${id}`)).body?.agent_fee) === 250);
    const other = await call(agent2, 'GET', `/bookings/${id}`);
    check('other agent cannot see the booking or its commission', other.status === 404 || !('agent_fee' in (other.body || {})));
    check('admin cannot release commission (403)', (await call(admin, 'POST', `/bookings/${id}/commission-release`, { released: true })).status === 403);
    check('owner releases commission', !!(await call(owner, 'POST', `/bookings/${id}/commission-release`, { released: true })).body?.commission_released_at);
    const mine = await call(agent, 'GET', `/reports/my-commissions?month=${ci.slice(0, 7)}`);
    check('agent my-commissions counts the released fee', mine.status === 200 && mine.body.released >= 250 && mine.body.rows.some((r) => r.id === id));
    const [[done]] = await pool.query("SELECT id FROM bookings WHERE status = 'checked_out' AND agent_name IS NOT NULL AND commission_released_at IS NULL LIMIT 1");
    const late = await call(owner, 'PATCH', `/bookings/${done.id}`, { agent_fee: 175 });
    check('owner sets commission on a checked-out booking', late.status === 200 && Number(late.body?.agent_fee) === 175, JSON.stringify(late.body));
    const plain = await mk(owner, d.addDays(ci, 1), d.addDays(ci, 2), { status: 'confirmed', agent_name: 'MITCH' });
    check('unknown agent name kept as label', plain.body?.agent_id == null && plain.body?.agent_name === 'MITCH');
    // Review fixes: agent identity changes and ledger totals
    const moved = await call(admin, 'PATCH', `/bookings/${id}`, { agent_name: 'GAB' });
    check('admin cannot move a commissioned booking to another agent (403)', moved.status === 403, JSON.stringify(moved.body));
    const nofee = await mk(owner, d.addDays(ci, 2), d.addDays(ci, 3), { status: 'confirmed', agent_name: me.full_name });
    const cleared = await call(owner, 'PATCH', `/bookings/${nofee.body?.id}`, { agent_name: '' });
    check('clearing the agent removes the agent login credit', cleared.status === 200 && cleared.body?.agent_id == null, JSON.stringify(cleared.body));
    const cx = await mk(owner, d.addDays(ci, 3), d.addDays(ci, 4), { status: 'confirmed' });
    await call(owner, 'POST', `/bookings/${cx.body?.id}/status`, { status: 'cancelled' });
    const ledger = await call(owner, 'GET', `/bookings?month=${ci.slice(0, 7)}&limit=1`);
    const report = await call(owner, 'GET', `/reports/summary?month=${ci.slice(0, 7)}`);
    check('ledger totals match the sales report (cancelled excluded)',
      Math.abs(Number(ledger.body.totals.total_amount) - report.body.total_sales) < 0.01
      && Math.abs(Number(ledger.body.totals.balance) - report.body.balance_receivable) < 0.01,
      `${ledger.body.totals.total_amount} vs ${report.body.total_sales}`);
    const pages = await call(admin, 'GET', `/bookings?month=${ci.slice(0, 7)}&limit=1`);
    const all = await call(admin, 'GET', `/bookings?month=${ci.slice(0, 7)}&limit=200`);
    const sum = all.body.data.filter((b) => ['confirmed', 'checked_in', 'checked_out'].includes(b.status))
      .reduce((s, b) => s + Number(b.total_amount), 0);
    check('ledger totals cover every page', Math.abs(Number(pages.body.totals.total_amount) - sum) < 0.01);
    const early = await mk(owner, d.addDays(ci, 4), d.addDays(ci, 5), { status: 'confirmed' });
    const top = await call(admin, 'GET', `/bookings?month=${d.addDays(ci, 4).slice(0, 7)}&limit=5`);
    check('newest booking is listed first', top.body.data[0]?.id === early.body?.id,
      `top=${top.body.data[0]?.id} newest=${early.body?.id}`);
  }

  {
    const [[fut]] = await pool.query('SELECT COUNT(*) AS n FROM bookings WHERE created_at > LOCALTIMESTAMP');
    check('no booking is stamped as received in the future (newest-first stays true)', fut.n === 0, `${fut.n} rows`);
  }

  // ---------- commissions tab: inline fees, batch release -> one expense per agent ----------
  {
    const s = d.addMonths(`${d.addDays(base, 14).slice(0, 7)}-01`, 1); // whole test inside one month
    await pool.query('DELETE FROM bookings WHERE room_id = ? AND check_in >= ? AND check_in < ?', [room.id, s, d.addDays(s, 8)]);
    const tag = `Z${Date.now() % 100000}`;
    const A = `ALEX${tag}`; const B = `BETH${tag}`;
    const a1 = (await mk(owner, s, d.addDays(s, 1), { status: 'confirmed', agent_name: A })).body;
    const a2 = (await mk(owner, d.addDays(s, 1), d.addDays(s, 2), { status: 'confirmed', agent_name: A })).body;
    const a3 = (await mk(owner, d.addDays(s, 2), d.addDays(s, 3), { status: 'confirmed', agent_name: A })).body;
    const b1 = (await mk(owner, d.addDays(s, 3), d.addDays(s, 4), { status: 'confirmed', agent_name: B })).body;
    for (const [bk, fee] of [[a1, 100], [a2, 150], [b1, 70]]) await call(owner, 'PATCH', `/bookings/${bk?.id}`, { agent_fee: fee });
    const month = s.slice(0, 7);
    const list = await call(owner, 'GET', `/commissions?month=${month}&agent=${A}`);
    check('commissions list filters by agent', list.status === 200 && list.body.rows.length === 3 && list.body.rows.every((r) => r.agent_name === A),
      JSON.stringify(list.body).slice(0, 200));
    check('commissions totals match rows', list.body?.totals?.earned === 250 && list.body.totals.unpaid === 250 && list.body.totals.bookings === 3);
    check('commissions agent list includes both agents', [A, B].every((n) => list.body?.agents?.includes(n)));
    check('admin can view commissions', (await call(admin, 'GET', `/commissions?month=${month}`)).status === 200);
    check('agent cannot view commissions tab (403)', (await call(agent, 'GET', `/commissions?month=${month}`)).status === 403);
    check('admin cannot release from commissions tab (403)',
      (await call(admin, 'POST', '/commissions/release', { booking_ids: [a1.id], payment_method: 'cash' })).status === 403);
    const before = (await call(owner, 'GET', `/reports/summary?month=${d.today().slice(0, 7)}`)).body;
    const rel = await call(owner, 'POST', '/commissions/release', { booking_ids: [a1.id, a2.id, a3.id, b1.id], payment_method: 'gcash' });
    check('release all creates one expense per agent', rel.status === 200 && rel.body.expenses?.length === 2 && rel.body.released === 3,
      JSON.stringify(rel.body));
    const expA = rel.body.expenses?.find((e) => e.agent === A);
    const [[eA]] = await pool.query(
      `SELECT e.amount, e.payee, e.payment_method, c.code FROM expenses e JOIN expense_categories c ON c.id = e.category_id WHERE e.id = ?`, [expA?.id || 0]);
    check('combined expense is agent_commission with the summed fees', eA && Number(eA.amount) === 250 && eA.code === 'agent_commission'
      && eA.payee === A && eA.payment_method === 'gcash', JSON.stringify(eA));
    const after = (await call(owner, 'GET', `/reports/summary?month=${d.today().slice(0, 7)}`)).body;
    check('released commission shows in this month\'s expenses',
      Math.abs(after.agent_incentive_expense - before.agent_incentive_expense - 320) < 0.01, `${before.agent_incentive_expense} -> ${after.agent_incentive_expense}`);
    const again = await call(owner, 'POST', '/commissions/release', { booking_ids: [a1.id], payment_method: 'cash' });
    check('releasing an already released booking adds nothing', again.status === 200 && again.body.released === 0 && again.body.expenses.length === 0);
    check('fee locked once released (422)', (await call(owner, 'PATCH', `/bookings/${a1.id}`, { agent_fee: 999 })).status === 422);
    check('linked expense cannot be deleted from Expenses (409)', (await call(owner, 'DELETE', `/expenses/${expA?.id}`)).status === 409);
    check('linked expense cannot be edited from Expenses (409)', (await call(owner, 'PATCH', `/expenses/${expA?.id}`, { amount: 1 })).status === 409);
    await call(owner, 'POST', `/bookings/${a1.id}/commission-release`, { released: false });
    const [[eA2]] = await pool.query('SELECT amount FROM expenses WHERE id = ?', [expA?.id || 0]);
    check('un-release reduces the combined expense', eA2 && Number(eA2.amount) === 150, JSON.stringify(eA2));
    await call(owner, 'POST', `/bookings/${a2.id}/commission-release`, { released: false });
    const [[gone]] = await pool.query('SELECT COUNT(*) AS n FROM expenses WHERE id = ?', [expA?.id || 0]);
    check('un-releasing the last booking deletes the expense', gone.n === 0);
    const single = await call(owner, 'POST', `/bookings/${a1.id}/commission-release`, { released: true });
    const [[link]] = await pool.query('SELECT commission_expense_id AS x FROM bookings WHERE id = ?', [a1.id]);
    check('releasing from the booking panel also writes an expense', single.status === 200 && link.x != null);
    const unpaid = await call(owner, 'GET', `/commissions?month=${month}&agent=${A}&state=unpaid`);
    check('state filter shows only unpaid rows', unpaid.body?.rows?.length === 1 && unpaid.body.rows[0].id === a2.id, JSON.stringify(unpaid.body?.rows));
  }

  // ---------- sheet summary, deposits, target ----------
  {
    const month = d.today().slice(0, 7);
    const s = (await call(admin, 'GET', `/reports/summary?month=${month}`)).body;
    check('summary: total sales = collected + balance', s && Math.abs(s.total_sales - (s.total_cash_collected + s.balance_receivable)) < 0.01, JSON.stringify(s));
    check('summary: cash on hand = less expenses - bank', s && Math.abs(s.cash_on_hand - (s.cash_less_expenses - s.cash_in_bank)) < 0.01);
    check('agent cannot read summary (403)', (await call(agent, 'GET', `/reports/summary?month=${month}`)).status === 403);
    check('admin cannot record deposit (403)', (await call(admin, 'POST', '/reports/deposits', { deposit_date: d.today(), amount: 100 })).status === 403);
    check('admin cannot change target (403)', (await call(admin, 'PUT', '/reports/target', { amount: 1 })).status === 403);
    const dep = await call(owner, 'POST', '/reports/deposits', { deposit_date: d.today(), amount: 1234, notes: 'Smoke deposit' });
    check('owner records deposit', dep.status === 201);
    const s2 = (await call(owner, 'GET', `/reports/summary?month=${month}`)).body;
    check('deposit moves cash to bank', Math.abs(s2.cash_in_bank - s.cash_in_bank - 1234) < 0.01 && Math.abs(s.cash_on_hand - s2.cash_on_hand - 1234) < 0.01);
    check('owner deletes deposit', (await call(owner, 'DELETE', `/reports/deposits/${dep.body.id}`)).status === 200);
    check('owner sets target', (await call(owner, 'PUT', '/reports/target', { amount: 210000 })).status === 200
      && (await call(owner, 'GET', `/reports/summary?month=${month}`)).body.target_sales === 210000);
    const empty = (await call(owner, 'GET', '/reports/summary?month=1999-01')).body;
    check('empty month is all zeros', empty.total_sales === 0 && empty.cash_on_hand === 0 && empty.target_pct === 0);
  }

  // ---------- admin is finance-only; holiday rates and minimum nights need the owner ----------
  {
    check('admin cannot create bookings (403)', (await mk(admin, d.addDays(base, 60), d.addDays(base, 61))).status === 403);
    check('admin cannot open inquiries (403)', (await call(admin, 'GET', '/inquiries')).status === 403);
    check('admin cannot open availability (403)', (await call(admin, 'GET', '/rooms/availability')).status === 403);
    check('admin cannot record payments (403)', (await call(admin, 'POST', `/bookings/${first.body.id}/payments`, { amount: 1, method: 'cash' })).status === 403);
    check('admin still sees the bookings ledger', (await call(admin, 'GET', '/bookings?limit=1')).status === 200);
    check('agent cannot open rates (403)', (await call(agent, 'GET', '/rates')).status === 403);

    const hd = d.addDays(d.today(), 120 + Math.floor(Math.random() * 100)); // inside the 365-day booking window; holiday nights hd, hd+1
    await pool.query('DELETE FROM bookings WHERE room_id = ? AND check_in >= ? AND check_in < ?', [room.id, d.addDays(hd, -1), d.addDays(hd, 4)]);
    const priceOf = async () => (await call(owner, 'GET', `/bookings/check-availability?room_id=${room.id}&check_in=${hd}&check_out=${d.addDays(hd, 3)}`)).body.quote;
    const before = await priceOf();
    const req1 = await call(admin, 'POST', '/rates/holiday', { name: 'Smoke Holiday', start_date: hd, end_date: d.addDays(hd, 1), amount: 300, room_ids: [room.id] });
    check('admin requests a holiday rate (pending)', req1.status === 201 && req1.body.status === 'pending', JSON.stringify(req1.body));
    check('pending holiday rate does not change prices', (await priceOf()).total === before.total);
    check('admin cannot approve (403)', (await call(admin, 'POST', `/rates/${req1.body.id}/decision`, { decision: 'approve' })).status === 403);
    check('owner sees the pending count', (await call(owner, 'GET', '/rates/pending-count')).body.pending >= 1);
    check('owner approves', (await call(owner, 'POST', `/rates/${req1.body.id}/decision`, { decision: 'approve' })).body?.status === 'approved');
    const after = await priceOf();
    check('approved holiday rate adds 300 per holiday night', after.holiday_charge === 600 && after.total > before.total, JSON.stringify(after));
    const hb = await mk(owner, hd, d.addDays(hd, 1), { status: 'confirmed' });
    check('booking stores the holiday charge', Number(hb.body?.holiday_charge) === 300, JSON.stringify(hb.body));
    const pubQ = await call(null, 'GET', `/public/search?stay_type=22h&date=${d.addDays(hd, 1)}&nights=1&guests=1`);
    check('guest site shows the holiday price', pubQ.body.rooms?.find((r) => r.id === room.id)?.quote?.holiday_charge === 300);
    check('decided request cannot be decided again (409)', (await call(owner, 'POST', `/rates/${req1.body.id}/decision`, { decision: 'reject' })).status === 409);
    check('owner switches it off', (await call(owner, 'POST', `/rates/${req1.body.id}/off`)).body?.status === 'off');
    check('switched-off rate no longer counts', (await priceOf()).holiday_charge === 0);
    const req2 = await call(admin, 'POST', '/rates/holiday', { name: 'Smoke Reject', start_date: hd, end_date: hd, amount: 100 });
    check('owner rejects a request', (await call(owner, 'POST', `/rates/${req2.body.id}/decision`, { decision: 'reject' })).body?.status === 'rejected');
    check('past dates are refused (422)', (await call(admin, 'POST', '/rates/holiday', { name: 'Old', start_date: '2001-01-01', end_date: '2001-01-02', amount: 100 })).status === 422);
    await call(owner, 'POST', `/bookings/${hb.body?.id}/status`, { status: 'cancelled' });

    const mn = await call(admin, 'POST', '/rates/min-nights', { min_nights: 2 });
    check('admin requests minimum 2 nights (pending)', mn.status === 201 && mn.body.status === 'pending');
    const tryShort = () => call(null, 'GET', `/public/search?stay_type=22h&date=${hd}&nights=1&guests=1`);
    check('pending minimum is not enforced', (await tryShort()).status === 200);
    await call(owner, 'POST', `/rates/${mn.body.id}/decision`, { decision: 'approve' });
    check('approved minimum blocks a 1-night guest search (422)', (await tryShort()).status === 422);
    check('approved minimum blocks 12-hour stays (422)', (await call(null, 'GET', `/public/search?stay_type=12h&date=${hd}&time=10:00&guests=1`)).status === 422);
    check('2 nights is allowed', (await call(null, 'GET', `/public/search?stay_type=22h&date=${hd}&nights=2&guests=1`)).status === 200);
    check('agent cannot book 1 night (422)', (await mk(agent, hd, d.addDays(hd, 1))).status === 422);
    const ownerShort = await mk(owner, d.addDays(hd, 2), d.addDays(hd, 3), { status: 'confirmed' });
    check('owner can still book 1 night', ownerShort.status === 201, JSON.stringify(ownerShort.body));
    await call(owner, 'POST', `/bookings/${ownerShort.body?.id}/status`, { status: 'cancelled' });
    const reset = await call(owner, 'POST', '/rates/min-nights', { min_nights: 0 });
    check('owner change applies at once', reset.body?.status === 'approved' && (await tryShort()).status === 200);
    await pool.query("DELETE FROM rate_rules WHERE name IN ('Smoke Holiday', 'Smoke Reject') OR (kind = 'min_nights' AND id IN (?, ?))", [mn.body.id, reset.body.id]);
  }

  // ---------- ETA window, monthly stays, discounts, extensions ----------
  {
    const x = d.addDays(d.today(), 60 + Math.floor(Math.random() * 20));
    await pool.query('DELETE FROM bookings WHERE room_id = ? AND check_out > ? AND check_in < ?', [room.id, `${x} 00:00:00`, `${d.addDays(x, 45)} 00:00:00`]);
    const rate = Number((await call(owner, 'GET', '/rooms')).body.find((r) => r.id === room.id).rate_per_night);
    const cancel = (id) => call(owner, 'POST', `/bookings/${id}/status`, { status: 'cancelled' });

    const eta = await mk(owner, `${x}T10:00`, `${d.addDays(x, 1)}T09:00`, { status: 'confirmed', eta_hours: 1 });
    check('ETA booking: 1 night price, late window not charged', eta.status === 201 && Number(eta.body.total_amount) === rate && eta.body.eta_hours === 1, JSON.stringify(eta.body));
    check('ETA window holds the room until the latest check-out', (await mk(agent, `${d.addDays(x, 1)}T08:30`, `${d.addDays(x, 2)}T06:30`)).status === 409);

    const mStart = d.addDays(x, 3);
    const mEnd = `${d.addDays(mStart, 30)}T12:00`;
    await call(owner, 'PATCH', `/rooms/${room.id}`, { rate_monthly: null });
    check('monthly needs a monthly rate (422)', (await mk(agent, `${mStart}T14:00`, mEnd, { stay_type: 'monthly' })).status === 422);
    check('admin cannot set the monthly rate (403)', (await call(admin, 'PATCH', `/rooms/${room.id}`, { rate_monthly: 20000 })).status === 403);
    await call(owner, 'PATCH', `/rooms/${room.id}`, { rate_monthly: 20000 });
    const avail = (await call(agent, 'GET', `/bookings/check-availability?room_id=${room.id}&check_in=${mStart}T14:00&check_out=${mEnd}&stay_type=monthly`)).body;
    check('monthly quote uses the monthly rate', avail.quote?.total === 20000 && avail.quote?.stay_type === 'monthly', JSON.stringify(avail.quote));
    const mon = await mk(agent, `${mStart}T14:00`, mEnd, { stay_type: 'monthly', discount_amount: 1000, discount_reason: 'Long stay' });
    check('agent monthly booking at the monthly rate', mon.status === 201 && mon.body.stay_type === 'monthly' && Number(mon.body.total_amount) === 20000, JSON.stringify(mon.body));
    check('agent discount waits for the owner (full price kept)', mon.body?.discount_status === 'pending' && Number(mon.body.discount_amount) === 1000);
    const appr = (await call(owner, 'GET', '/bookings/approvals')).body;
    check('owner sees the discount in approvals', appr.discounts?.some((b) => b.id === mon.body.id));
    check('agent cannot open approvals (403)', (await call(agent, 'GET', '/bookings/approvals')).status === 403);
    check('admin cannot approve a discount (403)', (await call(admin, 'POST', `/bookings/${mon.body.id}/discount-decision`, { decision: 'approve' })).status === 403);
    const dOk = await call(owner, 'POST', `/bookings/${mon.body.id}/discount-decision`, { decision: 'approve' });
    check('owner approves: total drops by the discount', Number(dOk.body?.total_amount) === 19000 && dOk.body.discount_status === 'approved', JSON.stringify(dOk.body));
    check('decided discount cannot be decided again (409)', (await call(owner, 'POST', `/bookings/${mon.body.id}/discount-decision`, { decision: 'reject' })).status === 409);
    await cancel(mon.body.id);

    const od = await mk(owner, `${mStart}T14:00`, `${d.addDays(mStart, 1)}T12:00`, { status: 'confirmed', discount_amount: 200, discount_reason: 'Regular' });
    check("owner's own discount applies at once", od.body?.discount_status === 'approved' && Number(od.body.total_amount) === rate - 200, JSON.stringify(od.body));
    await cancel(od.body.id);

    const ext = await call(owner, 'POST', `/bookings/${eta.body.id}/extend`, { hours: 2 });
    check('owner extends 2 hours: applied, +2 x extension fee', ext.status === 201 && ext.body.extension.status === 'approved'
      && Number(ext.body.booking.total_amount) === rate + 300 && ext.body.booking.check_out.endsWith('11:00:00'), JSON.stringify(ext.body));

    const y = d.addDays(x, 36);
    const ab = await mk(agent, `${y}T14:00`, `${d.addDays(y, 1)}T12:00`);
    check('agent cannot extend a pending booking (409)', (await call(agent, 'POST', `/bookings/${ab.body.id}/extend`, { hours: 24 })).status === 409);
    await call(owner, 'POST', `/bookings/${ab.body.id}/status`, { status: 'confirmed' });
    const ae = await call(agent, 'POST', `/bookings/${ab.body.id}/extend`, { hours: 24 });
    check('agent extension waits for the owner (price unchanged)', ae.status === 201 && ae.body.extension.status === 'pending'
      && Number(ae.body.booking.total_amount) === rate, JSON.stringify(ae.body));
    check('pending extension holds the room', (await mk(owner, `${d.addDays(y, 1)}T14:00`, `${d.addDays(y, 2)}T12:00`)).status === 409);
    check('second extension while one waits (409)', (await call(agent, 'POST', `/bookings/${ab.body.id}/extend`, { hours: 2 })).status === 409);
    check('menu count includes the extension', (await call(owner, 'GET', '/rates/pending-count')).body.extensions >= 1);
    const eOk = await call(owner, 'POST', `/bookings/extensions/${ae.body.extension.id}/decision`, { decision: 'approve' });
    check('owner approves the extension: +1 night', Number(eOk.body?.booking?.total_amount) === rate * 2 && eOk.body.booking.nights === 2, JSON.stringify(eOk.body));
    const ae2 = await call(agent, 'POST', `/bookings/${ab.body.id}/extend`, { hours: 2 });
    const eNo = await call(owner, 'POST', `/bookings/extensions/${ae2.body.extension.id}/decision`, { decision: 'reject' });
    check('rejected extension gives the hours back', eNo.body?.booking?.check_out === `${d.addDays(y, 2)} 12:00:00`, JSON.stringify(eNo.body));
    const detail = (await call(agent, 'GET', `/bookings/${ab.body.id}`)).body;
    check('booking detail lists its extensions', detail.extensions?.length === 2);
    await cancel(ab.body.id); await cancel(eta.body.id);
    await call(owner, 'PATCH', `/rooms/${room.id}`, { rate_monthly: null });
  }

  // ---------- user management ----------
  const uname = `agent_${Date.now().toString(36)}`;
  const nu = await call(sa, 'POST', '/users', { full_name: 'Temp Agent', username: uname, email: `${uname}@sleephometel.test`, role: 'agent', password: 'TempPass123' });
  check('superadmin creates agent', nu.status === 201);
  await call(sa, 'PATCH', `/users/${nu.body.id}/status`, { is_active: false });
  const deact = await call(null, 'POST', '/auth/login', { identifier: uname, password: 'TempPass123' });
  check('deactivated user cannot sign in (403)', deact.status === 403);

  // cleanup the test rows (and the receipt images of the test bookings)
  await pool.query("DELETE FROM stored_files WHERE id IN (SELECT pp.image_file FROM payment_proofs pp JOIN bookings b ON b.id = pp.booking_id WHERE b.guest_name = 'Online Guest')");
  await pool.query("DELETE FROM bookings WHERE guest_name IN ('Smoke Test', 'Guest Inquiry', 'Online Guest')");
  await pool.query("DELETE FROM inquiries WHERE guest_name IN ('Guest Inquiry', 'Asker')");
  await pool.query('DELETE FROM users WHERE id = ?', [nu.body.id]);

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  await pool.end();
  process.exit(failures ? 1 : 0);
}

main().catch(async (e) => { console.error(e); await pool.end(); process.exit(1); });
