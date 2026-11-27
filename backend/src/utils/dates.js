// All date math is done on 'YYYY-MM-DD' / 'YYYY-MM-DD HH:MM:SS' strings so the server's own
// timezone never shifts a booking. "Now" and "today" are always the hotel's local time.
const env = require('../config/env');

const TZ = env.timezone || 'Asia/Manila';
const DT_RE = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

function isValidDate(d) {
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

/** '2026-11-25' | '2026-11-25T14:00' -> '2026-11-25 14:00:00' (or null if invalid). */
function toSqlDateTime(value, defaultTime = '14:00') {
  if (!value) return null;
  const m = String(value).trim().match(DT_RE);
  if (!m || !isValidDate(m[1])) return null;
  if (m[2] === undefined) return `${m[1]} ${defaultTime}:00`;
  const [h, mi, s = '00'] = [m[2], m[3], m[4]];
  if (Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return null;
  return `${m[1]} ${h}:${mi}:${s}`;
}

const datePart = (dt) => String(dt).slice(0, 10);
const toUTC = (d) => new Date(`${datePart(d)}T00:00:00Z`);
const fmt = (date) => date.toISOString().slice(0, 10);
const sqlToMs = (dt) => Date.parse(`${String(dt).slice(0, 10)}T${String(dt).slice(11, 19) || '00:00:00'}Z`);
const msToSql = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

function addDays(d, n) { const x = toUTC(d); x.setUTCDate(x.getUTCDate() + n); return fmt(x); }
function addMonths(d, n) { const x = toUTC(d); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); return fmt(x); }
function daysBetween(a, b) { return Math.round((toUTC(b) - toUTC(a)) / 86400000); }
/** '2026-11-25 20:00:00' + 12 -> '2026-11-26 08:00:00' */
function addHours(dt, h) { return msToSql(sqlToMs(dt) + h * 3600000); }
/** Exact hours between two SQL datetimes. */
function hoursBetween(a, b) { return (sqlToMs(b) - sqlToMs(a)) / 3600000; }

/** Nights charged for a stay. Same-day (day-use) stays are charged as one night. */
function nightsBetween(checkIn, checkOut) { return Math.max(1, daysBetween(checkIn, checkOut)); }

function startOfWeek(d) { const x = toUTC(d); const dow = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - dow); return fmt(x); } // Monday
function startOfMonth(d) { return `${datePart(d).slice(0, 7)}-01`; }
function startOfYear(d) { return `${datePart(d).slice(0, 4)}-01-01`; }

/** Hotel-local wall clock: '2026-11-23 15:04:05' */
function now() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}
function today() { return now().slice(0, 10); }

module.exports = {
  TZ, isValidDate, toSqlDateTime, datePart, addDays, addMonths, addHours, hoursBetween, daysBetween, nightsBetween,
  startOfWeek, startOfMonth, startOfYear, now, today,
};
