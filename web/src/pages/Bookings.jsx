import { useState } from 'react';
import { BellRing, Plus, Search } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { COMMISSION_TONE, commissionState, fmtShort, METHODS, money, STATUS, stayShort, thisMonth } from '../format';
import BookingForm from '../components/BookingForm';
import BookingDetail from '../components/BookingDetail';
import MonthPicker from '../components/MonthPicker';
import { Badge, Empty, ErrorAlert, Loading, Pager, StatusBadge, useAsync } from '../components/ui';
import { CopyButton } from '../components/PhoneInput';
import { prettyPhone } from '../phone';

/** Guest number under the name, with a Copy button for texting or calling. */
function PhoneLine({ phone }) {
  if (!phone) return null;
  const digits = String(phone).replace(/[^\d+]/g, '');
  return (
    <span className="cell-sub phone-line">
      <span className="num">{prettyPhone(digits)}</span>
      <CopyButton text={digits} className="btn btn-ghost btn-copy" />
    </span>
  );
}

/** Every pending request, any month: online and agent requests must never hide behind the month filter. */
function PendingRequests({ onOpen, refreshKey }) {
  const { data } = useAsync(() => api('/bookings', { query: { status: 'pending', limit: 50 } }), [refreshKey]);
  if (!data?.data.length) return null;
  return (
    <div className="card pending-card" style={{ marginBottom: 20 }}>
      <div className="card-head">
        <div className="row" style={{ gap: 10 }}>
          <BellRing size={18} color="var(--amber)" aria-hidden />
          <h3>Waiting for confirmation</h3>
          <Badge tone="amber">{data.total}</Badge>
        </div>
        <span className="small muted">New requests from guests and agents, newest first. Click one to confirm or cancel.</span>
      </div>
      <div className="table-wrap">
        <table className="table table-click table-fit">
          <thead><tr><th>Guest</th><th>Room</th><th>Check-in → out</th><th>From</th><th className="right">Total</th></tr></thead>
          <tbody>
            {data.data.map((b) => (
              <tr key={b.id} onClick={() => onOpen(b.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(b.id)}>
                <td data-label="Guest" className="cell-guest"><span className="cell-main">{b.guest_name}</span>
                  <span className="cell-sub">{b.reference} · received {fmtShort(b.created_at)}</span>
                  <PhoneLine phone={b.guest_phone} /></td>
                <td data-label="Room" className="nowrap">{b.room_code}</td>
                <td data-label="Check-in → out" className="date">{fmtShort(b.check_in)} → {fmtShort(b.check_out)}</td>
                <td data-label="From" className="nowrap">{b.source === 'online' ? 'Website' : b.source === 'agent' ? 'Agent' : 'Staff'}</td>
                <td data-label="Total" className="right num">{money(b.total_amount)}
                  {Number(b.proofs_pending) > 0 && <span className="cell-sub"><Badge tone="amber">DP receipt to check</Badge></span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Bookings ledger: the same columns as the Sleep Hometel spreadsheet. */
export default function Bookings() {
  const { can, user } = useAuth();
  const [filters, setFilters] = useState({ q: '', status: '', month: thisMonth() });
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, reload: reloadList } = useAsync(
    () => api('/bookings', { query: { ...filters, page, limit: 25 } }),
    [filters, page],
  );
  const reload = () => { reloadList(); setRefresh((n) => n + 1); };
  const set = (k) => (v) => { setPage(1); setFilters((f) => ({ ...f, [k]: v })); };
  const own = !can('bookings.view_all');
  const t = data?.totals;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{own ? 'My bookings' : 'Bookings'}</h1>
          <p>{own ? `Bookings you made or that are credited to you, ${user.full_name}.` : 'Every stay this month, with payments and agent commission, like the spreadsheet.'}</p>
        </div>
        {can('bookings.create') && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> New booking</button>
        )}
      </div>

      {can('bookings.approve') && <PendingRequests onOpen={setOpenId} refreshKey={refresh} />}

      <div className="card">
        <div className="card-head">
          <div className="toolbar">
            <MonthPicker value={filters.month} onChange={set('month')} />
            <div style={{ position: 'relative' }}>
              <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
              <input className="input" style={{ paddingLeft: 32, minWidth: 220 }} placeholder="Guest, reference, phone…" aria-label="Search bookings"
                value={filters.q} onChange={(e) => set('q')(e.target.value)} />
            </div>
            <select className="input" value={filters.status} onChange={(e) => set('status')(e.target.value)} aria-label="Status">
              <option value="">All statuses</option>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          {data && <span className="muted small">{data.total} booking{data.total === 1 ? '' : 's'}</span>}
        </div>
        <ErrorAlert error={error} />
        {loading && !data ? <Loading /> : data?.data.length === 0 ? (
          <Empty title="No bookings this month">Try another month or clear the filters{can('bookings.create') ? ', or add a new booking' : ''}.</Empty>
        ) : data && (
          <>
            <div className="table-wrap">
              <table className="table table-click table-fit">
                <thead>
                  <tr>
                    <th>Guest</th><th>Stay</th>
                    <th className="right">Total</th><th className="right">Paid</th><th className="right">Balance</th>
                    <th>Agent</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.data.map((b) => {
                    const showFee = 'agent_fee' in b;
                    const owes = Number(b.balance) > 0 && !['cancelled', 'no_show'].includes(b.status);
                    const state = commissionState(b);
                    return (
                      <tr key={b.id} onClick={() => setOpenId(b.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpenId(b.id)}>
                        <td data-label="Guest" className="cell-guest">
                          <span className="cell-main">{b.guest_name}</span>
                          <span className="cell-sub">{b.room_code} · {b.guests_count} pax · {b.reference}</span>
                          <PhoneLine phone={b.guest_phone} />
                        </td>
                        <td data-label="Stay">
                          <span className="nowrap">{fmtShort(b.check_in)} → {fmtShort(b.check_out)}</span>
                          <span className="cell-sub">{stayShort(b)}{Number(b.eta_hours) > 0 ? ` · ETA +${b.eta_hours}h` : ''}</span>
                        </td>
                        <td data-label="Total" className="right num"><b>{money(b.total_amount)}</b>
                          {b.discount_status === 'pending' && <span className="cell-sub"><Badge tone="amber">Discount −{money(b.discount_amount)} waiting</Badge></span>}
                          {b.discount_status === 'approved' && <span className="cell-sub">less {money(b.discount_amount)}</span>}
                        </td>
                        <td data-label="Paid" className="right">
                          <span className="num">DP {money(b.downpayment)}</span>
                          <span className="cell-sub num">Walk-in {money(b.walkin)}{b.payment_mode ? ` · ${METHODS[b.payment_mode]}` : ''}</span>
                          {Number(b.proofs_pending) > 0 && <span className="cell-sub"><Badge tone="amber">DP receipt to check</Badge></span>}
                        </td>
                        <td data-label="Balance" className={`right num ${owes ? 'text-red' : 'muted'}`}>{owes ? money(b.balance) : '—'}</td>
                        <td data-label="Agent">
                          <span>{b.agent_name || <span className="muted">Walk-in</span>}</span>
                          {showFee && b.agent_fee != null && (
                            <span className="cell-sub">{money(b.agent_fee)} <Badge tone={COMMISSION_TONE[state]}>{state}</Badge></span>
                          )}
                        </td>
                        <td data-label="Status">
                          <StatusBadge status={b.status} />
                          <span className="cell-sub">Received {fmtShort(b.created_at)}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {t && (
                  <tfoot>
                    <tr>
                      <td colSpan={2}>Total sales <span className="cell-sub" style={{ fontWeight: 400 }}>Confirmed, checked-in and checked-out</span></td>
                      <td data-label="Total" className="right num">{money(t.total_amount)}</td>
                      <td data-label="Paid" className="right num">DP {money(t.downpayment)}<span className="cell-sub">Walk-in {money(t.walkin)}</span></td>
                      <td data-label="Balance" className={`right num ${Number(t.balance) > 0 ? 'text-red' : ''}`}>{money(t.balance)}</td>
                      <td data-label="Commission" colSpan={2} className="num">Commission {money(t.agent_fee)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            <Pager page={data.page} limit={data.limit} total={data.total} onPage={setPage} />
          </>
        )}
      </div>

      {creating && <BookingForm onClose={() => setCreating(false)} onSaved={(b) => { setCreating(false); reload(); setOpenId(b.id); }} />}
      {openId && <BookingDetail id={openId} onClose={() => setOpenId(null)} onChanged={reload} />}
    </>
  );
}
