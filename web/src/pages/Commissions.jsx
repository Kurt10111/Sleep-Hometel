import { useEffect, useState } from 'react';
import { BadgeCheck, CalendarClock, HandCoins, Undo2, Wallet } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { COMMISSION_TONE, commissionState, fmtShort, METHODS, money, stayShort, thisMonth } from '../format';
import MonthPicker from '../components/MonthPicker';
import BookingDetail from '../components/BookingDetail';
import { Badge, Empty, ErrorAlert, Field, Loading, Modal, Stat, useAsync, useToast } from '../components/ui';

const STATES = { '': 'All', unpaid: 'Unpaid', not_set: 'Not set', released: 'Released' };
const today = () => new Date().toLocaleDateString('en-CA');

/** Commission amount typed straight into the row; saves when you leave the box or press Enter. */
function FeeInput({ row, onSaved }) {
  const toast = useToast();
  const [v, setV] = useState(row.agent_fee ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(row.agent_fee ?? ''), [row.agent_fee]);
  const save = async () => {
    const next = v === '' ? null : Number(v);
    if (next === (row.agent_fee == null ? null : Number(row.agent_fee))) return;
    if (next != null && (Number.isNaN(next) || next < 0)) { toast('Enter a valid amount', 'error'); return; }
    setBusy(true);
    try {
      await api(`/bookings/${row.id}`, { method: 'PATCH', body: { agent_fee: next } });
      toast(`Commission saved for ${row.guest_name}`);
      onSaved();
    } catch (e) { toast(e.message, 'error'); setV(row.agent_fee ?? ''); } finally { setBusy(false); }
  };
  return (
    <input className="input fee-input num" type="number" min="0" step="1" inputMode="decimal" placeholder="Enter ₱"
      aria-label={`Commission for ${row.guest_name}`} value={v} disabled={busy}
      onChange={(e) => setV(e.target.value)} onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onClick={(e) => e.stopPropagation()} />
  );
}

/** Confirm a payout: shows the total per agent, then writes one expense per agent. */
function ReleaseModal({ rows, onClose, onDone }) {
  const toast = useToast();
  const [method, setMethod] = useState('cash');
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const groups = rows.reduce((m, r) => ({ ...m, [r.agent_name]: [...(m[r.agent_name] || []), r] }), {});
  const total = rows.reduce((s, r) => s + Number(r.agent_fee), 0);
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const out = await api('/commissions/release', { method: 'POST', body: { booking_ids: rows.map((r) => r.id), payment_method: method, expense_date: date } });
      toast(`Released ${money(total)}. Added to Expenses.`, 'success');
      onDone(out);
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <Modal title="Release commission" onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? 'Releasing…' : `Release ${money(total)}`}</button></>}>
      <div className="stack">
        <ErrorAlert error={error} />
        <table className="table">
          <thead><tr><th>Agent</th><th className="right">Bookings</th><th className="right">Amount</th></tr></thead>
          <tbody>
            {Object.entries(groups).map(([agent, list]) => (
              <tr key={agent}><td className="cell-main">{agent}</td><td className="right num">{list.length}</td>
                <td className="right num"><b>{money(list.reduce((s, r) => s + Number(r.agent_fee), 0))}</b></td></tr>
            ))}
          </tbody>
        </table>
        <div className="form-grid">
          <Field label="Paid via">
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
              {['cash', 'gcash', 'bank_transfer'].map((k) => <option key={k} value={k}>{METHODS[k]}</option>)}
            </select>
          </Field>
          <Field label="Date released"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
        </div>
        <p className="small muted">This adds one Agent Commission expense per agent on that date, so Cash on Hand goes down by {money(total)}.</p>
      </div>
    </Modal>
  );
}

