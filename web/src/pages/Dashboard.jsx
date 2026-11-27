import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BedDouble, CalendarClock, DoorOpen, Hourglass, Inbox, LogIn, LogOut, Plus, Receipt, TrendingUp, Wallet } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmtDate, fmtShort, money } from '../format';
import { NetTrendChart } from '../components/Charts';
import BookingForm from '../components/BookingForm';
import BookingDetail from '../components/BookingDetail';
import { Empty, ErrorAlert, Loading, Stat, StatusBadge, useAsync } from '../components/ui';

const GREETING = {
  superadmin: 'Full system overview: operations, finances and accounts.',
  owner: 'How the business is doing today and this month.',
  admin: "Today's operations and what needs your attention.",
  agent: 'Check availability, book your clients and track your bookings.',
};

export default function Dashboard() {
  const { user, can } = useAuth();
  const { data, loading, error, reload } = useAsync(() => api('/reports/overview'), []);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);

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
            <Stat icon={TrendingUp} label={`Gross sales · ${data.finance.month}`} value={money(data.finance.gross)} sub={`${data.finance.bookings} bookings · ${money(data.finance.collected)} collected`} />
            <Stat icon={Receipt} label="Expenses" value={money(data.finance.expenses)} accent="red" />
            <Stat icon={Wallet} label="Net profit" value={money(data.finance.net)} sub={`${(data.finance.margin * 100).toFixed(1)}% margin`} accent="green" />
          </div>
        </div>
      )}

      {data?.mine && (
        <div className="grid grid-3">
          <Stat icon={CalendarClock} label={`My bookings · ${data.mine.month}`} value={data.mine.bookings} sub="Confirmed or completed" />
          <Stat icon={BedDouble} label="Booking value" value={money(data.mine.value)} />
          <Stat icon={Wallet} label="Est. commission" value={money(data.mine.est_commission)} sub={`${Number(data.mine.commission_rate)}% rate`} accent="green" />
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h3>{data?.mine ? 'My upcoming bookings' : 'Upcoming arrivals'}</h3>
          <Link to="/app/bookings" className="btn btn-ghost btn-sm">View all</Link>
        </div>
        {data?.upcoming.length === 0 ? <Empty title="No upcoming bookings" /> : (
          <div className="table-wrap">
            <table className="table table-click">
              <thead><tr><th>Reference</th><th>Guest</th><th>Room</th><th>Stay</th><th>Status</th></tr></thead>
              <tbody>
                {data?.upcoming.map((b) => (
                  <tr key={b.id} onClick={() => setOpenId(b.id)}>
                    <td><b>{b.reference}</b></td>
                    <td>{b.guest_name}</td>
                    <td>{b.room_code}</td>
                    <td>{fmtShort(b.check_in)} → {fmtDate(b.check_out)}</td>
                    <td><StatusBadge status={b.status} /></td>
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
