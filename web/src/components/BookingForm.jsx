import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { addDays, money, METHODS, SOURCES, todayStr } from '../format';
import { ErrorAlert, Field, Modal, useToast } from './ui';

/**
 * Create / edit booking modal.
 * Checks availability live as dates change; the server re-checks with a row lock on submit.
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
  const [f, setF] = useState(() => ({
    room_id: booking?.room_id ?? initial.room_id ?? '',
    check_in_date: booking?.check_in.slice(0, 10) ?? start,
    check_in_time: booking?.check_in.slice(11, 16) ?? '14:00',
    check_out_date: booking?.check_out.slice(0, 10) ?? addDays(start, 1),
    check_out_time: booking?.check_out.slice(11, 16) ?? '12:00',
    guest_name: booking?.guest_name ?? '',
    guest_email: booking?.guest_email ?? '',
    guest_phone: booking?.guest_phone ?? '',
    guests_count: booking?.guests_count ?? 1,
    extra_bedding: booking?.extra_bedding ?? 0,
    pets: booking?.pets ?? 0,
    status: 'confirmed',
    source: booking?.source ?? 'walk_in',
    agent_name: booking?.agent_name ?? '',
    agent_fee: booking?.agent_fee ?? '',
    amount_paid: '',
    payment_method: 'cash',
    notes: booking?.notes ?? '',
  }));
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  const isAgent = user.role === 'agent';
  const canApprove = can('bookings.approve');
  const canCommission = can('commissions.manage');

  useEffect(() => {
    api('/rooms').then(setRooms).catch(setError);
    if (can('bookings.view_all')) api('/bookings/agent-names').then(setAgentNames).catch(() => {});
  }, [can]);

  const room = rooms.find((r) => String(r.id) === String(f.room_id));
  const checkIn = `${f.check_in_date}T${f.check_in_time}`;
  const checkOut = `${f.check_out_date}T${f.check_out_time}`;
  const capacity = room ? Math.max(room.max_occupancy, room.max_capacity || 0) : 50;
  const extraGuests = room ? Math.max(0, Number(f.guests_count) - room.max_occupancy) : 0;
  const q = avail?.quote; // priced by the server: 12h / 22h rate, extension hours, extra guests
  const total = q?.total ?? 0;
  const datesValid = f.check_in_date && f.check_out_date && checkOut > checkIn;

  // Live availability check (debounced)
  useEffect(() => {
    setAvail(null);
    if (!f.room_id || !datesValid) return undefined;
    const t = setTimeout(() => {
      api('/bookings/check-availability', {
        query: {
          room_id: f.room_id, check_in: checkIn, check_out: checkOut, exclude_id: booking?.id,
          guests_count: f.guests_count, extra_bedding: f.extra_bedding, pets: f.pets,
        },
      }).then(setAvail).catch(() => setAvail(null));
    }, 300);
    return () => clearTimeout(t);
  }, [f.room_id, checkIn, checkOut, datesValid, booking?.id, f.guests_count, f.extra_bedding, f.pets]);

  const roomOptions = useMemo(() => rooms.filter((r) => r.status === 'available' || String(r.id) === String(f.room_id)), [rooms, f.room_id]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      room_id: Number(f.room_id),
      check_in: checkIn,
      check_out: checkOut,
      guest_name: f.guest_name,
      guest_email: f.guest_email || null,
      guest_phone: f.guest_phone || null,
      guests_count: Number(f.guests_count),
      extra_bedding: Math.min(Number(f.extra_bedding) || 0, extraGuests),
      pets: Number(f.pets) || 0,
      notes: f.notes || null,
    };
    if (!isAgent) {
      body.source = f.source;
      body.agent_name = f.agent_name.trim() || null;
      if (canCommission) body.agent_fee = !body.agent_name || f.agent_fee === '' ? null : Number(f.agent_fee);
    }
    if (!editing) {
      if (canApprove) body.status = f.status;
      if (Number(f.amount_paid) > 0) {
        body.amount_paid = Number(f.amount_paid);
        body.payment_method = f.payment_method;
      }
    }
    try {
      const saved = editing
        ? await api(`/bookings/${booking.id}`, { method: 'PATCH', body })
        : await api('/bookings', { method: 'POST', body });
      toast(editing ? `Booking ${saved.reference} updated` : `Booking ${saved.reference} created`);
      onSaved?.(saved);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={editing ? `Edit booking ${booking.reference}` : 'New booking'}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" form="booking-form" disabled={busy || avail?.available === false}>
            {busy ? 'Saving…' : editing ? 'Save changes' : isAgent ? 'Submit booking' : 'Create booking'}
          </button>
        </>
      }
    >
      <form id="booking-form" onSubmit={submit} className="stack">
        <ErrorAlert error={error} />
        {isAgent && !editing && (
          <div className="alert alert-info">Your bookings are recorded under your name and wait for admin confirmation. The room is held for you while pending.</div>
        )}
        <div className="form-grid">
          <Field label="Room" className="span-2">
            <select className="input" value={f.room_id} onChange={set('room_id')} required>
              <option value="">Select a room…</option>
              {roomOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} · {r.name} · {r.rate_12h ? `${money(r.rate_12h)}/12h · ` : ''}{money(r.rate_per_night)}/22h · good for {r.max_occupancy}{r.max_capacity > r.max_occupancy ? `, max ${r.max_capacity}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Check-in">
            <div className="row">
              <input type="date" className="input" value={f.check_in_date} onChange={set('check_in_date')} required />
              <input type="time" className="input" style={{ width: 120 }} value={f.check_in_time} onChange={set('check_in_time')} required />
            </div>
          </Field>
          <Field label="Check-out">
            <div className="row">
              <input type="date" className="input" value={f.check_out_date} min={f.check_in_date} onChange={set('check_out_date')} required />
              <input type="time" className="input" style={{ width: 120 }} value={f.check_out_time} onChange={set('check_out_time')} required />
            </div>
          </Field>

          <div className="span-2">
            {!datesValid && <div className="alert alert-error">Check-out must be after check-in.</div>}
            {datesValid && avail && (
              avail.available ? (
                <div className="alert alert-success">
                  <div className="row"><CheckCircle2 size={16} /> <b>Room is free.</b> {q && <>{q.stay_type === '12h' ? '12-hour stay' : `${q.nights} night${q.nights > 1 ? 's' : ''}`} · <b>{money(total)}</b></>}</div>
                  {avail.min_nights_error && <div className="small" style={{ marginTop: 4, color: 'var(--red)' }}>{avail.min_nights_error}</div>}
                  {q && (q.holiday_charge > 0 || q.extension_hours > 0 || q.extras > 0 || q.pet_charge > 0 || q.discount > 0) && (
                    <div className="small" style={{ marginTop: 4 }}>
                      {money(q.base)} stay{q.holiday_charge > 0 && ` + holiday rate ${money(q.holiday_charge)}`}{q.extension_hours > 0 && ` + ${q.extension_hours} h extension ${money(q.extension)}`}{q.extras > 0 && ` + ${q.extra_guests} extra guest${q.extra_guests > 1 ? 's' : ''} ${money(q.extras)}`}{q.pet_charge > 0 && ` + ${q.pets} pet${q.pets > 1 ? 's' : ''} ${money(q.pet_charge)}`}{q.discount > 0 && ` − ${q.discount_percent}% long-stay discount ${money(q.discount)}`}
                    </div>
                  )}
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

          <Field label="Guest name"><input className="input" value={f.guest_name} onChange={set('guest_name')} required minLength={2} /></Field>
          <Field label="Number of guests">
            <input type="number" className="input" min={1} max={capacity} value={f.guests_count} onChange={set('guests_count')} required />
            {room && <small className="muted">Good for {room.max_occupancy}{capacity > room.max_occupancy ? `, up to ${capacity} with extra charge` : ''}</small>}
          </Field>
          {extraGuests > 0 && (
            <Field label={`Extra bed sets (of ${extraGuests} extra guest${extraGuests > 1 ? 's' : ''})`}>
              <input type="number" className="input" min={0} max={extraGuests} value={f.extra_bedding} onChange={set('extra_bedding')} />
            </Field>
          )}
          <Field label="Small pets">
            <input type="number" className="input" min={0} max={10} value={f.pets} onChange={set('pets')} />
          </Field>
          <Field label="Email"><input type="email" className="input" value={f.guest_email} onChange={set('guest_email')} /></Field>
          <Field label="Phone"><input className="input" value={f.guest_phone} onChange={set('guest_phone')} /></Field>

          {!isAgent && (
            <>
              <Field label="Source">
                <select className="input" value={f.source} onChange={set('source')}>
                  {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              <Field label="Agent">
                <input className="input" list="agent-names" value={f.agent_name} onChange={set('agent_name')} placeholder="e.g. MITCH (leave empty for walk-in)" maxLength={80} />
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
            </>
          )}

          {!editing && (
            <>
              {canApprove && (
                <Field label="Status">
                  <select className="input" value={f.status} onChange={set('status')}>
                    <option value="confirmed">Confirmed</option>
                    <option value="pending">Pending</option>
                  </select>
                </Field>
              )}
              <Field label="Down payment received">
                <div className="row">
                  <input type="number" className="input" min={0} max={total || undefined} step="0.01" placeholder="0.00" value={f.amount_paid} onChange={set('amount_paid')} />
                  <select className="input" style={{ width: 150 }} value={f.payment_method} onChange={set('payment_method')}>
                    {Object.entries(METHODS).filter(([k]) => k !== 'check').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </Field>
            </>
          )}
          <Field label="Notes" className="span-2"><textarea className="input" value={f.notes} onChange={set('notes')} /></Field>
        </div>
      </form>
    </Modal>
  );
}
