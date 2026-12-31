import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BedDouble, CalendarClock, DoorOpen, Hourglass, Inbox, LogIn, LogOut, Plus, Receipt, TrendingUp, Wallet } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { COMMISSION_TONE, commissionState, fmtDate, fmtShort, money, stayShort, thisMonth } from '../format';
import MonthPicker from '../components/MonthPicker';
import { NetTrendChart } from '../components/Charts';
import BookingForm from '../components/BookingForm';
import BookingDetail from '../components/BookingDetail';
import { Badge, Empty, ErrorAlert, Loading, Stat, StatusBadge, useAsync } from '../components/ui';

const GREETING = {
  superadmin: 'Full system overview: operations, finances and accounts.',
  owner: 'How the business is doing today and this month.',
  admin: "Today's operations and what needs your attention.",
  agent: 'Check availability, book your clients and track your bookings.',
};

/** Agent view: number of credited bookings and commission per month (Released / Unpaid). */
function AgentCommissions({ onOpen }) {
  const [month, setMonth] = useState(thisMonth());
  const { data, loading, error } = useAsync(() => api('/reports/my-commissions', { query: { month } }), [month]);
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 18 }}>My commissions</h2>
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      <ErrorAlert error={error} />
      {loading && !data ? <Loading /> : data && (
        <>
          <div className="grid grid-3">
            <Stat icon={CalendarClock} label={`My bookings · ${data.label}`} value={data.bookings} sub="Confirmed or completed stays" />
            <Stat icon={BedDouble} label="Commission earned" value={money(data.earned)} sub="Amounts set by the owner" />
            <Stat icon={Wallet} label="Released" value={money(data.released)} sub={`Unpaid ${money(data.unpaid)}`} accent="green" />
          </div>
          <div className="card">
            {data.rows.length === 0 ? <Empty title="No bookings credited to you this month." /> : (
              <div className="table-wrap">
                <table className="table table-click table-fit">
                  <thead>
                    <tr><th>Guest</th><th>Stay</th><th className="right">Total</th><th className="right">Commission</th><th>State</th></tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => {
                      const state = commissionState(r);
                      return (
                        <tr key={r.id} onClick={() => onOpen(r.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(r.id)}>
                          <td data-label="Guest" className="cell-guest"><span className="cell-main">{r.guest_name}</span><span className="cell-sub">{r.room_code}</span></td>
                          <td data-label="Stay"><span className="nowrap">{fmtShort(r.check_in)}</span><span className="cell-sub">{stayShort(r)}</span></td>
                          <td data-label="Total" className="right num">{money(r.total_amount)}</td>
                          <td data-label="Commission" className="right num"><b>{r.agent_fee != null ? money(r.agent_fee) : '—'}</b></td>
                          <td data-label="State"><Badge tone={COMMISSION_TONE[state]}>{state}</Badge></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function Dashboard() {
  const { user, can } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api('/reports/overview'), []);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);
  const finance = can('reports.view');
  const { data: sheet } = useAsync(() => (finance ? api('/reports/summary') : Promise.resolve(null)), [finance]);

  if (loading && !data) return <Loading />;
  const ops = data?.operations;

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, {user.full_name.split(' ')[0]}</h1>
          <p>{GREETING[user.role]}</p>
        </div>
        <div className="row">
          {can('rooms.view') && <Link className="btn btn-secondary" to="/app/availability">Check availability</Link>}
          {can('bookings.create') && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> New booking</button>}
        </div>
      </div>
      <ErrorAlert error={error} />

      {ops && (
        <div className="grid grid-4">
          <Stat icon={LogIn} label="Arrivals today" value={ops.arrivals_today} sub="Pending or confirmed" />
          <Stat icon={LogOut} label="Departures today" value={ops.departures_today} sub="Currently checked-in" />
          <Stat icon={DoorOpen} label="Free tonight" value={`${ops.rooms_free_tonight}/${ops.rooms_total}`} sub={`${ops.in_house} room${ops.in_house === 1 ? '' : 's'} in-house`} accent="green" />
          {ops.new_inquiries !== undefined ? (
            <Stat icon={Inbox} label="New inquiries" value={ops.new_inquiries} sub={`${ops.pending} booking${ops.pending === 1 ? '' : 's'} pending approval`} accent="amber" />
          ) : (
            <Stat icon={Hourglass} label="Pending" value={ops.pending} sub="Awaiting admin confirmation" accent="amber" />
          )}
        </div>
      )}

      {data?.finance && (
        <div className="grid grid-2-1">
          <div className="card">
            <div className="card-head">
              <div>
                <h3>Net profit trend</h3>
                <p className="small muted">Last 6 months · gross sales minus expenses</p>
              </div>
              <Link to="/app/reports" className="btn btn-secondary btn-sm">Full report</Link>
            </div>
            <div className="card-body"><NetTrendChart data={data.finance.trend} /></div>
          </div>
          <div className="stack">
            {sheet ? (
              <>
                <Stat icon={TrendingUp} label={`Total sales · ${sheet.label}`} value={money(sheet.total_sales)} sub={`${Math.round(sheet.target_pct * 100)}% of ${money(sheet.target_sales)} target`} />
                <Stat icon={Receipt} label="Balance receivable" value={money(sheet.balance_receivable)} sub={`${money(sheet.total_cash_collected)} collected`} accent="red" />
                <Stat icon={Wallet} label="Cash on hand" value={money(sheet.cash_on_hand)} sub={`${money(sheet.cash_in_bank)} in bank`} accent="green" />
              </>
            ) : <Loading />}
          </div>
        </div>
      )}

      {user.role === 'agent' && <AgentCommissions onOpen={setOpenId} />}

      <div className="card">
        <div className="card-head">
          <h3>{data?.mine ? 'My upcoming bookings' : 'Upcoming arrivals'}</h3>
          <Link to="/app/bookings" className="btn btn-ghost btn-sm">View all</Link>
        </div>
        {data?.upcoming.length === 0 ? <Empty title="No upcoming bookings" /> : (
          <div className="table-wrap">
            <table className="table table-click table-fit">
              <thead><tr><th>Guest</th><th>Stay</th><th>Status</th></tr></thead>
              <tbody>
                {data?.upcoming.map((b) => (
                  <tr key={b.id} onClick={() => setOpenId(b.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpenId(b.id)}>
                    <td data-label="Guest" className="cell-guest"><span className="cell-main">{b.guest_name}</span><span className="cell-sub">{b.room_code} · {b.reference}</span></td>
                    <td data-label="Stay"><span className="nowrap">{fmtShort(b.check_in)} → {fmtDate(b.check_out)}</span><span className="cell-sub">{stayShort(b)}</span></td>
                    <td data-label="Status"><StatusBadge status={b.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {creating && <BookingForm onClose={() => setCreating(false)} onSaved={() => { setCreating(false); reload(); }} />}
      {openId && <BookingDetail id={openId} onClose={() => setOpenId(null)} onChanged={reload} />}
    </div>
  );
}
