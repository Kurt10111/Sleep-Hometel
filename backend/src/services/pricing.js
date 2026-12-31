/**
 * Stay windows and prices. The server is the only place a stay is turned into exact
 * check-in / check-out times and a total, so the guest site, staff screens and the
 * database always agree (and a client can never under-quote itself).
 *
 * Stay types
 *   Check-in is flexible: the guest picks the hour (overnight defaults to 2:00 PM).
 *   22h (overnight): check-out 22 h after check-in, +24 h per extra night  (22 h, 46 h, ...)
 *   12h (short):     check-out exactly 12 h after check-in
 *   custom (longer): the guest picks both check-in and check-out date and time
 *
 * Price
 *   base      = 12-hour rate, or 22-hour rate x nights
 *   extension = hours beyond the paid window x extension fee (staff-entered custom times)
 *   extras    = per extra guest above the room's standard occupancy, ONCE for the whole stay:
 *               full set (bed, pillow, blanket) or no beddings
 *   pets      = small pets only, per pet, ONCE for the whole stay
 *   holiday   = approved holiday rates: + amount for each night inside the rule's dates
 *               (a 12h stay pays it once for its check-in date); overlapping rules use the bigger amount
 *   discount  = long-stay discount: long_stay_discount_percent off the room charge (base + holiday)
 *               when the stay is long_stay_min_nights nights or more (both set by the superadmin)
 */
const { pool } = require('../config/db');
const { addDays, addHours, hoursBetween } = require('../utils/dates');

const CHECK_IN_TIME = '14:00';
const CHECK_OUT_TIME = '12:00';
const MONTH_NIGHTS = 30; // a monthly stay is 30 nights at the room's monthly rate
const MAX_ETA_HOURS = 3; // "or as late as" window after the ETA
const FEE_KEYS = ['extra_pax_fee', 'extra_bedding_fee', 'extension_hour_fee', 'security_deposit', 'pet_fee',
  'long_stay_discount_percent', 'long_stay_min_nights', 'min_nights'];
const DEFAULT_FEES = {
  extra_pax_fee: 150, extra_bedding_fee: 280, extension_hour_fee: 150, security_deposit: 200, pet_fee: 150,
  long_stay_discount_percent: 10, long_stay_min_nights: 3, min_nights: 0,
};

async function getFees(conn = pool) {
  const [rows] = await conn.query('SELECT setting_key, setting_value FROM settings WHERE setting_key IN (?)', [FEE_KEYS]);
  const fees = { ...DEFAULT_FEES };
  for (const r of rows) if (Number.isFinite(Number(r.setting_value))) fees[r.setting_key] = Number(r.setting_value);
  return fees;
}

/** Most guests a room can take (standard occupancy when no larger capacity is set). */
const capacityOf = (room) => Math.max(room.max_occupancy, room.max_capacity || 0);

/**
 * Exact window for a guest's choice. `date` is YYYY-MM-DD, `time` HH:MM (overnight defaults to 14:00).
 * custom: `out_date` + `out_time` give the check-out the guest picked.
 */
function stayWindow({ stay_type, date, time, nights = 1, out_date, out_time, eta_hours = 0 }) {
  const check_in = `${date} ${time || CHECK_IN_TIME}:00`;
  const late = Math.max(0, Math.min(MAX_ETA_HOURS, Number(eta_hours) || 0));
  let check_out;
  if (stay_type === 'custom') check_out = `${out_date} ${out_time || CHECK_OUT_TIME}:00`;
  else if (stay_type === '12h') check_out = addHours(check_in, 12);
  else if (stay_type === 'monthly') check_out = addHours(check_in, 24 * MONTH_NIGHTS - 2);
  else check_out = addHours(check_in, 22 + 24 * (Math.max(1, nights) - 1));
  // ETA window: the guest may arrive up to `late` hours after check-in, so the room is held that much longer
  return { check_in, check_out: late ? addHours(check_out, late) : check_out };
}

/** Check-out moved later by whole hours or nights (extend stay). */
function extendCheckOut(checkOut, { hours = 0, nights = 0 }) {
  return addHours(checkOut, (Number(hours) || 0) + 24 * (Number(nights) || 0));
}

/** Total after an approved peso discount (never below zero). */
const withDiscount = (total, discount) => Math.max(0, Math.round((Number(total) - (Number(discount) || 0)) * 100) / 100);

