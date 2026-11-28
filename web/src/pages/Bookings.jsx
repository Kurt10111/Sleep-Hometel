import { useState } from 'react';
import { BellRing, Plus, Search } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { COMMISSION_TONE, commissionState, fmtShort, METHODS, money, STATUS, stayShort, thisMonth } from '../format';
import BookingForm from '../components/BookingForm';
import BookingDetail from '../components/BookingDetail';
import MonthPicker from '../components/MonthPicker';
import { Badge, Empty, ErrorAlert, Loading, Pager, StatusBadge, useAsync } from '../components/ui';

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
        <table className="table table-click" style={{ minWidth: 760 }}>
          <thead><tr><th>Received</th><th>Guest</th><th>Room</th><th>Check-in → out</th><th>Source</th><th className="right">Total</th></tr></thead>
          <tbody>
            {data.data.map((b) => (
              <tr key={b.id} onClick={() => onOpen(b.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(b.id)}>
                <td className="date">{fmtShort(b.created_at)}</td>
                <td><span className="cell-main">{b.guest_name}</span><span className="cell-sub">{b.reference}{b.guest_phone ? ` · ${b.guest_phone}` : ''}</span></td>
                <td className="nowrap">{b.room_code}</td>
                <td className="date">{fmtShort(b.check_in)} → {fmtShort(b.check_out)}</td>
                <td className="nowrap">{b.source === 'online' ? 'Website' : b.source === 'agent' ? 'Agent' : 'Staff'}</td>
                <td className="right num">{money(b.total_amount)}</td>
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
              <table className="table table-click" style={{ minWidth: 1480 }}>
                <thead>
                  <tr>
                    <th>Date</th><th className="sticky-col">Guest</th><th>Room</th><th className="right">Pax</th>
                    <th>Check-in → out</th><th>Stay</th>
                    <th className="right">Total</th><th className="right">Downpayment</th><th className="right">Walk-in</th><th className="right">Balance</th>
                    <th>Mode</th><th>Agent</th><th className="right">Commission</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.data.map((b) => {
                    const showFee = 'agent_fee' in b;
                    const owes = Number(b.balance) > 0 && !['cancelled', 'no_show'].includes(b.status);
                    const state = commissionState(b);
                    return (
                      <tr key={b.id} onClick={() => setOpenId(b.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpenId(b.id)}>
                        <td className="date">{fmtShort(b.created_at)}</td>
                        <td className="sticky-col"><span className="cell-main">{b.guest_name}</span><span className="cell-sub">{b.reference}</span></td>
                        <td className="nowrap">{b.room_code}</td>
                        <td className="right num">{b.guests_count}</td>
                        <td className="date">{fmtShort(b.check_in)} → {fmtShort(b.check_out)}</td>
                        <td className="nowrap">{stayShort(b)}</td>
                        <td className="right num"><b>{money(b.total_amount)}</b></td>
                        <td className="right num">{money(b.downpayment)}</td>
                        <td className="right num">{money(b.walkin)}</td>
                        <td className={`right num ${owes ? 'text-red' : 'muted'}`}>{owes ? money(b.balance) : '—'}</td>
                        <td className="nowrap">{b.payment_mode ? METHODS[b.payment_mode] : <span className="muted">—</span>}</td>
                        <td className="nowrap">{b.agent_name || <span className="muted">Walk-in</span>}</td>
                        <td className="right num">
                          {showFee && b.agent_fee != null
                            ? <>{money(b.agent_fee)} <Badge tone={COMMISSION_TONE[state]}>{state}</Badge></>
                            : <span className="muted">—</span>}
                        </td>
                        <td><StatusBadge status={b.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
                {t && (
                  <tfoot>
                    <tr>
                      <td colSpan={6}>Total sales <span className="small muted" style={{ fontWeight: 400 }}>(confirmed, checked-in and checked-out)</span></td>
                      <td className="right num">{money(t.total_amount)}</td>
                      <td className="right num">{money(t.downpayment)}</td>
                      <td className="right num">{money(t.walkin)}</td>
                      <td className={`right num ${Number(t.balance) > 0 ? 'text-red' : ''}`}>{money(t.balance)}</td>
                      <td colSpan={2} />
                      <td className="right num">{money(t.agent_fee)}</td>
                      <td />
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
