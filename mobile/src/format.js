const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const money = (n) => `₱${Math.round(Number(n || 0)).toLocaleString('en-US')}`;
export const compactMoney = (n) => {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1e6) return `₱${(v / 1e6).toFixed(1)}M`;
  if (Math.abs(v) >= 1e3) return `₱${(v / 1e3).toFixed(0)}k`;
  return `₱${v.toFixed(0)}`;
};
export const fmtDate = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}, ${s.slice(0, 4)}` : '');
export const fmtShort = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}` : '');
export const fmtTime = (s) => {
  if (!s || s.length < 16) return '';
  const [h, m] = s.slice(11, 16).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

// Hotel time is Philippine time (UTC+8, no daylight saving), whatever the phone is set to.
export const todayStr = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
export const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a, b) => Math.round((new Date(`${b.slice(0, 10)}T00:00:00Z`) - new Date(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000);
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
export const dow = (s) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${s}T00:00:00Z`).getUTCDay()];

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
export const METHODS = { cash: 'Cash', gcash: 'GCash', bank_transfer: 'Bank', card: 'Card', other: 'Other' };
export const EXPENSE_CATS = {
  general: { label: 'General', color: '#1b2a6b' },
  food: { label: 'Food', color: '#b8860b' },
  utilities: { label: 'Bills & Utilities', color: '#34479a' },
  salary: { label: 'Salary', color: '#8a6408' },
  agent_commission: { label: 'Agent Commission', color: '#c9d1ee' },
};
