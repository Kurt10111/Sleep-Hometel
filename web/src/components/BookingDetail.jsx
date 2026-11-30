import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { COMMISSION_TONE, commissionState, fmtDateTime, METHODS, money, moneyExact, SOURCES, STATUS, stayLabel } from '../format';
import BookingForm from './BookingForm';
import { Badge, ErrorAlert, Field, Loading, Modal, PaymentBadge, StatusBadge, useAsync, useToast } from './ui';

const NEXT = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['checked_in', 'no_show', 'cancelled'],
  checked_in: ['checked_out'],
};
const ACTION_LABEL = {
  confirmed: 'Confirm', cancelled: 'Cancel booking', checked_in: 'Check in', checked_out: 'Check out', no_show: 'Mark no-show',
};

/** Agent commission: owner sets and releases it; admin and the credited agent see it read-only. */
function CommissionPanel({ b, onChanged }) {
  const { can } = useAuth();
  const toast = useToast();
  const owner = can('commissions.manage');
  const [fee, setFee] = useState(b.agent_fee ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const state = commissionState(b);

  const run = async (fn, msg) => {
    setBusy(true); setErr(null);
    try { await fn(); toast(msg); onChanged(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const save = (e) => {
    e.preventDefault();
    run(() => api(`/bookings/${b.id}`, { method: 'PATCH', body: { agent_fee: fee === '' ? null : Number(fee) } }), 'Commission saved');
  };
  const release = (released) => run(
    () => api(`/bookings/${b.id}/commission-release`, { method: 'POST', body: { released } }),
    released ? 'Commission released and added to Expenses' : 'Release undone and removed from Expenses',
  );

  return (
    <div className="card card-pad stack" style={{ gap: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <h3>Agent commission</h3>
        <Badge tone={COMMISSION_TONE[state]}>{state}</Badge>
      </div>
      <ErrorAlert error={err} />
      {owner ? (
        <form className="toolbar" onSubmit={save}>
          <Field label={`Commission for ${b.agent_name} (₱)`}>
            <input className="input" type="number" min="0" step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0.00" />
          </Field>
          <button className="btn btn-secondary" disabled={busy}>Save</button>
          {b.agent_fee != null && (b.commission_released_at
            ? <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => release(false)}>Undo release</button>
            : <button type="button" className="btn btn-primary" disabled={busy} onClick={() => release(true)}>Mark released</button>)}
        </form>
      ) : (
        <div className="num" style={{ fontSize: 20, fontWeight: 700, color: 'var(--ink-900)' }}>
          {b.agent_fee != null ? money(b.agent_fee) : <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>Set by owner</span>}
        </div>
      )}
      {b.commission_released_at && <span className="small muted">Released {fmtDateTime(b.commission_released_at)}</span>}
    </div>
  );
}

export default function BookingDetail({ id, onClose, onChanged }) {
  const { can, user } = useAuth();
  const toast = useToast();
  const { data: b, loading, error, reload } = useAsync(() => api(`/bookings/${id}`), [id]);
  const [actionError, setActionError] = useState(null);
  const [editing, setEditing] = useState(false);
  const [pay, setPay] = useState({ amount: '', method: 'cash' });

  const changed = () => { reload(); onChanged?.(); };

  const setStatus = async (status) => {
    if (status === 'cancelled' && !window.confirm('Cancel this booking? The room will be released.')) return;
    setActionError(null);
    try {
      await api(`/bookings/${id}/status`, { method: 'POST', body: { status } });
      toast(`Booking ${STATUS[status].label.toLowerCase()}`);
      changed();
    } catch (e) { setActionError(e); }
  };

  const addPayment = async (e) => {
    e.preventDefault();
    setActionError(null);
    try {
      await api(`/bookings/${id}/payments`, { method: 'POST', body: { amount: Number(pay.amount), method: pay.method } });
      setPay({ amount: '', method: 'cash' });
      toast('Payment recorded');
      changed();
    } catch (err) { setActionError(err); }
  };

  if (editing && b) {
    return <BookingForm booking={b} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); changed(); }} />;
  }

  const allowed = (b && NEXT[b.status]) ? NEXT[b.status].filter((s) =>
    can('bookings.approve') ||
    (s === 'cancelled' && (can('bookings.cancel') || (can('bookings.cancel_own') && b.status === 'pending')))) : [];
  const editable = b && ['pending', 'confirmed', 'checked_in'].includes(b.status) &&
    (can('bookings.update') || (can('bookings.update_own') && b.status === 'pending'));
  const balance = b ? b.total_amount - b.amount_paid : 0;

  return (
    <Modal title={b ? `Booking ${b.reference}` : 'Booking'} onClose={onClose} size="lg"
      footer={b && (
        <>
          {editable && <button className="btn btn-secondary" onClick={() => setEditing(true)}>Edit details</button>}
          <div className="spacer" />
          {allowed.map((s) => (
            <button key={s} className={`btn ${s === 'cancelled' || s === 'no_show' ? 'btn-danger' : 'btn-primary'}`} onClick={() => setStatus(s)}>
              {ACTION_LABEL[s]}
            </button>
          ))}
        </>
      )}>
      {loading && <Loading />}
      <ErrorAlert error={error || actionError} />
      {b && (
        <div className="stack">
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <StatusBadge status={b.status} /> <PaymentBadge status={b.payment_status} />
            <span className="badge badge-gray">{SOURCES[b.source]}</span>
          </div>
          <div className="grid grid-2">
            <div className="card card-pad stack" style={{ gap: 8 }}>
              <h3>Stay</h3>
              <div><span className="muted">Room</span><br /><b>{b.room_code}</b> · {b.room_name}</div>
              <div><span className="muted">Check-in</span><br />{fmtDateTime(b.check_in)}</div>
              <div><span className="muted">Check-out</span><br />{fmtDateTime(b.check_out)}</div>
              <div><span className="muted">Length / guests</span><br />{stayLabel(b)} · {b.guests_count} guest{b.guests_count > 1 ? 's' : ''}{b.extra_bedding > 0 ? ` · ${b.extra_bedding} extra bed set${b.extra_bedding > 1 ? 's' : ''}` : ''}{b.pets > 0 ? ` · ${b.pets} small pet${b.pets > 1 ? 's' : ''}` : ''}{Number(b.holiday_charge) > 0 ? ` · holiday rate +${money(b.holiday_charge)}` : ''}{Number(b.discount) > 0 ? ` · long-stay discount −${money(b.discount)}` : ''}</div>
            </div>
            <div className="card card-pad stack" style={{ gap: 8 }}>
              <h3>Guest</h3>
              <div><b>{b.guest_name}</b></div>
              <div className="muted">{b.guest_email || 'No email'} · {b.guest_phone || 'No phone'}</div>
              <div><span className="muted">Booked by</span><br />{b.booked_by_name || '—'}</div>
              <div><span className="muted">Agent</span><br />{b.agent_name || 'Walk-in / direct'}</div>
            </div>
          </div>
          {'agent_fee' in b && b.agent_name && <CommissionPanel b={b} onChanged={changed} />}
          {b.notes && <div className="alert alert-info">{b.notes}</div>}

          <div className="card">
            <div className="card-head">
              <h3>Payments</h3>
              <div className="row num">
                <span className="muted">Total</span> <b>{moneyExact(b.total_amount)}</b>
                <span className="muted" style={{ marginLeft: 12 }}>Balance</span>
                <b style={{ color: balance > 0 ? 'var(--red)' : 'var(--green)' }}>{moneyExact(balance)}</b>
              </div>
            </div>
            <div className="table-wrap">
              <table className="table table-fit">
                <thead><tr><th>Date</th><th>Type</th><th className="right">Amount</th></tr></thead>
                <tbody>
                  {b.payments.length === 0 && <tr><td colSpan={3} className="muted cell-guest">No payments yet.</td></tr>}
                  {b.payments.map((p) => (
                    <tr key={p.id}>
                      <td data-label="Date" className="cell-guest"><span className="cell-main">{fmtDateTime(p.paid_at)}</span>{p.received_by_name && <span className="cell-sub">by {p.received_by_name}</span>}</td>
                      <td data-label="Type"><span style={{ textTransform: 'capitalize' }}>{p.kind.replace('_', ' ')}</span><span className="cell-sub">{METHODS[p.method]}</span></td>
                      <td data-label="Amount" className="right num"><b>{money(p.amount)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {can('payments.record') && !['cancelled', 'no_show'].includes(b.status) && (
              <form className="toolbar" style={{ padding: 16, borderTop: '1px solid var(--border)' }} onSubmit={addPayment}>
                <Field label="Record payment (negative = refund)">
                  <input className="input" type="number" step="0.01" required value={pay.amount}
                    placeholder={balance > 0 ? balance.toFixed(2) : '0.00'} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
                </Field>
                <Field label="Method">
                  <select className="input" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                    {Object.entries(METHODS).filter(([k]) => k !== 'check').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <button className="btn btn-primary">Add payment</button>
                {balance > 0 && (
                  <button type="button" className="btn btn-secondary" onClick={() => setPay({ ...pay, amount: balance.toFixed(2) })}>Fill balance</button>
                )}
              </form>
            )}
          </div>
          {user.role === 'agent' && b.status === 'pending' && (
            <p className="small muted">Waiting for an admin to confirm. You can edit or cancel while it is pending.</p>
          )}
        </div>
      )}
    </Modal>
  );
}
