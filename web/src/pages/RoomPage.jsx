import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, Check, ChevronLeft, ChevronRight, MessageCircle, Users } from 'lucide-react';
import { api, assetUrl } from '../api';
import { addDays, money, todayStr } from '../format';
import PublicShell from '../components/PublicShell';
import { ExtraCharges, roomLabel, useGuestSettings } from '../components/GuestInfo';
import { Empty, ErrorAlert, Loading, useAsync } from '../components/ui';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** One room: poster, who it fits, prices, inclusions, open nights, and Book / Inquire. */
export default function RoomPage() {
  const { id } = useParams();
  const s = useGuestSettings();
  const { data: room, loading, error } = useAsync(() => api(`/public/rooms/${id}`), [id]);

  if (loading) return <PublicShell><Loading /></PublicShell>;
  if (!room) {
    return (
      <PublicShell title="Room not found">
        <ErrorAlert error={error} />
        <Empty title="This room is not available"><Link to="/">Back to all rooms</Link></Empty>
      </PublicShell>
    );
  }
  const label = `${roomLabel(room)} · ${room.name}`;
  const actions = (
    <div className="poster-actions">
      <Link to={`/ask?room=${room.id}`} className="btn btn-secondary btn-lg"><MessageCircle size={18} /> Inquire</Link>
      <Link to={`/book?room=${room.id}`} className="btn btn-primary btn-lg"><CalendarCheck size={18} /> Book</Link>
    </div>
  );

  return (
    <PublicShell title={label}>
      <div className="room-page">
        <Link to="/#rooms" className="back-link"><ArrowLeft size={16} /> All rooms</Link>
        <div className="room-layout">
          <div className="stack" style={{ gap: 24, minWidth: 0 }}>
            <div className="poster-main"><img src={assetUrl(room.images[0]?.url)} alt={`${label} poster`} /></div>

            <div className="stack" style={{ gap: 10 }}>
              <h2>Inclusions</h2>
              <div className="amenity-grid">
                {room.amenities.map((a) => <div key={a} className="amenity"><Check size={15} /> {a}</div>)}
              </div>
            </div>

            <div className="stack" style={{ gap: 10 }}>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <h2>Open nights</h2>
                <div className="spacer" />
                <span className="legend">
                  <span><i style={{ background: 'var(--white)', border: '1px solid var(--border-strong)' }} />Open</span>
                  <span><i style={{ background: 'var(--amber-bg)', border: '1px solid #f0d49a' }} />Pending</span>
                  <span><i style={{ background: 'var(--gray-bg)', border: '1px solid var(--border)' }} />Booked</span>
                </span>
              </div>
              <p className="muted small">Shows overnight stays from the usual 2:00 PM check-in. You can pick a different check-in time when you book.</p>
              <AvailabilityCalendar booked={room.booked} />
            </div>
          </div>

          <aside className="reserve">
            <div className="card card-pad stack">
              <h1 className="room-title">{label}</h1>
              <div className="row muted" style={{ gap: 6, flexWrap: 'wrap' }}>
                <Users size={16} /> Good for {room.max_occupancy}
                {room.capacity > room.max_occupancy && <> · up to {room.capacity} guests with extra charge</>}
              </div>
              <p className="room-desc">{room.description}</p>
              <div className="rate-pair">
                {room.rate_12h && <div><small>12 hours</small><b>{money(room.rate_12h)}</b></div>}
                <div><small>22 hours</small><b>{money(room.rate_per_night)}</b></div>
              </div>
              {actions}
              <ExtraCharges s={s} compact />
            </div>
          </aside>
        </div>
      </div>
      <div className="reserve-bar">
        <div style={{ minWidth: 0 }}>
          <div className="price" style={{ fontSize: 17 }}>{money(room.rate_12h || room.rate_per_night)} <small>/ {room.rate_12h ? '12 hrs' : '22 hrs'}</small></div>
          <div className="small muted">Good for {room.max_occupancy}</div>
        </div>
        <Link to={`/ask?room=${room.id}`} className="btn btn-secondary">Inquire</Link>
        <Link to={`/book?room=${room.id}`} className="btn btn-primary">Book</Link>
      </div>
    </PublicShell>
  );
}

/** Read-only month view: a night is "booked" if any active booking overlaps 2:00 PM that day to 12:00 NN the next. */
function AvailabilityCalendar({ booked }) {
  const today = todayStr();
  const [offset, setOffset] = useState(0);
  // 'booked' wins over 'pending' when a night has both
  const holdOn = (d) => {
    const hits = booked.filter((b) => b.check_in < `${addDays(d, 1)} 12:00:00` && b.check_out > `${d} 14:00:00`);
    if (!hits.length) return null;
    return hits.some((b) => b.hold !== 'pending') ? 'booked' : 'pending';
  };
  const months = useMemo(() => [0, 1].map((i) => {
    const base = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
    base.setUTCMonth(base.getUTCMonth() + offset + i);
    return base.toISOString().slice(0, 10);
  }), [today, offset]);

  return (
    <div className="cal-wrap">
      <div className="cal-nav">
        <button className="btn btn-secondary icon-btn" disabled={offset === 0} onClick={() => setOffset(offset - 1)} aria-label="Previous month"><ChevronLeft size={16} /></button>
        <button className="btn btn-secondary icon-btn" disabled={offset >= 2} onClick={() => setOffset(offset + 1)} aria-label="Next month"><ChevronRight size={16} /></button>
      </div>
      <div className="cal-months">
        {months.map((m) => {
          const first = new Date(`${m}T00:00:00Z`);
          const lead = first.getUTCDay();
          const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
          return (
            <div key={m} className="cal">
              <div className="cal-title">{MONTHS[first.getUTCMonth()]} {first.getUTCFullYear()}</div>
              <div className="cal-grid">
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <div key={i} className="cal-dow">{d}</div>)}
                {Array.from({ length: lead }, (_, i) => <div key={`l${i}`} />)}
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const d = `${m.slice(0, 8)}${String(i + 1).padStart(2, '0')}`;
                  const past = d < today;
                  const hold = past ? null : holdOn(d);
                  return (
                    <div key={d} className={['cal-day', 'static', past && 'past', hold === 'booked' && 'taken', hold === 'pending' && 'pending'].filter(Boolean).join(' ')}
                      aria-label={`${d}${hold ? `, ${hold}` : past ? '' : ', open'}`}>
                      {i + 1}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
