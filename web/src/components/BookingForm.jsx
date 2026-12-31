import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Minus, Plus, XCircle } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { addDays, addHoursStr, fmtClock, money, METHODS, SOURCES, TERMS, todayStr } from '../format';
import { ErrorAlert, Field, Modal, useToast } from './ui';
import { PhoneInput } from './PhoneInput';
import { cleanPhone } from '../phone';

/** Stay buttons: how many hours after check-in the check-out falls */
const MODES = [
  { id: '12h', label: '12 hours', hours: () => 12 },
  { id: '1n', label: '1 night', hours: () => 22 },
  { id: 'long', label: 'Long stay', sub: '3+ nights', hours: (n) => 22 + 24 * (n - 1) },
  { id: 'monthly', label: 'Monthly', sub: '30 nights', hours: () => 24 * 30 - 2 },
];
const LONG_MIN = 3;

/** − value + counter; tapped, never typed. A div (not a label) so a tap on the text doesn't press a button. */
function Stepper({ label, value, min = 0, max, onChange, hint, disabled }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="stepper">
        <button type="button" className="btn btn-secondary" onClick={() => onChange(value - 1)} disabled={disabled || value <= min} aria-label={`${label}: one less`}><Minus size={16} /></button>
        <b aria-live="polite">{value}</b>
        <button type="button" className="btn btn-secondary" onClick={() => onChange(value + 1)} disabled={disabled || value >= max} aria-label={`${label}: one more`}><Plus size={16} /></button>
      </div>
      {hint && <small className="muted">{hint}</small>}
    </div>
  );
}

/**
 * Create / edit booking modal.
 * Checks availability live as dates change; the server re-checks with a row lock on submit.
 * Check-out here is the ETA-based one; the room is held `eta_hours` longer (stored check_out includes it).
 */
