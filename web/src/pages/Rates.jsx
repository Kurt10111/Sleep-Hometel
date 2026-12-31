import { useState } from 'react';
import { CalendarHeart, Check, MoonStar, Plus, Power, X } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmtDate, fmtRange, fmtShort, money, stayLabel, todayStr } from '../format';
import BookingDetail from '../components/BookingDetail';
import { Badge, Empty, ErrorAlert, Field, Loading, Modal, useAsync, useToast } from '../components/ui';

const STATUS = {
  pending: ['amber', 'Waiting for owner'],
  approved: ['green', 'Approved'],
  rejected: ['red', 'Rejected'],
  off: ['gray', 'Switched off'],
};
const nightsLabel = (n) => (Number(n) > 0 ? `${n} night${Number(n) > 1 ? 's' : ''}` : 'No minimum');

const hoursLabel = (h) => (h % 24 === 0 ? `${h / 24} night${h > 24 ? 's' : ''}` : `${h} hour${h > 1 ? 's' : ''}`);

/** Everything waiting for the owner: holiday rates and minimum nights (from admin), discounts and extensions (from agents). */
export default function Approvals() {
  const { can } = useAuth();
  const owner = can('rates.approve');
  const [tab, setTab] = useState('rates');
  const { data: counts, reload: reloadCounts } = useAsync(() => api('/rates/pending-count'), []);
  const tabs = [['rates', 'Holiday rates', counts?.rates], ...(owner ? [['discounts', 'Discounts', counts?.discounts], ['extensions', 'Extensions', counts?.extensions]] : [])];
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Approvals</h1>
          <p>{owner ? 'Holiday rates and minimum nights from admin, and discounts and extensions from agents, wait here for you.'
            : 'Ask for a holiday rate or a minimum stay. Nothing changes until the owner approves it.'}</p>
        </div>
      </div>
      {tabs.length > 1 && (
        <div className="segmented" role="tablist" style={{ marginBottom: 16 }}>
          {tabs.map(([id, label, n]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
              {label}{n > 0 && <span className="nav-count" style={{ marginLeft: 6 }}>{n}</span>}
            </button>
          ))}
        </div>
      )}
      {tab === 'rates' ? <Rates onChanged={reloadCounts} /> : <BookingRequests kind={tab} onChanged={reloadCounts} />}
    </>
  );
}

