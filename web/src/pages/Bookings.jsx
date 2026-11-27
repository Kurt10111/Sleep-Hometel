import { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmtDate, fmtShort, money, STATUS, stayLabel } from '../format';
import BookingForm from '../components/BookingForm';
import BookingDetail from '../components/BookingDetail';
import { Empty, ErrorAlert, Loading, Pager, PaymentBadge, StatusBadge, useAsync } from '../components/ui';

export default function Bookings() {
  const { can, user } = useAuth();
  const [filters, setFilters] = useState({ q: '', status: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);
  const { data, loading, error, reload } = useAsync(
    () => api('/bookings', { query: { ...filters, page, limit: 20 } }),
    [filters, page],
  );
  const set = (k) => (e) => { setPage(1); setFilters((f) => ({ ...f, [k]: e.target.value })); };
  const own = !can('bookings.view_all');

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{own ? 'My bookings' : 'Bookings'}</h1>
          <p>{own ? `Bookings you created as ${user.full_name}.` : 'Every reservation across all rooms, agents and sources.'}</p>
        </div>
        {can('bookings.create') && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> New booking</button>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <div className="toolbar">
            <div style={{ position: 'relative' }}>
              <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
              <input className="input" style={{ paddingLeft: 32, minWidth: 240 }} placeholder="Guest, reference, phone…" value={filters.q} onChange={set('q')} />
            </div>
            <select className="input" value={filters.status} onChange={set('status')}>
              <option value="">All statuses</option>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <input type="date" className="input" value={filters.from} onChange={set('from')} title="Staying from" />
            <input type="date" className="input" value={filters.to} onChange={set('to')} title="Staying until" />
          </div>
        </div>
        <ErrorAlert error={error} />
        {loading && !data ? <Loading /> : data?.data.length === 0 ? (
          <Empty title="No bookings match">Try clearing the filters{can('bookings.create') ? ' or create a new booking' : ''}.</Empty>
        ) : data && (
          <>
            <div className="table-wrap">
              <table className="table table-click">
                <thead>
                  <tr>
                    <th>Reference</th><th>Guest</th><th>Room</th><th>Stay</th><th>Status</th><th>Payment</th>
                    {!own && <th>Agent</th>}<th className="right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.data.map((b) => (
                    <tr key={b.id} onClick={() => setOpenId(b.id)}>
                      <td><b>{b.reference}</b></td>
                      <td>{b.guest_name}<div className="small muted">{b.guests_count} guest{b.guests_count > 1 ? 's' : ''}</div></td>
                      <td>{b.room_code}<div className="small muted">{b.room_name}</div></td>
                      <td>{fmtShort(b.check_in)} → {fmtDate(b.check_out)}<div className="small muted">{stayLabel(b)}{b.source === 'online' ? ' · online' : ''}</div></td>
                      <td><StatusBadge status={b.status} /></td>
                      <td><PaymentBadge status={b.payment_status} /></td>
                      {!own && <td>{b.agent_name || <span className="muted">Direct</span>}</td>}
                      <td className="right num"><b>{money(b.total_amount)}</b></td>
                    </tr>
                  ))}
                </tbody>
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
