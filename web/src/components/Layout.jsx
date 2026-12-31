import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { ExternalLink, Hotel, KeyRound, LogOut, Menu } from 'lucide-react';
import { useAuth } from '../auth';
import { api } from '../api';
import { NAV } from '../App';
import ChangePassword from './ChangePassword';

export default function Layout() {
  const { user, can, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  const location = useLocation();
  const visible = NAV.filter((n) => n.section || can(...n.perms));
  // Drop section labels that have no visible items under them
  const items = visible.filter((n, i) => !n.section || (visible[i + 1] && !visible[i + 1].section));
  const current = NAV.find((n) => n.path && location.pathname.startsWith(`/app/${n.path}`));
  const initials = user.full_name.split(' ').map((w) => w[0]).slice(0, 2).join('');
  // Owner sees how many rate requests wait for approval; refreshed on every page change
  const [ratesPending, setRatesPending] = useState(0);
  const approver = can('rates.approve');
  useEffect(() => {
    if (!approver) return;
    api('/rates/pending-count').then((r) => setRatesPending(r.pending)).catch(() => {});
  }, [approver, location.pathname]);

  return (
    <div className="shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <img className="brand-logo" src="/logo.webp" alt="" />
          <span className="brand-text">Sleep Hometel<small>Naga City</small></span>
        </div>
        <nav className="nav" onClick={() => setOpen(false)}>
          {items.map((n) => {
            if (n.section) return <div key={n.section} className="nav-label">{n.section}</div>;
            const Icon = n.icon;
            return (
              <NavLink key={n.path} to={`/app/${n.path}`}>
                <Icon size={17} /> {n.label}
                {n.badge === 'rates' && ratesPending > 0 && <span className="nav-count" aria-label={`${ratesPending} waiting for approval`}>{ratesPending}</span>}
              </NavLink>
            );
          })}
          <div className="nav-label">Public</div>
          <Link to="/" target="_blank"><ExternalLink size={17} /> Guest showcase</Link>
        </nav>
        <div className="sidebar-foot">
          <div className="avatar">{initials}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ color: '#fff', fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.full_name}</div>
            <div style={{ fontSize: 12 }}>{user.role_label}</div>
          </div>
          <button className="btn btn-ghost icon-btn" style={{ color: '#c5cbe0' }} onClick={() => { setOpen(false); setPw(true); }} title="Change my password" aria-label="Change my password">
            <KeyRound size={17} />
          </button>
          <button className="btn btn-ghost icon-btn" style={{ color: '#c5cbe0' }} onClick={logout} title="Sign out" aria-label="Sign out">
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      {pw && <ChangePassword onClose={() => setPw(false)} />}
      {open && <div className="backdrop" style={{ zIndex: 30 }} onClick={() => setOpen(false)} />}
      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <h3 style={{ color: 'var(--text-2)' }}>{current?.label}</h3>
          <div className="spacer" />
          <span className="badge">{user.role_label}</span>
        </header>
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}
