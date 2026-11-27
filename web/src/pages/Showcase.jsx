import { Link } from 'react-router-dom';
import { ArrowRight, CalendarCheck, MessageCircle, PawPrint, Users } from 'lucide-react';
import { api, assetUrl } from '../api';
import { money } from '../format';
import PublicShell from '../components/PublicShell';
import { ContactList, ExtraCharges, Inclusions, roomLabel, useGuestSettings } from '../components/GuestInfo';
import { Badge, ErrorAlert, Loading, useAsync } from '../components/ui';

const HOW = [
  ['Pick your date and number of guests', 'Overnight (22 hours) or a 12-hour short stay.'],
  ['Choose a free room', 'We show only rooms that are open and fit your group.'],
  ['We confirm by call or text', 'Your room is held right away. Pay when you check in.'],
];

/** Guest landing page: one clear "Book a room" action, then the rooms, charges and contact. */
export default function Showcase() {
  const s = useGuestSettings();
  const { data: rooms, loading, error } = useAsync(() => api('/public/rooms'), []);
  const from12 = rooms?.length ? Math.min(...rooms.map((r) => r.rate_12h || r.rate_per_night)) : 899;

  return (
    <PublicShell>
      <header className="hero hero-split">
        <div className="hero-inner">
          <div className="hero-copy">
            <Badge>Naga City · Book direct</Badge>
            <h1>Your cozy stay in the heart of Naga.</h1>
            <p>Comfortable rooms, free rooftop access and an affordable stay. Book in a few easy steps.</p>
            <div className="hero-tags">
              <span><PawPrint size={15} /> Small pets welcome</span>
              <span>Free Netflix</span>
              <span>From {money(from12)} / 12 hrs</span>
            </div>
            <div className="hero-cta">
              <Link to="/book" className="btn btn-primary btn-xl"><CalendarCheck size={20} /> Book a room</Link>
              <Link to="/ask" className="btn btn-secondary btn-xl"><MessageCircle size={20} /> Chat with us</Link>
            </div>
          </div>
          <img className="hero-poster" src={assetUrl('/uploads/sleephometel/overview.webp')} alt="Sleep Hometel Naga City: rooms, rooftop and inclusions" />
        </div>
      </header>

      <section className="pub-section">
        <h2 className="section-title">Booking is easy</h2>
        <ol className="how-steps">
          {HOW.map(([t, d], i) => (
            <li key={t}><span className="how-num">{i + 1}</span><div><b>{t}</b><p className="muted small">{d}</p></div></li>
          ))}
        </ol>
      </section>

      <section className="pub-section">
        <h2 className="section-title">Every stay includes</h2>
        <Inclusions />
      </section>

      <section className="pub-section" id="rooms" style={{ scrollMarginTop: 80 }}>
        <h2 className="section-title">Our rooms</h2>
        <ErrorAlert error={error} />
        {loading && !rooms ? <Loading /> : (
          <div className="poster-grid">
            {rooms?.map((r) => (
              <article key={r.id} className="card poster-card">
                <Link to={`/rooms/${r.id}`} className="poster-img">
                  <img src={assetUrl(r.images[0]?.url)} alt={`${roomLabel(r)} ${r.name} poster`} loading="lazy" />
                </Link>
                <div className="poster-info">
                  <div className="row">
                    <h3>{roomLabel(r)} · {r.name}</h3>
                  </div>
                  <div className="small muted row" style={{ gap: 4 }}>
                    <Users size={13} /> Good for {r.max_occupancy}{r.capacity > r.max_occupancy ? ` · up to ${r.capacity} with extra charge` : ''}
                  </div>
                  <div className="rate-pair">
                    {r.rate_12h && <div><small>12 hours</small><b>{money(r.rate_12h)}</b></div>}
                    <div><small>22 hours</small><b>{money(r.rate_per_night)}</b></div>
                  </div>
                  <div className="poster-actions">
                    <Link to={`/ask?room=${r.id}`} className="btn btn-secondary"><MessageCircle size={16} /> Inquire</Link>
                    <Link to={`/book?room=${r.id}`} className="btn btn-primary"><CalendarCheck size={16} /> Book</Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="pub-section info-split">
        <div className="card card-pad">
          <h2 className="section-title">Additional charges</h2>
          <ExtraCharges s={s} />
        </div>
        <div className="card card-pad">
          <h2 className="section-title">Contact &amp; location</h2>
          <ContactList s={s} />
          <Link to="/book" className="btn btn-primary btn-lg btn-block" style={{ marginTop: 18 }}>Book a room <ArrowRight size={18} /></Link>
        </div>
      </section>
    </PublicShell>
  );
}
