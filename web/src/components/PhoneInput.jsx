import { useEffect, useRef, useState } from 'react';
import { Check, Copy, MessageSquare, Phone } from 'lucide-react';
import { cleanPhone, phoneError, prettyPhone } from '../phone';

/**
 * Philippine mobile number box: digits only, 09 + 9 digits or 639 + 9 digits.
 * The browser blocks the form with our message until the number is right.
 */
export function PhoneInput({ value, onChange, optional = false, className = 'input', ...rest }) {
  const ref = useRef(null);
  const msg = phoneError(value, { optional });
  useEffect(() => { ref.current?.setCustomValidity(msg || ''); }, [msg]);
  return (
    <>
      <input
        ref={ref} className={className} type="tel" inputMode="numeric" autoComplete="tel"
        maxLength={12} placeholder="09XXXXXXXXX" required={!optional} aria-invalid={Boolean(value && msg)}
        value={value} onChange={(e) => onChange(cleanPhone(e.target.value))} {...rest}
      />
      {value && msg && <small className="error-text">{msg}</small>}
    </>
  );
}

/** Copies text; falls back to a hidden textarea where the clipboard API is blocked (plain http on the LAN). */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
  const t = document.createElement('textarea');
  t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove();
  return ok;
}

/** Small "Copy" button. Clicks don't reach the table row behind it. */
export function CopyButton({ text, label = 'Copy', className = 'btn btn-secondary btn-sm' }) {
  const [done, setDone] = useState(false);
  const click = async (e) => {
    e.stopPropagation(); e.preventDefault();
    if (await copyText(text)) { setDone(true); setTimeout(() => setDone(false), 1500); }
  };
  return (
    <button type="button" className={className} onClick={click} onKeyDown={(e) => e.stopPropagation()}
      aria-label={`${label} ${text}`} title={`${label} ${text}`}>
      {done ? <><Check size={14} /> Copied</> : <><Copy size={14} /> {label}</>}
    </button>
  );
}

/** The guest's number with Copy, Call and Text buttons. */
export function PhoneActions({ phone }) {
  if (!phone) return <div className="muted">No contact number</div>;
  const digits = String(phone).replace(/[^\d+]/g, '');
  return (
    <div className="phone-actions">
      <b className="num">{prettyPhone(digits)}</b>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <CopyButton text={digits} label="Copy number" />
        <a className="btn btn-secondary btn-sm" href={`tel:${digits}`}><Phone size={14} /> Call</a>
        <a className="btn btn-secondary btn-sm" href={`sms:${digits}`}><MessageSquare size={14} /> Text</a>
      </div>
    </div>
  );
}
