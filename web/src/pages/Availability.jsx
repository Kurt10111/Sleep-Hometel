import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, GanttChart, Plus } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { addDays, fmtDate, todayStr } from '../format';
import Timeline, { TimelineLegend } from '../components/Timeline';
import MonthCalendar, { CalendarLegend, DayAgenda, gridStart } from '../components/MonthCalendar';
import BookingForm from '../components/BookingForm';
import BookingDetail from '../components/BookingDetail';
import { ErrorAlert, Loading, useAsync } from '../components/ui';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const shiftMonth = (m, n) => {
  const d = new Date(`${m}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};

export default function Availability() {
  const { can, user } = useAuth();
  const today = todayStr();
  const [view, setView] = useState('calendar');
  // Calendar state
  const [month, setMonth] = useState(`${today.slice(0, 7)}-01`);
  const [selected, setSelected] = useState(today);
  const [roomId, setRoomId] = useState(0);
  // Timeline state
  const [from, setFrom] = useState(addDays(today, -2));
  const [days, setDays] = useState(21);

  const [draft, setDraft] = useState(null);
  const [openId, setOpenId] = useState(null);

  const query = view === 'calendar' ? { from: gridStart(month), days: 42 } : { from, days };
  const { data, loading, error, reload } = useAsync(() => api('/rooms/availability', { query }), [view, month, from, days]);

  const canSee = (b) => can('bookings.view_all') || b.booked_by_user_id === user.id;
  const goMonth = (n) => {
    const m = shiftMonth(month, n);
    setMonth(m);
    setSelected(m.slice(0, 7) === today.slice(0, 7) ? today : m);
  };
  const goToday = () => { setMonth(`${today.slice(0, 7)}-01`); setSelected(today); };
  const pickDay = (d) => {
    setSelected(d);
    if (d.slice(0, 7) !== month.slice(0, 7)) setMonth(`${d.slice(0, 7)}-01`);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Room availability</h1>
          <p>{view === 'calendar' ? 'Tap a day to see every room and book a free one.' : 'Booked vs. open nights at a glance. Click an open cell to book.'}</p>
        </div>
        <div className="row">
          <div className="segmented view-toggle" role="tablist" aria-label="View">
            <button className={view === 'calendar' ? 'active' : ''} onClick={() => setView('calendar')}><CalendarDays size={15} /> Calendar</button>
            <button className={view === 'timeline' ? 'active' : ''} onClick={() => setView('timeline')}><GanttChart size={15} /> Timeline</button>
          </div>
          {can('bookings.create') && <button className="btn btn-primary" onClick={() => setDraft({ date: selected >= today ? selected : today })}><Plus size={16} /> New booking</button>}
        </div>
      </div>

      {view === 'calendar' ? (
        <div className="avail-layout">
          <div className="card">
            <div className="card-head cal-toolbar">
              <div className="month-nav">
                <button className="btn btn-secondary icon-btn" onClick={() => goMonth(-1)} aria-label="Previous month"><ChevronLeft size={16} /></button>
                <h2>{MONTHS[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}</h2>
                <button className="btn btn-secondary icon-btn" onClick={() => goMonth(1)} aria-label="Next month"><ChevronRight size={16} /></button>
              </div>
              <div className="row cal-filters">
                <button className="btn btn-secondary btn-sm" onClick={goToday}>Today</button>
                <select className="input" value={roomId} onChange={(e) => setRoomId(Number(e.target.value))} aria-label="Room">
                  <option value={0}>All rooms</option>
                  {data?.rooms.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
                </select>
              </div>
            </div>
            <div style={{ padding: '10px 16px 0' }}><CalendarLegend /></div>
            <ErrorAlert error={error} />
            {loading && !data ? <Loading /> : data && (
              <MonthCalendar data={data} month={month} roomId={roomId} selected={selected} onSelect={pickDay} today={today} />
            )}
          </div>

          <div className="card">
            {data && (
              <DayAgenda
                data={data}
                date={selected}
                roomId={roomId}
                today={today}
                canBook={can('bookings.create')}
                canOpen={canSee}
                onBook={(room, date) => setDraft({ room_id: room.id, date })}
                onOpen={(b) => setOpenId(b.id)}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="card-head">
            <div className="row">
              <button className="btn btn-secondary icon-btn" onClick={() => setFrom(addDays(from, -7))} aria-label="Previous week"><ChevronLeft size={16} /></button>
              <button className="btn btn-secondary btn-sm" onClick={() => setFrom(addDays(today, -2))}>Today</button>
              <button className="btn btn-secondary icon-btn" onClick={() => setFrom(addDays(from, 7))} aria-label="Next week"><ChevronRight size={16} /></button>
              <input type="date" className="input" style={{ width: 160 }} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
              <span className="muted small">{fmtDate(from)} – {fmtDate(addDays(from, days - 1))}</span>
            </div>
            <div className="segmented">
              {[14, 21, 31].map((n) => <button key={n} className={days === n ? 'active' : ''} onClick={() => setDays(n)}>{n} days</button>)}
            </div>
          </div>
          <div style={{ padding: '12px 20px' }}><TimelineLegend /></div>
          <ErrorAlert error={error} />
          {loading && !data ? <Loading /> : data && (
            <Timeline
              data={data}
              onCellClick={can('bookings.create') ? (room, date) => setDraft({ room_id: room.id, date }) : null}
              onBookingClick={(b) => canSee(b) && setOpenId(b.id)}
            />
          )}
        </div>
      )}

      {draft && <BookingForm initial={draft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); reload(); }} />}
      {openId && <BookingDetail id={openId} onClose={() => setOpenId(null)} onChanged={reload} />}
    </>
  );
}