/** Discounts or extensions waiting for the owner, with Approve / Reject. */
function BookingRequests({ kind, onChanged }) {
  const toast = useToast();
  const [open, setOpen] = useState(null);
  const { data, loading, error, reload } = useAsync(() => api('/bookings/approvals'), []);
  const rows = data?.[kind] || [];
  const changed = () => { reload(); onChanged(); };
  const decide = async (row, decision) => {
    try {
      if (kind === 'discounts') await api(`/bookings/${row.id}/discount-decision`, { method: 'POST', body: { decision } });
      else await api(`/bookings/extensions/${row.id}/decision`, { method: 'POST', body: { decision } });
      toast(decision === 'approve' ? 'Approved' : 'Rejected', 'success');
      changed();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="card">
      <ErrorAlert error={error} />
      {loading && !data ? <Loading /> : !rows.length ? (
        <Empty title={kind === 'discounts' ? 'No discounts waiting' : 'No extensions waiting'}>
          {kind === 'discounts' ? 'When an agent gives a discount, it shows here for your approval.' : 'When an agent extends a stay, it shows here for your approval.'}
        </Empty>
      ) : (
        <div className="table-wrap">
          <table className="table table-fit">
            <thead><tr><th>Guest</th><th>Stay</th><th>{kind === 'discounts' ? 'Discount' : 'Extension'}</th><th className="right">Actions</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="Guest" className="cell-guest">
                    <button className="link-btn cell-main" onClick={() => setOpen(kind === 'discounts' ? r.id : r.booking_id)}>{r.guest_name}</button>
                    <span className="cell-sub">{r.room_code} · {r.reference} · by {r.requested_by_name || '—'}</span>
                  </td>
                  <td data-label="Stay">
                    <span className="nowrap">{fmtShort(r.check_in)} {fmtRange(r.check_in, r.eta_hours)}</span>
                    <span className="cell-sub">{kind === 'discounts' ? `${stayLabel(r)} · total ${money(r.total_amount)}` : `out ${fmtDate(r.old_check_out)} ${fmtRange(r.old_check_out)}`}</span>
                  </td>
                  <td data-label={kind === 'discounts' ? 'Discount' : 'Extension'} className="num">
                    {kind === 'discounts' ? (
                      <><b>−{money(r.discount_amount)}</b><span className="cell-sub">{r.discount_reason || 'No reason given'}</span></>
                    ) : (
                      <><b>+{hoursLabel(r.hours)} · +{money(r.amount)}</b><span className="cell-sub">new out {fmtDate(r.new_check_out)} {fmtRange(r.new_check_out)}</span></>
                    )}
                  </td>
                  <td data-label="Actions" className="right">
                    <div className="actions actions-wrap">
                      <button className="btn btn-primary btn-sm" onClick={() => decide(r, 'approve')}><Check size={14} /> Approve</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => decide(r, 'reject')}><X size={14} /> Reject</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <BookingDetail id={open} onClose={() => setOpen(null)} onChanged={changed} />}
    </div>
  );
}

/** Holiday rates and minimum nights: admin asks, the owner approves. */
function Rates({ onChanged }) {
  const { can } = useAuth();
  const toast = useToast();
  const owner = can('rates.approve');
  const [modal, setModal] = useState(null); // 'holiday' | 'min'
  const { data, loading, error, reload } = useAsync(() => api('/rates'), []);

  const act = async (rule, path, body, msg) => {
    try {
      await api(`/rates/${rule.id}/${path}`, { method: 'POST', body });
      toast(msg, 'success');
      reload(); onChanged();
    } catch (e) { toast(e.message, 'error'); }
  };
  const roomsText = (ids) => (!ids || !ids.length ? 'All rooms'
    : ids.map((id) => data.rooms.find((r) => r.id === id)?.code || `#${id}`).join(', '));

  return (
    <>
      <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end', marginBottom: 12 }}>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={() => setModal('min')}><MoonStar size={16} /> Minimum nights</button>
          <button className="btn btn-primary" onClick={() => setModal('holiday')}><Plus size={16} /> Holiday rate</button>
        </div>
      </div>

      {data && (
        <div className="alert" style={{ marginBottom: 20, background: 'var(--purple-50)', border: '1px solid var(--purple-200)' }}>
          <b>Minimum stay right now:</b> {nightsLabel(data.min_nights)}
          {data.min_nights > 0 ? ' · 12-hour stays are off for guests and agents.' : ' · 12-hour stays are allowed.'}
          {data.pending > 0 && <> · <b>{data.pending}</b> request{data.pending > 1 ? 's' : ''} waiting for the owner.</>}
        </div>
      )}

      <div className="card">
        <ErrorAlert error={error} />
        {loading && !data ? <Loading /> : !data?.rules.length ? (
          <Empty title="No holiday rates yet">Add one for Christmas, New Year or any busy dates.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table table-fit">
              <thead>
                <tr><th>Rule</th><th>Dates</th><th>Change</th><th>Status</th>{owner && <th className="right">Actions</th>}</tr>
              </thead>
              <tbody>
                {data.rules.map((r) => {
                  const [tone, label] = STATUS[r.status];
                  const holiday = r.kind === 'holiday';
                  const past = holiday && r.end_date < todayStr();
                  return (
                    <tr key={r.id}>
                      <td data-label="Rule" className="cell-guest">
                        <span className="cell-main">{holiday ? r.name : 'Minimum nights'}</span>
                        <span className="cell-sub">{holiday ? roomsText(r.room_ids) : 'Every room'}</span>
                      </td>
                      <td data-label="Dates">
                        {holiday ? <span className="nowrap">{fmtShort(r.start_date)} → {fmtDate(r.end_date)}</span> : <span className="muted">Every day</span>}
                        {past && <span className="cell-sub">Ended</span>}
                      </td>
                      <td data-label="Change" className="num">
                        {holiday ? <b>+{money(r.amount)} / night</b> : <b>{nightsLabel(r.min_nights)}</b>}
                      </td>
                      <td data-label="Status">
                        <Badge tone={tone}>{label}</Badge>
                        <span className="cell-sub">
                          By {r.requested_by_name || 'someone'}{r.decided_by_name && r.status !== 'pending' && r.decided_by_name !== r.requested_by_name ? ` · ${r.status} by ${r.decided_by_name}` : ''}
                        </span>
                      </td>
                      {owner && (
                        <td data-label="Actions" className="right">
                          <div className="actions actions-wrap">
                            {r.status === 'pending' && (
                              <>
                                <button className="btn btn-primary btn-sm" onClick={() => act(r, 'decision', { decision: 'approve' }, 'Approved. It applies to new bookings now.')}><Check size={14} /> Approve</button>
                                <button className="btn btn-ghost btn-sm" onClick={() => act(r, 'decision', { decision: 'reject' }, 'Request rejected')}><X size={14} /> Reject</button>
                              </>
                            )}
                            {r.status === 'approved' && holiday && !past && (
                              <button className="btn btn-ghost btn-sm" onClick={() => window.confirm(`Switch off "${r.name}"? New bookings go back to the normal rate.`) && act(r, 'off', {}, 'Holiday rate switched off')}>
                                <Power size={14} /> Switch off
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>
        Bookings already made keep their price. If two holiday rates cover the same night, the bigger amount is used.
      </p>

      {modal === 'holiday' && data && <HolidayModal rooms={data.rooms} owner={owner} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); onChanged(); }} />}
      {modal === 'min' && data && <MinNightsModal current={data.min_nights} owner={owner} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); onChanged(); }} />}
    </>
  );
}

function HolidayModal({ rooms, owner, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', start_date: todayStr(), end_date: todayStr(), amount: '' });
  const [picked, setPicked] = useState(() => new Set(rooms.map((r) => r.id)));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const all = picked.size === rooms.length;
  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const amt = Number(f.amount) || 0;

  const submit = async (e) => {
    e.preventDefault();
    if (!picked.size) { setError(new Error('Pick at least one room.')); return; }
    setBusy(true); setError(null);
    try {
      const out = await api('/rates/holiday', { method: 'POST', body: { ...f, amount: amt, room_ids: all ? null : [...picked] } });
      toast(out.status === 'approved' ? 'Holiday rate saved and applied' : 'Sent to the owner for approval', 'success');
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <Modal title="Holiday rate" onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" form="holiday-form" disabled={busy}>{busy ? 'Saving…' : owner ? 'Save and apply' : 'Send for approval'}</button></>}>
      <form id="holiday-form" className="stack" onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="form-grid">
          <Field label="Name" className="span-2"><input className="input" placeholder="e.g. Christmas 2026" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={120} /></Field>
          <Field label="First night"><input type="date" className="input" min={todayStr()} value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value, end_date: f.end_date < e.target.value ? e.target.value : f.end_date })} required /></Field>
          <Field label="Last night"><input type="date" className="input" min={f.start_date} value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} required /></Field>
          <Field label="Add per night (₱)" className="span-2"><input type="number" min="1" step="1" className="input" placeholder="e.g. 300" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required /></Field>
        </div>
        <div>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <b className="small">Rooms</b>
            <button type="button" className="link-btn" onClick={() => setPicked(all ? new Set() : new Set(rooms.map((r) => r.id)))}>{all ? 'Untick all' : 'Tick all'}</button>
          </div>
          <div className="rate-rooms">
            {rooms.map((r) => (
              <label key={r.id} className={`rate-room ${picked.has(r.id) ? 'on' : ''}`}>
                <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                <span><b>{r.code}</b> {r.name}
                  <small>{money(r.rate_per_night)}{amt > 0 && picked.has(r.id) ? ` → ${money(Number(r.rate_per_night) + amt)}` : ''} / night</small>
                </span>
              </label>
            ))}
          </div>
        </div>
        <p className="small muted">A 12-hour stay that starts on these dates also pays {amt > 0 ? money(amt) : 'the amount'} once.{owner ? '' : ' The owner has to approve this before prices change.'}</p>
      </form>
    </Modal>
  );
}

function MinNightsModal({ current, owner, onClose, onSaved }) {
  const toast = useToast();
  const [n, setN] = useState(String(current || 0));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const out = await api('/rates/min-nights', { method: 'POST', body: { min_nights: Number(n) } });
      toast(out.status === 'approved' ? 'Minimum stay updated' : 'Sent to the owner for approval', 'success');
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  return (
    <Modal title="Minimum nights" onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" form="min-form" disabled={busy || Number(n) === Number(current)}>{busy ? 'Saving…' : owner ? 'Save and apply' : 'Send for approval'}</button></>}>
      <form id="min-form" className="stack" onSubmit={submit}>
        <ErrorAlert error={error} />
        <p className="muted">Right now: <b>{nightsLabel(current)}</b>.</p>
        <Field label="Guests must book at least">
          <select className="input" value={n} onChange={(e) => setN(e.target.value)}>
            <option value="0">No minimum (12-hour stays allowed)</option>
            {[1, 2, 3, 4, 5, 6, 7].map((k) => <option key={k} value={k}>{nightsLabel(k)}</option>)}
          </select>
        </Field>
        <p className="small muted">
          <CalendarHeart size={13} style={{ verticalAlign: '-2px' }} /> With a minimum, 12-hour stays are turned off and shorter stays are refused on the guest website and for agents. The owner can still book a shorter stay by hand.
          {owner ? '' : ' The owner has to approve this first.'}
        </p>
      </form>
    </Modal>
  );
}
