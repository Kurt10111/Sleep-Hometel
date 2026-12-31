import { useEffect, useState } from 'react';
import { api, apiBlobUrl } from '../api';
import { useAuth } from '../auth';
import { addHoursStr, checkOutRange, COMMISSION_TONE, commissionState, fmtDate, fmtDateTime, fmtRange, METHODS, money, moneyExact, SOURCES, STATUS, stayLabel } from '../format';
import BookingForm from './BookingForm';
import { PhoneActions } from './PhoneInput';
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

const EXTEND = [[1, '+1 hr'], [2, '+2 hrs'], [3, '+3 hrs'], [12, '+12 hrs'], [24, '+1 night']];
const hoursLabel = (h) => (h % 24 === 0 ? `${h / 24} night${h > 24 ? 's' : ''}` : `${h} hour${h > 1 ? 's' : ''}`);

/** Discount the agent asked for: the owner approves or rejects it here. */
function DiscountPanel({ b, onChanged }) {
  const { can } = useAuth();
  const toast = useToast();
  const [err, setErr] = useState(null);
  const owner = can('rates.approve');
  const decide = async (decision) => {
    setErr(null);
    try {
      await api(`/bookings/${b.id}/discount-decision`, { method: 'POST', body: { decision } });
      toast(decision === 'approve' ? 'Discount approved. It is off the total now.' : 'Discount rejected');
      onChanged();
    } catch (e) { setErr(e); }
  };
  const tone = { pending: 'amber', approved: 'green', rejected: 'red' }[b.discount_status];
  const label = { pending: 'Waiting for owner', approved: 'Approved', rejected: 'Rejected' }[b.discount_status];
  return (
    <div className="card card-pad stack" style={{ gap: 8 }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <h3>Discount {money(b.discount_amount)}</h3>
        <Badge tone={tone}>{label}</Badge>
      </div>
      <ErrorAlert error={err} />
      {b.discount_reason && <div className="muted">Reason: {b.discount_reason}</div>}
      {b.discount_status === 'pending' && (owner ? (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-sm" onClick={() => decide('approve')}>Approve, total becomes {money(Math.max(0, b.total_amount - b.discount_amount))}</button>
          <button className="btn btn-ghost btn-sm" onClick={() => decide('reject')}>Reject</button>
        </div>
      ) : <span className="small muted">The total stays {money(b.total_amount)} until the owner approves.</span>)}
    </div>
  );
}

/** Receipt image: fetched with the staff sign-in (receipts are never public). */
function ProofImage({ proofId, onOpen }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let u = '';
    let alive = true;
    apiBlobUrl(`/bookings/proofs/${proofId}/image`).then((x) => { u = x; if (alive) setUrl(x); else URL.revokeObjectURL(x); }).catch(() => alive && setFailed(true));
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [proofId]);
  return (
    <button type="button" className="proof-img" onClick={() => url && onOpen(url)} aria-label="Open receipt">
      {url ? <img src={url} alt="Guest's payment receipt" /> : <span className="small muted">{failed ? 'Image missing' : 'Loading…'}</span>}
    </button>
  );
}