/** Commissions tab: filter by agent and month, type fees, release in one go. */
export default function Commissions() {
  const { can } = useAuth();
  const toast = useToast();
  const owner = can('commissions.manage');
  const [f, setF] = useState({ month: thisMonth(), agent: '', state: '' });
  const [releasing, setReleasing] = useState(null);
  const [openId, setOpenId] = useState(null);
  const { data, loading, error, reload } = useAsync(() => api('/commissions', { query: f }), [f]);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const payable = (data?.rows || []).filter((r) => r.agent_fee != null && Number(r.agent_fee) > 0 && !r.commission_released_at);
  const payableTotal = payable.reduce((s, r) => s + Number(r.agent_fee), 0);

  const undo = async (r) => {
    if (!window.confirm(`Un-release ${money(r.agent_fee)} for ${r.guest_name}? It will be taken out of Expenses.`)) return;
    try {
      await api(`/bookings/${r.id}/commission-release`, { method: 'POST', body: { released: false } });
      toast('Commission marked unpaid. Expenses updated.');
      reload();
    } catch (e) { toast(e.message, 'error'); }
  };

  const t = data?.totals;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Commissions</h1>
          <p>{owner ? 'Pick an agent, enter each commission, then release the total. Released commission is added to Expenses.' : 'Agent commissions set and released by the owner.'}</p>
        </div>
        {owner && payable.length > 0 && (
          <button className="btn btn-primary" onClick={() => setReleasing(payable)}>
            <HandCoins size={16} /> Release {f.agent ? `${f.agent} ` : 'all '}{money(payableTotal)}
          </button>
        )}
      </div>

      {t && (
        <div className="grid grid-4" style={{ marginBottom: 20 }}>
          <Stat icon={CalendarClock} label={`Bookings · ${data.label}`} value={t.bookings} sub={f.agent || 'All agents'} />
          <Stat icon={Wallet} label="Commission earned" value={money(t.earned)} sub="Amounts set" />
          <Stat icon={BadgeCheck} label="Released" value={money(t.released)} accent="green" sub="Already in Expenses" />
          <Stat icon={HandCoins} label="To release" value={money(t.unpaid)} accent="amber" sub={`${payable.length} booking${payable.length === 1 ? '' : 's'} ready`} />
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <div className="toolbar">
            <MonthPicker value={f.month} onChange={set('month')} />
            <select className="input" value={f.agent} onChange={(e) => set('agent')(e.target.value)} aria-label="Agent">
              <option value="">All agents</option>
              {[...new Set([...(data?.agents || []), ...(f.agent ? [f.agent] : [])])].map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <select className="input" value={f.state} onChange={(e) => set('state')(e.target.value)} aria-label="Commission state">
              {Object.entries(STATES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          {data && <span className="muted small">{data.rows.length} booking{data.rows.length === 1 ? '' : 's'}</span>}
        </div>
        <ErrorAlert error={error} />
        {loading && !data ? <Loading /> : data?.rows.length === 0 ? (
          <Empty title="No agent bookings here">Try another month, agent or state.</Empty>
        ) : data && (
          <div className="table-wrap">
            <table className="table table-click table-fit">
              <thead>
                <tr>
                  <th>Guest</th><th>Agent</th><th>Stay</th>
                  <th className="right">Booking total</th><th className="right">Commission</th><th>State</th>{owner && <th />}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => {
                  const state = commissionState(r);
                  const released = !!r.commission_released_at;
                  return (
                    <tr key={r.id} onClick={() => setOpenId(r.id)}>
                      <td data-label="Guest" className="cell-guest"><span className="cell-main">{r.guest_name}</span><span className="cell-sub">{r.room_code} · {r.reference}</span></td>
                      <td data-label="Agent" className="nowrap">{r.agent_name}</td>
                      <td data-label="Stay"><span className="nowrap">{fmtShort(r.check_in)}</span><span className="cell-sub">{stayShort(r)}</span></td>
                      <td data-label="Booking total" className="right num">{money(r.total_amount)}</td>
                      <td data-label="Commission" className="right num">
                        {owner && !released ? <FeeInput row={r} onSaved={reload} />
                          : <b>{r.agent_fee != null ? money(r.agent_fee) : '—'}</b>}
                      </td>
                      <td data-label="State"><Badge tone={COMMISSION_TONE[state]}>{state}</Badge></td>
                      {owner && (
                        <td data-label="Action" className="right nowrap" onClick={(e) => e.stopPropagation()}>
                          {released ? (
                            <button className="btn btn-ghost btn-sm" onClick={() => undo(r)}><Undo2 size={14} /> Undo</button>
                          ) : (
                            <button className="btn btn-secondary btn-sm" disabled={!(Number(r.agent_fee) > 0)}
                              title={Number(r.agent_fee) > 0 ? '' : 'Enter the commission first'}
                              onClick={() => setReleasing([r])}>Release</button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>{f.agent || 'All agents'} · {t.bookings} booking{t.bookings === 1 ? '' : 's'}</td>
                  <td data-label="Earned" className="right num">{money(t.earned)}</td>
                  <td data-label="Released / unpaid" colSpan={owner ? 2 : 1} className="small">
                    <span className="text-green">Released {money(t.released)}</span> · <span className="text-red">Unpaid {money(t.unpaid)}</span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {releasing && <ReleaseModal rows={releasing} onClose={() => setReleasing(null)} onDone={() => { setReleasing(null); reload(); }} />}
      {openId && <BookingDetail id={openId} onClose={() => setOpenId(null)} onChanged={reload} />}
    </>
  );
}