/**
 * Price a stay in `room` from exact datetimes.
 * @returns {{stay_type, nights, hours, extension_hours, base, extension, extra_guests, extra_bedding, extras, total, deposit, fees}}
 */
/** Holiday charge for a stay: the biggest matching rule amount for each night (or once for a 12h stay). */
function holidayCharge(stay_type, nights, check_in, surcharges = []) {
  if (!surcharges.length) return 0;
  const first = check_in.slice(0, 10);
  const dates = stay_type === '12h' ? [first] : Array.from({ length: nights }, (_, i) => addDays(first, i));
  return dates.reduce((sum, d) => sum + Math.max(0, ...surcharges.filter((r) => r.start_date <= d && d <= r.end_date).map((r) => Number(r.amount))), 0);
}

function quote(room, { check_in, check_out, guests_count = 1, extra_bedding = 0, pets = 0, eta_hours = 0, monthly = false }, fees = DEFAULT_FEES, surcharges = []) {
  // The ETA window holds the room but is not charged: price from the ETA to the ETA-based check-out
  const late = Math.max(0, Math.min(MAX_ETA_HOURS, Number(eta_hours) || 0));
  const hours = Math.round((hoursBetween(check_in, check_out) - late) * 100) / 100;
  const rateMonth = monthly && room.rate_monthly ? Number(room.rate_monthly) : null;
  const rate22 = Number(room.rate_per_night);
  const rate12 = room.rate_12h ? Number(room.rate_12h) : null;
  const extFee = fees.extension_hour_fee;

  let stay_type;
  let nights;
  let base;
  let extension_hours = 0;
  if (rate12 && hours <= 12) {
    stay_type = '12h'; nights = 0; base = rate12;
  } else {
    // 22 h = 1 night, 46 h = 2 nights, ... ; hours past the paid window are charged as extension
    nights = Math.max(1, Math.floor((hours + 2) / 24));
    extension_hours = Math.max(0, Math.ceil(hours - (nights * 24 - 2) - 1e-9));
    base = nights * rate22;
    stay_type = '22h';
    if (rateMonth && nights >= MONTH_NIGHTS) {
      // Monthly: the monthly rate covers 30 nights; extra nights at the nightly rate
      stay_type = 'monthly'; base = rateMonth + (nights - MONTH_NIGHTS) * rate22;
    }
    // A 12h stay plus a few extension hours can be cheaper than a full night
    if (rate12 && nights === 1 && hours < 22) {
      const shortExt = Math.ceil(hours - 12 - 1e-9);
      if (rate12 + shortExt * extFee < base + extension_hours * extFee) {
        stay_type = '12h'; nights = 0; base = rate12; extension_hours = shortExt;
      }
    }
  }
  const extension = extension_hours * extFee;
  const extra_guests = Math.max(0, guests_count - room.max_occupancy);
  const bedding = Math.min(Math.max(0, extra_bedding), extra_guests);
  const extras = (bedding * fees.extra_bedding_fee + (extra_guests - bedding) * fees.extra_pax_fee);
  const petCount = Math.max(0, Math.floor(Number(pets) || 0));
  const pet_charge = petCount * fees.pet_fee;
  const pct = Math.min(Math.max(Number(fees.long_stay_discount_percent) || 0, 0), 90);
  const minNights = Math.max(Number(fees.long_stay_min_nights) || 0, 1);
  const discount_percent = stay_type === '22h' && pct > 0 && nights >= minNights ? pct : 0;
  const holiday_charge = stay_type === 'monthly' ? 0 : holidayCharge(stay_type, nights, check_in, surcharges);
  const discount = Math.round((base + holiday_charge) * discount_percent / 100);
  return {
    stay_type, nights, hours, extension_hours, base, holiday_charge, extension,
    extra_guests, extra_bedding: bedding, extras, pets: petCount, pet_charge, discount, discount_percent,
    total: base + holiday_charge + extension + extras + pet_charge - discount,
    deposit: fees.security_deposit,
    rate: stay_type === '12h' ? rate12 : rate22, eta_hours: late,
  };
}

module.exports = { MONTH_NIGHTS, MAX_ETA_HOURS, extendCheckOut, withDiscount, CHECK_IN_TIME, CHECK_OUT_TIME, DEFAULT_FEES, getFees, capacityOf, stayWindow, quote };