/** Down payment receipts guests uploaded with an online booking: verify (records the DP) or reject. */
function ProofPanel({ b, onChanged }) {
  const { can } = useAuth();
  const toast = useToast();
  const [err, setErr] = useState(null);
  const [big, setBig] = useState('');
  const canDecide = can('payments.record');
  const decide = async (p, decision) => {
    if (decision === 'reject' && !window.confirm('Reject this receipt? No payment will be recorded.')) return;
    setErr(null);
    try {
      await api(`/bookings/proofs/${p.id}/decision`, { method: 'POST', body: { decision } });
      toast(decision === 'verify' ? `Down payment of ${money(p.amount)} recorded` : 'Receipt rejected');
      onChanged();
    } catch (e) { setErr(e); }
  };
  const tone = { pending: 'amber', verified: 'green', rejected: 'red' };
  const label = { pending: 'Waiting for checking', verified: 'Verified', rejected: 'Rejected' };
  return (
    <div className="card card-pad stack" style={{ gap: 10 }}>
      <h3>Payment proof</h3>
      <ErrorAlert error={err} />
      {b.proofs.map((p) => (
        <div key={p.id} className="proof-row">
          <ProofImage proofId={p.id} onOpen={setBig} />
          <div className="proof-meta">
            <div className="row" style={{ flexWrap: 'wrap' }}><Badge tone={tone[p.status]}>{label[p.status]}</Badge></div>
            <div><span className="muted">Down payment</span> <b>{money(p.amount)}</b> via {p.method_label || METHODS[p.method_code] || p.method_code}</div>
            <div><span className="muted">Reference no.</span> <span className="proof-ref">{p.reference_no}</span></div>
            <div className="small muted">Sent {fmtDateTime(p.created_at)}{p.decided_by_name ? ` · ${label[p.status].toLowerCase()} by ${p.decided_by_name}` : ''}</div>
            {p.status === 'pending' && canDecide && (
              <div className="row" style={{ flexWrap: 'wrap', marginTop: 4 }}>
                <button className="btn btn-primary btn-sm" onClick={() => decide(p, 'verify')}>Verify, record {money(p.amount)}</button>
                <button className="btn btn-ghost btn-sm" onClick={() => decide(p, 'reject')}>Reject</button>
              </div>
            )}
            {p.status === 'pending' && !canDecide && <span className="small muted">The owner checks this receipt.</span>}
          </div>
        </div>
      ))}
      <span className="small muted">Check the amount and reference no. in your GCash, Maya or bank app before verifying.</span>
      {big && (
        <div className="lightbox" onClick={() => setBig('')} role="dialog" aria-label="Receipt">
          <button type="button" className="lightbox-close" aria-label="Close">×</button>
          <img src={big} alt="" style={{ background: '#fff' }} />
        </div>
      )}
    </div>
  );
}

