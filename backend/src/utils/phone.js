const { z } = require('zod');

// Philippine mobile numbers: 09XXXXXXXXX (11 digits) or 639XXXXXXXXX (12 digits).
const PH_MOBILE = /^(?:09\d{9}|639\d{9})$/;
const MESSAGE = 'Enter a Philippine mobile number: 11 digits starting with 09, or 12 digits starting with 639';

const strip = (v) => (typeof v === 'string' ? v.replace(/[\s-]/g, '') : v);

/** Required number (guest booking and inquiries). Spaces and dashes are dropped. */
const guestPhone = z.preprocess(strip, z.string({ required_error: 'Enter your mobile number' }).regex(PH_MOBILE, MESSAGE));

/** Optional number (staff bookings): empty or null means none; anything typed must be valid. */
const optionalPhone = z.preprocess(
  (v) => (v === '' ? null : strip(v)),
  z.string().regex(PH_MOBILE, MESSAGE).nullable().optional(),
);

module.exports = { PH_MOBILE, guestPhone, optionalPhone };
