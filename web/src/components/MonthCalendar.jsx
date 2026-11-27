import { CalendarPlus, LogIn, LogOut } from 'lucide-react';
import { addDays, fmtDate, fmtTime, money, STATUS } from '../format';
import { StatusBadge } from './ui';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** First cell of a 6-week grid for the month containing `monthStart` (a Sunday). */
export function gridStart(monthStart) {
  const dow = new Date(`${monthStart}T00:00:00Z`).getUTCDay();
  return addDays(monthStart, -dow);
}

/** The booking (if any) that holds `room` on the night of `date`. */
const nightOf = (bookings, roomId, date) =>
  bookings.find((b) => b.room_id === roomId && b.check_in.slice(0, 10) <= date && b.check_out.slice(0, 10) > date);

/**
 * Month grid of room occupancy.
 * Desktop: each day lists booked rooms. Phone: coloured dots per booked room.
 * Tapping a day selects it; <DayAgenda> shows the per-room detail.
 */
export default function MonthCalendar({ data, month, roomId, selected, onSelect, today }) {
  const start = gridStart(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const rooms = roomId ? data.rooms.filter((r) => r.id === roomId) : data.rooms.filter((r) => r.status !== 'inactive');
  const bookings = data.bookings.filter((b) => b.status !== 'cancelled' && b.status !== 'no_show');
  // Hide a trailing week that belongs entirely to the next month
  const lastRowNeeded = days.slice(35).some((d) => d.slice(0, 7) === month.slice(0, 7));
  const shown = lastRowNeeded ? days : days.slice(0, 35);

  return (
    <div className="mcal">
      <div className="mcal-grid mcal-head">
        {DOW.map((d) => <div key={d} className="mcal-dow"><span className="full">{d}</span><span className="short">{d[0]}</span></div>)}
      </div>
      <div className="mcal-grid">
        {shown.map((d) => {
          const inMonth = d.slice(0, 7) === month.slice(0, 7);
          const held = rooms.map((r) => ({ room: r, b: nightOf(bookings, r.id, d) })).filter((x) => x.b);
          const free = rooms.filter((r) => r.status === 'available').length - held.filter((x) => x.room.status === 'available').length;
          const single = roomId ? held[0]?.b : null;
          const cls = [
            'mcal-day',
            !inMonth && 'other',
            d === today && 'today',
            d === selected && 'selected',
            d < today && 'past',
            single && `single ${single.status}`,
            !roomId && rooms.length && free === 0 && 'full',
          ].filter(Boolean).join(' ');
          return (
            <button key={d} type="button" className={cls} onClick={() => onSelect(d)}
              aria-label={`${fmtDate(d)}: ${held.length} booked, ${Math.max(free, 0)} free`} aria-pressed={d === selected}>
              <span className="mcal-num">{Number(d.slice(8))}</span>

              {/* Desktop: list bookings */}
              <span className="mcal-items">
                {roomId
                  ? single && <span className="mcal-single-name">{single.guest_name}</span>
                  : held.slice(0, 3).map(({ room, b }) => (
                    <span key={room.id} className={`mcal-chip ${b.status}`}>{room.code} · {b.guest_name}</span>
                  ))}
                {!roomId && held.length > 3 && <span className="mcal-more">+{held.length - 3} more</span>}
              </span>

              {/* Phone: dots + free count */}
              <span className="mcal-dots">
                {!roomId && held.slice(0, 6).map(({ room, b }) => <i key={room.id} className={b.status} />)}
              </span>
              {!roomId && inMonth && <span className={`mcal-free ${free === 0 ? 'none' : ''}`}>{free === 0 ? 'Full' : `${free} free`}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Per-room detail for one date: who is in each room, arrivals/departures, and Book buttons for free rooms. */
export function DayAgenda({ data, date, roomId, today, canBook, canOpen, onBook, onOpen }) {
  const rooms = roomId ? data.rooms.filter((r) => r.id === roomId) : data.rooms.filter((r) => r.status !== 'inactive');
  const bookings = data.bookings.filter((b) => b.status !== 'cancelled' && b.status !== 'no_show');
  const freeCount = rooms.filter((r) => r.status === 'available' && !nightOf(bookings, r.id, date)).length;

  return (
    <div className="agenda">
      <div className="agenda-head">
        <div>
          <h3>{fmtDate(date)}</h3>
          <p className="muted small">{freeCount} of {rooms.length} room{rooms.length === 1 ? '' : 's'} free tonight</p>
        </div>
      </div>
      <ul className="agenda-list">
        {rooms.map((r) => {
          const b = nightOf(bookings, r.id, date);
          const departing = bookings.find((x) => x.room_id === r.id && x.check_out.slice(0, 10) === date);
          const bookable = !b && r.status === 'available' && date >= today && canBook;
          return (
            <li key={r.id} className={`agenda-row ${b ? b.status : r.status !== 'available' ? 'blocked' : 'free'}`}>
              <div className="agenda-room">
                <b>{r.code}</b>
                <span className="muted small">{r.name}</span>
              </div>
              <div className="agenda-body">
                {b ? (
                  <button type="button" className="agenda-booking" disabled={!canOpen(b)} onClick={() => onOpen(b)}>
                    <span className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                      <b>{b.guest_name}</b> <StatusBadge status={b.status} />
                    </span>
                    <span className="muted small">
                      {b.check_in.slice(0, 10) === date && <><LogIn size={12} /> Arrives {fmtTime(b.check_in)} · </>}
                      {fmtDate(b.check_in)} → {fmtDate(b.check_out)}
                    </span>
                  </button>
                ) : r.status !== 'available' ? (
                  <span className="muted">Not bookable ({r.status})</span>
                ) : (
                  <span className="agenda-free">Free · {r.rate_12h ? `${money(r.rate_12h)}/12h · ` : ''}{money(r.rate_per_night)}/22h</span>
                )}
                {departing && !b && (
                  <span className="muted small"><LogOut size={12} /> {departing.guest_name} departs {fmtTime(departing.check_out)}</span>
                )}
              </div>
              {bookable && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onBook(r, date)}>
                  <CalendarPlus size={14} /> Book
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function CalendarLegend() {
  return (
    <div className="legend">
      {['confirmed', 'pending', 'checked_in', 'checked_out'].map((s) => (
        <span key={s}><i className={`legend-${s}`} />{STATUS[s].label}</span>
      ))}
    </div>
  );
}
