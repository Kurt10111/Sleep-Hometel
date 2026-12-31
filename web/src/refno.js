/**
 * Finds the payment reference number in the text read from a receipt screenshot.
 * Works for GCash ("Ref No. 1012 345 678901"), Maya ("Reference ID ...") and bank/InstaPay
 * ("Transaction Ref. No.: FT24365ABCD"). Returns { ref, sure } or null.
 *   sure = true  when the number sat next to a reference label
 *   sure = false when it is only the longest long number on the receipt (the guest should check it)
 */

// "Ref No.", "Ref. No:", "Reference ID", "Reference Number", "Trace No.", "Transaction Ref. No.:"
const LABEL = /\b(?:ref(?:erence)?|trace|transaction|txn)\b\.?(?:\s*ref(?:erence)?\b\.?)?(?:\s*(?:no|number|num|id|code|#)\b\.?)?\s*[:#]?\s*/i;
const PHONE = /^(?:0?9\d{9}|639\d{9})$/;

const digits = (s) => (s.match(/\d/g) || []).length;

/** In a mostly-numeric reference, letters OCR often confuses with digits are turned back into digits. */
function fixMisreads(ref) {
  if (digits(ref) / ref.length < 0.7) return ref;
  return ref.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
}

const usable = (ref) => /^[A-Z0-9]{6,40}$/.test(ref) && digits(ref) >= 4;

/** Reads the reference from the start of `s`: digit groups like "1012 345 678901", stopping at words like "Dec". */
function grab(s) {
  const parts = [];
  for (const raw of (s || '').trim().split(/\s+/)) {
    const g = raw.replace(/[.,;)]+$/, '');
    if (!/^[A-Za-z0-9|-]+$/.test(g)) break;
    const hasDigit = /[\d|]/.test(g) || (/^[A-Za-z0-9]+$/.test(g) && /[OolISBZ]/.test(g) && /\d/.test(g));
    if (!hasDigit) {
      // A short code in capitals may lead a bank reference ("FT 24365ABCD"); any other word ends it
      if (!parts.length && /^[A-Z]{1,4}$/.test(g)) { parts.push(g); continue; }
      break;
    }
    parts.push(g);
    if (g !== raw) break; // trailing punctuation ended the number
  }
  if (!parts.length) return null;
  const ref = fixMisreads(parts.join('').replace(/-/g, '')).toUpperCase();
  return usable(ref) ? ref : null;
}

export function findReference(text) {
  if (!text) return null;
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(LABEL);
    if (!m) continue;
    const rest = lines[i].slice(m.index + m[0].length);
    const ref = rest.trim() ? grab(rest) : grab(lines[i + 1]);
    if (ref) return { ref, sure: true };
  }

  // No label found: the longest 10-16 digit number that is not a mobile number
  let best = null;
  for (const m of String(text).matchAll(/(?<![\d+])\d(?:[ ]?\d){9,15}(?!\d)/g)) {
    const n = m[0].replace(/ /g, '');
    if (PHONE.test(n)) continue;
    if (!best || n.length > best.length) best = n;
  }
  return best ? { ref: best, sure: false } : null;
}