export default function BookingForm({ booking, initial = {}, onClose, onSaved }) {
  const { user, can } = useAuth();
  const toast = useToast();
  const editing = !!booking;
  const [rooms, setRooms] = useState([]);
  const [agentNames, setAgentNames] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [avail, setAvail] = useState(null);

  const start = initial.date || todayStr();
  const [f, setF] = useState(() => {
    const eta = Number(booking?.eta_hours) || 0;
    const out = booking ? addHoursStr(booking.check_out, -eta) : `${addDays(start, 1)} 12:00`;
    return {
      room_id: booking?.room_id ?? initial.room_id ?? '',
      check_in_date: booking?.check_in.slice(0, 10) ?? start,
      check_in_time: booking?.check_in.slice(11, 16) ?? '14:00',
      check_out_date: out.slice(0, 10),
      check_out_time: out.slice(11, 16),
      eta_hours: eta,
      mode: booking ? (booking.stay_type === 'monthly' ? 'monthly' : '') : '1n',
      long_nights: LONG_MIN,
      guest_name: booking?.guest_name ?? '',
      guest_phone: cleanPhone(booking?.guest_phone ?? ''),
      guests_count: Number(booking?.guests_count ?? 1),
      extra_bedding: Number(booking?.extra_bedding ?? 0),
      pets: Number(booking?.pets ?? 0),
      status: 'confirmed',
      source: booking?.source ?? 'walk_in',
      agent_name: booking?.agent_name ?? '',
      agent_fee: booking?.agent_fee ?? '',
      discount_amount: booking?.discount_amount ?? '',
      discount_reason: booking?.discount_reason ?? '',
      amount_paid: '',
      payment_method: 'cash',
      notes: booking?.notes ?? '',
    };
  });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  /** Re-place check-out from check-in for the chosen stay button */
  const place = (s) => {
    const m = MODES.find((x) => x.id === s.mode);
    if (!m || !s.check_in_date || !s.check_in_time) return s;
    const out = addHoursStr(`${s.check_in_date} ${s.check_in_time}`, m.hours(Number(s.long_nights) || LONG_MIN));
    return { ...s, check_out_date: out.slice(0, 10), check_out_time: out.slice(11, 16) };
  };
  const setIn = (k) => (e) => setF((s) => place({ ...s, [k]: e.target.value }));
  const setOut = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value, mode: '' })); // typed by hand = custom
  const pickMode = (id) => setF((s) => place({ ...s, mode: id, long_nights: id === 'long' ? Math.max(LONG_MIN, s.long_nights) : s.long_nights }));
  const bumpNights = (d) => setF((s) => place({ ...s, long_nights: Math.max(LONG_MIN, Math.min(29, Number(s.long_nights) + d)) }));

  const isAgent = user.role === 'agent';
  const canApprove = can('bookings.approve');
  const canCommission = can('commissions.manage');
  const ownerDiscount = can('rates.approve');

  useEffect(() => {
    api('/rooms').then(setRooms).catch(setError);
    if (can('bookings.view_all')) api('/bookings/agent-names').then(setAgentNames).catch(() => {});
  }, [can]);

  const room = rooms.find((r) => String(r.id) === String(f.room_id));
  const eta = Number(f.eta_hours) || 0;
  const checkIn = `${f.check_in_date}T${f.check_in_time}`;
  const baseOut = `${f.check_out_date} ${f.check_out_time}`;
  const checkOut = eta ? addHoursStr(baseOut, eta).replace(' ', 'T') : baseOut.replace(' ', 'T');
  const monthly = f.mode === 'monthly';
  const noMonthly = room && !room.rate_monthly;
  const capacity = room ? Math.max(room.max_occupancy, room.max_capacity || 0) : 50;
  const extraGuests = room ? Math.max(0, Number(f.guests_count) - room.max_occupancy) : 0;
  const bedding = Math.min(Number(f.extra_bedding) || 0, extraGuests);
  const q = avail?.quote; // priced by the server: 12h / 22h / monthly rate, extension hours, extra guests
  const total = q?.total ?? 0;
  const disc = Math.max(0, Number(f.discount_amount) || 0);
  const discApplied = ownerDiscount || (editing && booking.discount_status === 'approved' && disc === Number(booking.discount_amount));
  const net = discApplied ? Math.max(0, total - disc) : total;
  const dp = Math.max(0, Number(f.amount_paid) || 0);
  const datesValid = f.check_in_date && f.check_out_date && baseOut.replace(' ', 'T') > checkIn;

  /** Pax change also trims beddings so they never exceed the extra guests */
  const setPax = (v) => setF((s) => {
    const pax = Math.max(1, Math.min(capacity, v));
    const extra = room ? Math.max(0, pax - room.max_occupancy) : 0;
    return { ...s, guests_count: pax, extra_bedding: Math.min(Number(s.extra_bedding) || 0, extra) };
  });
  const setCount = (k, max) => (v) => setF((s) => ({ ...s, [k]: Math.max(0, Math.min(max, v)) }));

  // Live availability check (debounced)
  useEffect(() => {
    setAvail(null);
    if (!f.room_id || !datesValid) return undefined;
    const t = setTimeout(() => {
      api('/bookings/check-availability', {
        query: {
          room_id: f.room_id, check_in: checkIn, check_out: checkOut, exclude_id: booking?.id,
          guests_count: f.guests_count, extra_bedding: bedding, pets: f.pets,
          eta_hours: eta, stay_type: monthly ? 'monthly' : undefined,
        },
      }).then(setAvail).catch(() => setAvail(null));
    }, 300);
    return () => clearTimeout(t);
  }, [f.room_id, checkIn, checkOut, datesValid, booking?.id, f.guests_count, bedding, f.pets, eta, monthly]);

  const roomOptions = useMemo(() => rooms.filter((r) => r.status === 'available' || String(r.id) === String(f.room_id)), [rooms, f.room_id]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      room_id: Number(f.room_id),
      check_in: checkIn,
      check_out: checkOut,
      eta_hours: eta,
      stay_type: monthly ? 'monthly' : '22h',
      guest_name: f.guest_name,
      guest_phone: f.guest_phone || null,
      guests_count: Number(f.guests_count),
      extra_bedding: bedding,
      pets: Number(f.pets) || 0,
      discount_amount: disc || null,
      discount_reason: disc ? f.discount_reason.trim() || null : null,
      notes: f.notes || null,
    };
    if (!isAgent) {
      body.source = f.source;
      body.agent_name = f.agent_name.trim() || null;
      if (canCommission) body.agent_fee = !body.agent_name || f.agent_fee === '' ? null : Number(f.agent_fee);
    }
    if (!editing) {
      if (canApprove) body.status = f.status;
      if (dp > 0) {
        body.amount_paid = dp;
        body.payment_method = f.payment_method;
      }
    }
    try {
      const saved = editing
        ? await api(`/bookings/${booking.id}`, { method: 'PATCH', body })
        : await api('/bookings', { method: 'POST', body });
      const waiting = saved.discount_status === 'pending' ? ' The discount is waiting for the owner.' : '';
      toast(`${editing ? `Booking ${saved.reference} updated` : `Booking ${saved.reference} created`}.${waiting}`);
      onSaved?.(saved);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const latestIn = (n) => fmtClock(addHoursStr(`${f.check_in_date} ${f.check_in_time}`, n));
  const roomHint = room && [
    room.rate_12h ? `${money(room.rate_12h)}/12h` : null,
    `${money(room.rate_per_night)}/night`,
    room.rate_monthly ? `${money(room.rate_monthly)}/month` : null,
    `good for ${room.max_occupancy}${room.max_capacity > room.max_occupancy ? `, max ${room.max_capacity}` : ''}`,
  ].filter(Boolean).join(' · ');

  return (
    <Modal
      title={editing ? `Edit booking ${booking.reference}` : 'New booking'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" form="booking-form" disabled={busy || avail?.available === false || (monthly && noMonthly)}>
            {busy ? 'Saving…' : editing ? 'Save changes' : isAgent ? 'Submit booking' : 'Create booking'}
          </button>
        </>
      }
    >
      <form id="booking-form" onSubmit={submit} className="stack">
        <ErrorAlert error={error} />
        {isAgent && !editing && (
          <div className="alert alert-info">Your bookings are recorded under your name and wait for the owner's confirmation. The room is held for you while pending.</div>
        )}
        <div className="form-grid">
          {/* 1. Room # */}
          <Field label="Room #" className="span-2">
            <select className="input" value={f.room_id} onChange={set('room_id')} required>
              <option value="">Select a room…</option>
              {roomOptions.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
            </select>
            {roomHint && <small className="muted">{roomHint}</small>}
          </Field>

          {/* 2. Name */}
          <Field label="Name/s"><input className="input" value={f.guest_name} onChange={set('guest_name')} required minLength={2} placeholder="e.g. Kristine Bequillo" /></Field>
          <Field label="Contact number"><PhoneInput optional value={f.guest_phone} onChange={(v) => setF((x) => ({ ...x, guest_phone: v }))} /></Field>

          {/* 3. Stay buttons */}
          <div className="span-2">
            <div className="stay-modes" role="group" aria-label="Length of stay">
              {MODES.map((m) => {
                const off = m.id === 'monthly' && noMonthly;
                return (
                  <button key={m.id} type="button" className={`stay-mode ${f.mode === m.id ? 'on' : ''}`} disabled={off}
                    title={off ? 'This room has no monthly rate yet. The owner can set one in Rooms & Rates.' : undefined}
                    onClick={() => pickMode(m.id)} aria-pressed={f.mode === m.id}>
                    <b>{m.label}</b>
                    <small>{m.id === 'monthly' ? (room?.rate_monthly ? `${money(room.rate_monthly)}` : off ? 'No monthly rate' : m.sub) : m.sub || (m.id === '12h' ? 'Short stay' : 'Overnight')}</small>
                  </button>
                );
              })}
            </div>
            {f.mode === 'long' && (
              <div className="row stay-nights">
                <span className="small muted">Nights</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => bumpNights(-1)} disabled={f.long_nights <= LONG_MIN} aria-label="One night less"><Minus size={14} /></button>
                <b style={{ minWidth: 24, textAlign: 'center' }}>{f.long_nights}</b>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => bumpNights(1)} aria-label="One more night"><Plus size={14} /></button>
              </div>
            )}
            {!f.mode && <div className="small muted" style={{ marginTop: 6 }}>Custom dates. Tap a button to fill the check-out for you.</div>}
          </div>

          {/* 4. Target date: check-in date — check-out date */}
          <Field label="Target date (check-in)">
            <input type="date" className="input" value={f.check_in_date} onChange={setIn('check_in_date')} required />
          </Field>
          <Field label="Check-out date">
            <input type="date" className="input" value={f.check_out_date} min={f.check_in_date} onChange={setOut('check_out_date')} required />
          </Field>

          {/* 5. Check-in time — check-out time */}
          <div className="span-2 time-row">
            <Field label="Check-in time">
              <input type="time" className="input" value={f.check_in_time} onChange={setIn('check_in_time')} required />
            </Field>
            <Field label="Check-in time ETA (optional)">
              <select className="input" value={f.eta_hours} onChange={set('eta_hours')}>
                <option value={0}>Exact, no window</option>
                {[1, 2, 3].map((n) => <option key={n} value={n}>As late as {latestIn(n)}</option>)}
              </select>
            </Field>
            <Field label="Check-out time">
              <input type="time" className="input" value={f.check_out_time} onChange={setOut('check_out_time')} required />
            </Field>
            <Field label="Check-out time ETA (optional)">
              <input className="input" readOnly tabIndex={-1} value={eta > 0 ? `As late as ${fmtClock(addHoursStr(baseOut, eta))}` : 'Exact, no window'} />
              <small className="muted">{eta > 0 ? 'Follows the check-in ETA. The room is held until this time.' : 'Follows the check-in ETA.'}</small>
            </Field>
          </div>

          <div className="span-2">
            {!datesValid && <div className="alert alert-error">Check-out must be after check-in.</div>}
            {monthly && noMonthly && <div className="alert alert-error">Room {room.code} has no monthly rate yet. The owner can set one in Rooms &amp; Rates.</div>}
            {datesValid && avail && (
              avail.available ? (
                <div className="alert alert-success">
                  <div className="row"><CheckCircle2 size={16} /> <b>Room is free.</b> {q && <>{q.stay_type === '12h' ? '12-hour stay' : q.stay_type === 'monthly' ? `Monthly, ${q.nights} nights` : `${q.nights} night${q.nights > 1 ? 's' : ''}`}</>}</div>
                  {avail.min_nights_error && <div className="small" style={{ marginTop: 4, color: 'var(--red)' }}>{avail.min_nights_error}</div>}
                  {avail.monthly_error && <div className="small" style={{ marginTop: 4, color: 'var(--red)' }}>{avail.monthly_error}</div>}
                </div>
              ) : (
                <div className="alert alert-error">
                  <div className="row"><XCircle size={16} /> <b>Not available.</b> Overlaps with:</div>
                  <ul style={{ margin: '4px 0 0', paddingLeft: 22 }}>
                    {avail.conflicts.map((c) => <li key={c.reference}>{c.reference}: {c.check_in.slice(0, 16)} → {c.check_out.slice(0, 16)} ({c.status})</li>)}
                  </ul>
                </div>
              )
            )}
          </div>

          {/* 6. Pax · additional beddings · pets — buttons, no typing */}
          <div className="span-2 steppers">
            <Stepper label="Pax (guests)" value={Number(f.guests_count)} min={1} max={capacity} onChange={setPax}
              hint={room ? (extraGuests > 0 ? `${extraGuests} additional pax` : `Good for ${room.max_occupancy}`) : null} />
            <Stepper label="Additional beddings" value={bedding} max={extraGuests} onChange={setCount('extra_bedding', extraGuests)}
              disabled={!extraGuests} hint={extraGuests ? `Up to ${extraGuests}` : 'For additional pax only'} />
            <Stepper label="Small pets" value={Number(f.pets)} max={10} onChange={setCount('pets', 10)} />
          </div>

          {/* Discount (owner approval for staff) */}
          <Field label="Discount (₱, optional)">
            <input type="number" className="input" min={0} step="1" value={f.discount_amount} onChange={set('discount_amount')} placeholder="0" />
            <small className="muted">{ownerDiscount ? 'Taken off the total right away.' : 'Needs the owner\'s approval first.'}
              {editing && booking.discount_status === 'pending' && ' Waiting for the owner now.'}
              {editing && booking.discount_status === 'rejected' && ' The owner rejected the last one.'}</small>
          </Field>
          <Field label="Reason for discount">
            <input className="input" value={f.discount_reason} onChange={set('discount_reason')} placeholder="e.g. 5 nights" maxLength={200} disabled={!disc} />
          </Field>

          {/* 7. Total amount · DP · Balance */}
          <div className="span-2 money-box">
            <div className="money-row">
              <span>Total amount</span>
              <b>{q ? money(net) : '—'}</b>
            </div>
            {q && (q.holiday_charge > 0 || q.extension_hours > 0 || q.extras > 0 || q.pet_charge > 0 || q.discount > 0 || (disc > 0)) && (
              <div className="small muted money-break">
                {money(q.base)} stay{q.holiday_charge > 0 && ` + holiday rate ${money(q.holiday_charge)}`}{q.extension_hours > 0 && ` + ${q.extension_hours} h extension ${money(q.extension)}`}{q.extras > 0 && ` + ${q.extra_guests} additional pax ${money(q.extras)}`}{q.pet_charge > 0 && ` + ${q.pets} pet${q.pets > 1 ? 's' : ''} ${money(q.pet_charge)}`}{q.discount > 0 && ` − ${q.discount_percent}% long-stay ${money(q.discount)}`}
                {disc > 0 && (discApplied ? ` − discount ${money(disc)}` : `. Discount ${money(disc)} waits for the owner.`)}
              </div>
            )}
            {!editing && (
              <>
                <div className="money-row">
                  <span>DP (down payment)</span>
                  <div className="row dp-inputs">
                    <input type="number" className="input" min={0} max={net || undefined} step="0.01" placeholder="0.00" value={f.amount_paid} onChange={set('amount_paid')} aria-label="Down payment amount" />
                    <select className="input" value={f.payment_method} onChange={set('payment_method')} aria-label="Payment method">
                      {Object.entries(METHODS).filter(([k]) => k !== 'check').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </div>
                </div>
                <div className="money-row money-bal">
                  <span>Balance</span>
                  <b>{q ? money(Math.max(0, net - dp)) : '—'}</b>
                </div>
                {dp > 0 && <small className="muted">DP is non-refundable.</small>}
              </>
            )}
          </div>

          {/* 8. Agent */}
          {!isAgent && (
            <>
              <Field label="Agent">
                <input className="input" list="agent-names" value={f.agent_name} onChange={set('agent_name')} placeholder="Empty for walk-in" maxLength={80} />
                <datalist id="agent-names">{agentNames.map((n) => <option key={n} value={n} />)}</datalist>
              </Field>
              {canCommission ? (
                <Field label="Agent commission (₱)">
                  <input type="number" className="input" min={0} step="0.01" value={f.agent_fee} onChange={set('agent_fee')} placeholder="Set by owner" disabled={!f.agent_name.trim()} />
                </Field>
              ) : (
                <Field label="Agent commission">
                  <input className="input" value={booking?.agent_fee != null ? money(booking.agent_fee) : 'Set by owner'} disabled readOnly />
                </Field>
              )}
              <Field label="Source">
                <select className="input" value={f.source} onChange={set('source')}>
                  {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              {!editing && canApprove ? (
                <Field label="Status">
                  <select className="input" value={f.status} onChange={set('status')}>
                    <option value="confirmed">Confirmed</option>
                    <option value="pending">Pending</option>
                  </select>
                </Field>
              ) : <div />}
            </>
          )}

          <Field label="Notes" className="span-2"><textarea className="input" rows={2} value={f.notes} onChange={set('notes')} /></Field>
          <div className="span-2 terms">
            <b>Terms &amp; Conditions</b>
            <ul>{TERMS.map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
        </div>
      </form>
    </Modal>
  );
}
