import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useAsync } from './ui';
import ChatBot from './ChatBot';
import SocialLinks from './SocialLinks';

/** Top bar + footer shared by every guest-facing page. */
export default function PublicShell({ children, title }) {
  const { pathname } = useLocation();
  const settings = useAsync(() => api('/public/settings'), []);
  const s = settings.data || {};
  const name = s.business_name || 'Sleep Hometel - Naga City';

  useEffect(() => { document.title = title ? `${title} · ${name}` : name; }, [title, name]);

  return (
    <div className="pub">
      <nav className="pub-nav">
        <Link to="/" className="brand" style={{ textDecoration: 'none' }}>
          <img className="brand-logo" src="/logo.webp" alt="" />
          <span className="brand-name">{name}</span>
        </Link>
        <div className="spacer" />
        {/* Guests only ever see the booking site. Staff sign in at /login (not linked here). */}
        {pathname !== '/book' && <Link to="/book" className="btn btn-primary">Book now</Link>}
      </nav>
      <main className="pub-main">{children}</main>
      <footer className="pub-foot">
        <div className="brand" style={{ padding: 0, color: 'var(--ink-900)' }}>
          <img className="brand-logo" src="/logo.webp" alt="" />{name}
        </div>
        <SocialLinks s={s} small />
        <div className="muted small pub-foot-meta">
          {[s.address, s.contact_phone, s.contact_email].filter(Boolean).join(' · ') || 'Book direct for the best rate.'}
        </div>
        <div className="muted small">© {new Date().getFullYear()} {name}</div>
      </footer>
      {/* Floating FAQ chat on every guest page except the full-page chat */}
      {pathname !== '/ask' && <ChatBot />}
    </div>
  );
}
