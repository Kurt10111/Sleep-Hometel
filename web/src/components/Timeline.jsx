import { addDays, daysBetween, todayStr } from '../format';

const ROW_H = 60;
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/**
 * Rooms x days availability grid. Bars are positioned by time of day, so a 12:00 checkout
 * and a 14:00 check-in on the same date sit side by side in one cell without overlapping.
 */
export default function Timeline({ data, onCellClick, onBookingClick }) {
  const { from, days, rooms, bookings } = data;
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const today = todayStr();
  const pos = (dt) => {
    const d = daysBetween(from, dt.slice(0, 10));
    const [h, m] = dt.slice(11, 16).split(':').map(Number);
    return d + (h + m / 60) / 24; // in days; bars are placed as % of the row so columns can flex
  };
  const maxX = days;

  return (
    <div className="timeline">
      <div className="tl-grid" style={{ gridTemplateColumns: `var(--tl-room, 180px) repeat(${days}, minmax(0, 1fr))` }}>
        <div className="tl-head" style={{ position: 'sticky', left: 0, zIndex: 3, textAlign: 'left', paddingLeft: 12 }}>Room</div>
        {dates.map((d) => {
          const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
          return (
            <div key={d} className={`tl-head ${dow === 0 || dow === 6 ? 'weekend' : ''} ${d === today ? 'today' : ''}`}>
              {DOW[dow]}<b>{Number(d.slice(8))}</b>
            </div>
          );
        })}

        {rooms.map((r) => (
          <RoomRow key={r.id} room={r} dates={dates} today={today}
            bookings={bookings.filter((b) => b.room_id === r.id)}
            pos={pos} maxX={maxX} onCellClick={onCellClick} onBookingClick={onBookingClick} days={days} />
        ))}
      </div>
    </div>
  );
}

function RoomRow({ room, dates, today, bookings, pos, maxX, onCellClick, onBookingClick, days }) {
  const blocked = room.status !== 'available';
  return (
    <>
      <div className="tl-room" style={{ height: ROW_H }}>
        {room.code}
        <small>{room.name}{blocked ? ` · ${room.status}` : ''}</small>
      </div>
      <div className="tl-row" style={{ gridColumn: `span ${days}`, height: ROW_H, display: 'grid', gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))`, background: blocked ? 'repeating-linear-gradient(45deg,#f6f6f8,#f6f6f8 8px,#f0eff3 8px,#f0eff3 16px)' : undefined }}>
        {dates.map((d) => {
          const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
          const clickable = !blocked && d >= today && onCellClick;
          return (
            <div key={d}
              className={`tl-cell ${clickable ? 'free' : ''} ${dow === 0 || dow === 6 ? 'weekend' : ''}`}
              onClick={clickable ? () => onCellClick(room, d) : undefined}
              title={clickable ? `Book ${room.code} from ${d}` : undefined} />
          );
        })}
        {bookings.map((b) => {
          const left = Math.max(0, pos(b.check_in));
          const right = Math.min(maxX, pos(b.check_out));
          if (right <= 0 || left >= maxX) return null;
          return (
            <div key={b.id} className={`tl-bar ${b.status}`} style={{ left: `calc(${(left / maxX) * 100}% + 2px)`, width: `max(calc(${((right - left) / maxX) * 100}% - 4px), 6px)` }}
              title={`${b.reference} · ${b.guest_name}\n${b.check_in.slice(0, 16)} → ${b.check_out.slice(0, 16)} (${b.status})`}
              onClick={(e) => { e.stopPropagation(); onBookingClick?.(b); }}>
              {b.guest_name}
            </div>
          );
        })}
      </div>
    </>
  );
}

export function TimelineLegend() {
  return (
    <div className="legend">
      <span><i style={{ background: 'var(--purple-700)' }} />Confirmed</span>
      <span><i style={{ background: '#f3b54a' }} />Pending (room held)</span>
      <span><i style={{ background: 'var(--green)' }} />Checked-in</span>
      <span><i style={{ background: '#a1a6b8' }} />Checked-out</span>
      <span><i style={{ background: 'var(--white)', border: '1px solid var(--border-strong)' }} />Open, click to book</span>
    </div>
  );
}
