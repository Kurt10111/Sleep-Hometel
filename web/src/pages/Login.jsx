import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { CalendarCheck, Eye, EyeOff, Hotel, ShieldCheck, TrendingUp } from 'lucide-react';
import { useAuth } from '../auth';
import { ErrorAlert, Field } from '../components/ui';

const DEMO = [
  { role: 'Superadmin', id: 'superadmin' },
  { role: 'Owner', id: 'owner' },
  { role: 'Admin', id: 'admin' },
  { role: 'Agent', id: 'agent' },
];

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [show, setShow] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/app/dashboard" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(identifier.trim(), password, remember);
      // Every role lands on its own dashboard; deep links are honoured if the role may see them
      navigate(location.state?.from || '/app/dashboard', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <section className="login-art">
        <div className="brand" style={{ padding: 0 }}>
          <img className="brand-logo" src="/logo.webp" alt="" />
          <span className="brand-text">Sleep Hometel<small>Naga City</small></span>
        </div>
        <div>
          <h1>Bookings, expenses and sales in one place.</h1>
          <p>Check live room availability, book guests without clashes, log expenses and see what the business actually earns.</p>
          <div className="login-points">
            <div><CalendarCheck size={18} /> Double-booking protection on every room</div>
            <div><TrendingUp size={18} /> Daily to annual sales and net profit</div>
            <div><ShieldCheck size={18} /> Role-based access for owners, admins and agents</div>
          </div>
        </div>
        <p className="small" style={{ color: '#95a0c4' }}>© {new Date().getFullYear()} Sleep Hometel - Naga City</p>
      </section>

      <section className="login-form-wrap">
        <form className="login-form" onSubmit={submit}>
          <div>
            <h1>Sign in</h1>
            <p className="muted" style={{ marginTop: 6 }}>Staff and agent access. Guests can <Link to="/">browse rooms</Link> without an account.</p>
          </div>
          <ErrorAlert error={error} />
          <Field label="Email or username">
            <input className="input" autoComplete="username" autoFocus value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
          </Field>
          <Field label="Password">
            <div style={{ position: 'relative' }}>
              <input className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={password}
                onChange={(e) => setPassword(e.target.value)} required style={{ paddingRight: 40 }} />
              <button type="button" className="btn btn-ghost icon-btn btn-sm" onClick={() => setShow((s) => !s)}
                style={{ position: 'absolute', right: 4, top: 4 }} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </Field>
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember me for 30 days
          </label>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>

          {import.meta.env.DEV && (
            <div>
              <p className="small muted" style={{ marginBottom: 8 }}>Demo accounts (password <code>Password123!</code>)</p>
              <div className="demo-accounts">
                {DEMO.map((d) => (
                  <button type="button" key={d.id} onClick={() => { setIdentifier(d.id); setPassword('Password123!'); }}>
                    <b>{d.role}</b>{d.id}
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