/** Extend a confirmed or checked-in stay. The owner's extension applies at once; an agent's waits for the owner. */
function ExtendPanel({ b, onChanged }) {
  const { can } = useAuth();
  const toast = useToast();
  const owner = can('bookings.approve');
  const approver = can('rates.approve');
  const [pick, setPick] = useState(null); // { hours, price }
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const waiting = b.extensions?.find((e) => e.status === 'pending');
  const canExtend = ['confirmed', 'checked_in'].includes(b.status) && (can('bookings.update') || can('bookings.update_own'));

  const preview = async (hours) => {
    setErr(null); setPick({ hours, price: null });
    const quoteFor = (out) => api('/bookings/check-availability', { query: {
      room_id: b.room_id, check_in: b.check_in.replace(' ', 'T').slice(0, 16), check_out: out.replace(' ', 'T').slice(0, 16), exclude_id: b.id,
      guests_count: b.guests_count, extra_bedding: b.extra_bedding, pets: b.pets, eta_hours: b.eta_hours, stay_type: b.stay_type === 'monthly' ? 'monthly' : undefined,
    } });
    try {
      const [now, later] = await Promise.all([quoteFor(b.check_out), quoteFor(addHoursStr(b.check_out, hours))]);
      if (!later.available) { setErr(new Error('The room is booked right after this stay, so it cannot be extended that long.')); setPick(null); return; }
      setPick({ hours, price: Math.max(0, later.quote.total - now.quote.total) });
    } catch (e) { setErr(e); setPick(null); }
  };
  const confirm = async () => {
    setBusy(true); setErr(null);
    try {
      const out = await api(`/bookings/${b.id}/extend`, { method: 'POST', body: { hours: pick.hours } });
      toast(out.extension.status === 'approved' ? `Extended by ${hoursLabel(pick.hours)}` : 'Extension sent to the owner. The room is held meanwhile.');
      setPick(null); onChanged();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const decide = async (ext, decision) => {
    setErr(null);
    try {
      await api(`/bookings/extensions/${ext.id}/decision`, { method: 'POST', body: { decision } });
      toast(decision === 'approve' ? 'Extension approved and added to the total' : 'Extension rejected. The extra time is free again.');
      onChanged();
    } catch (e) { setErr(e); }
  };

  if (!canExtend && !b.extensions?.length) return null;
  return (
    <div className="card card-pad stack" style={{ gap: 10 }}>
      <h3>Extend stay</h3>
      <ErrorAlert error={err} />
      {waiting ? (
        <div className="alert" style={{ background: 'var(--purple-50)', border: '1px solid var(--purple-200)' }}>
          <b>{hoursLabel(waiting.hours)} extension waiting for the owner</b> · new check-out {fmtDate(waiting.new_check_out)} {fmtRange(waiting.new_check_out)} · +{money(waiting.amount)}
          <div className="small muted">Asked by {waiting.requested_by_name || 'an agent'}. The room is held for the extra time.</div>
          {approver && (
            <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary btn-sm" onClick={() => decide(waiting, 'approve')}>Approve</button>
              <button className="btn btn-ghost btn-sm" onClick={() => decide(waiting, 'reject')}>Reject</button>
            </div>
          )}
        </div>
      ) : canExtend && (
        <>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {EXTEND.map(([h, label]) => (
              <button key={h} type="button" className={`btn btn-sm ${pick?.hours === h ? 'btn-primary' : 'btn-secondary'}`} onClick={() => preview(h)}>{label}</button>
            ))}
          </div>
          {pick && (
            <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <span>New check-out <b>{fmtDate(addHoursStr(b.check_out, pick.hours))} {fmtRange(addHoursStr(b.check_out, pick.hours))}</b>
                {pick.price != null && <> · <b>+{money(pick.price)}</b></>}</span>
              <button className="btn btn-primary btn-sm" disabled={busy || pick.price == null} onClick={confirm}>
                {busy ? 'Saving…' : owner ? 'Extend now' : 'Send to owner'}
              </button>
            </div>
          )}
          {!owner && <span className="small muted">The owner has to approve an extension. The room is held for the extra time while you wait.</span>}
        </>
      )}
      {b.extensions?.filter((e) => e.status !== 'pending').map((e) => (
        <div key={e.id} className="small muted">{hoursLabel(e.hours)} · +{money(e.amount)} · {e.status === 'approved' ? 'added' : 'rejected'} ({e.requested_by_name || '—'})</div>
      ))}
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
              <div><span className="muted">Check-in{Number(b.eta_hours) > 0 ? ' (ETA)' : ''}</span><br />{fmtDate(b.check_in)} · {fmtRange(b.check_in, b.eta_hours)}</div>
              <div><span className="muted">Check-out</span><br />{fmtDate(addHoursStr(b.check_out, -(Number(b.eta_hours) || 0)))} · {checkOutRange(b)}</div>
              <div><span className="muted">Length / guests</span><br />{stayLabel(b)} · {b.guests_count} guest{b.guests_count > 1 ? 's' : ''}{b.extra_bedding > 0 ? ` · ${b.extra_bedding} extra bed set${b.extra_bedding > 1 ? 's' : ''}` : ''}{b.pets > 0 ? ` · ${b.pets} small pet${b.pets > 1 ? 's' : ''}` : ''}{Number(b.holiday_charge) > 0 ? ` · holiday rate +${money(b.holiday_charge)}` : ''}{Number(b.discount) > 0 ? ` · long-stay discount −${money(b.discount)}` : ''}</div>
            </div>
            <div className="card card-pad stack" style={{ gap: 8 }}>
              <h3>Guest</h3>
              <div><b>{b.guest_name}</b></div>
              <PhoneActions phone={b.guest_phone} />
              <div><span className="muted">Booked by</span><br />{b.booked_by_name || '—'}</div>
              <div><span className="muted">Agent</span><br />{b.agent_name || 'Walk-in / direct'}</div>
            </div>
          </div>
          {b.proofs?.length > 0 && <ProofPanel b={b} onChanged={changed} />}
          {b.discount_status && <DiscountPanel b={b} onChanged={changed} />}
          <ExtendPanel b={b} onChanged={changed} />
          {'agent_fee' in b && b.agent_name && <CommissionPanel b={b} onChanged={changed} />}
          {b.notes && <div className="alert alert-info">{b.notes}</div>}

          <div className="card">
            <div className="card-head">
              <h3>Payments</h3>
              <div className="row num">
                <span className="muted">Total</span> <b>{moneyExact(b.total_amount)}</b>
                <span className="muted" style={{ marginLeft: 12 }}>Paid</span> <b>{moneyExact(b.amount_paid)}</b>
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
            <p className="small muted">Waiting for the owner to confirm. You can edit or cancel while it is pending.</p>
          )}
        </div>
      )}
    </Modal>
  );
}
