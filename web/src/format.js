const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });
const pesoExact = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 });

export const money = (n) => peso.format(Number(n || 0));
export const moneyExact = (n) => pesoExact.format(Number(n || 0));
export const compactMoney = (n) => {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1e6) return `₱${(v / 1e6).toFixed(1)}M`;
  if (Math.abs(v) >= 1e3) return `₱${(v / 1e3).toFixed(0)}k`;
  return `₱${v.toFixed(0)}`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-11-22 14:00:00' -> 'Nov 22, 2026' */
export const fmtDate = (s) => {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${MONTHS[Number(m) - 1]} ${Number(d)}, ${y}`;
};
export const fmtShort = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}` : '');
export const fmtTime = (s) => {
  if (!s || s.length < 16) return '';
  const [h, mi] = s.slice(11, 16).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(mi).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
/** '12 hours' for a short stay, otherwise 'N nights' */
export const stayLabel = (b) => (b.stay_type === '12h' ? '12 hours'
  : b.stay_type === 'monthly' ? `Monthly · ${b.nights} nights` : `${b.nights} night${b.nights === 1 ? '' : 's'}`);
export const fmtDateTime = (s) => `${fmtDate(s)} · ${fmtTime(s)}`;

/** The hotel's timezone: every date and time in the app is Philippine time, whatever the device clock says. */
export const HOTEL_TZ = 'Asia/Manila';
/** Hotel-local wall clock as 'YYYY-MM-DD HH:MM'. */
export const nowStr = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: HOTEL_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};
export const todayStr = () => nowStr().slice(0, 10);
/** 'Thu, Nov 27' */
export const fmtDay = (s) => {
  if (!s) return '';
  const d = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};
/** 12:00 -> '12:00 NN', 00:00 -> '12:00 MN' (as Filipino hotels write it) */
export const fmtClock = (s) => {
  const t = fmtTime(s);
  if (s && s.slice(11, 16) === '12:00') return '12:00 NN';
  if (s && s.slice(11, 16) === '00:00') return '12:00 MN';
  return t;
};
export const hourLabel = (h) => fmtClock(`2000-01-01 ${String(h).padStart(2, '0')}:00`);
export const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** 'YYYY-MM-DD HH:MM' (or with T) moved by h hours -> 'YYYY-MM-DD HH:MM' */
export const addHoursStr = (s, h) => {
  const d = new Date(`${s.slice(0, 10)}T${s.slice(11, 16)}:00Z`);
  return new Date(d.getTime() + h * 3600000).toISOString().slice(0, 16).replace('T', ' ');
};
/** A time, or an ETA range when the guest may arrive up to `eta` hours later: '10:00 AM – 11:00 AM' */
export const fmtRange = (s, eta = 0) => (Number(eta) > 0 ? `${fmtClock(s)} – ${fmtClock(addHoursStr(s, Number(eta)))}` : fmtClock(s));
/** Check-out shown for a booking: stored check_out includes the ETA window, so the range ends there */
export const checkOutRange = (b) => fmtRange(Number(b.eta_hours) > 0 ? addHoursStr(b.check_out, -Number(b.eta_hours)) : b.check_out, b.eta_hours);
export const TERMS = [
  'Down payment is NON-REFUNDABLE.',
  'No adjustments to the check-in / check-out time.',
  'Priority goes to guests who paid a down payment.',
  'No moving or rescheduling of the booking.',
];
export const daysBetween =(a, b) => Math.round((new Date(`${b.slice(0, 10)}T00:00:00Z`) - new Date(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);

export const STATUS = {
  pending: { label: 'Pending', tone: 'amber' },
  confirmed: { label: 'Confirmed', tone: 'purple' },
  checked_in: { label: 'Checked-In', tone: 'green' },
  checked_out: { label: 'Checked-Out', tone: 'gray' },
  cancelled: { label: 'Cancelled', tone: 'red' },
  no_show: { label: 'No-Show', tone: 'red' },
};
export const PAYMENT = {
  unpaid: { label: 'Unpaid', tone: 'red' },
  partial: { label: 'Partial', tone: 'amber' },
  paid: { label: 'Paid', tone: 'green' },
  refunded: { label: 'Refunded', tone: 'gray' },
};
export const SOURCES = { walk_in: 'Walk-in', agent: 'Agent', inquiry: 'Inquiry', phone: 'Phone', online: 'Online', other: 'Other' };
export const METHODS = { cash: 'Cash', gcash: 'GCash', maya: 'Maya', bank_transfer: 'Bank transfer', card: 'Card', check: 'Check', other: 'Other' };
export const EXPENSE_CATS = {
  general: { label: 'General', color: '#1b2a6b', subs: ['Laundry', 'Metro', 'Door accessories', 'Cleaning supplies'] },
  food: { label: 'Food', color: '#b8860b', subs: ['Snack', 'Lunch', 'Water'] },
  utilities: { label: 'Bills & Utilities', color: '#34479a', subs: ['Electricity', 'Water', 'Internet', 'LPG'] },
  salary: { label: 'Salary', color: '#8a6408', subs: ['Wages', 'Allowance'], ownerOnly: true },
  agent_commission: { label: 'Agent Commission', color: '#c9d1ee', subs: ['Commission release'], ownerOnly: true },
};

/* ---------- Spreadsheet-style helpers ---------- */
export const stayShort = (b) => (b.stay_type === '12h' ? '12 HRS' : b.stay_type === 'monthly' ? 'MONTHLY' : `${b.nights}N`);
export const thisMonth = () => todayStr().slice(0, 7);
export const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
export const shiftMonthStr = (m, n) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
/** Same rule as the API's commissionState. */
export const commissionState = (b) => (b.agent_fee == null ? 'Not set' : b.commission_released_at ? 'Released' : 'Unpaid');
export const COMMISSION_TONE = { 'Not set': 'gray', Unpaid: 'amber', Released: 'green' };
