import { useState } from 'react';
import { KeyRound, Pencil, Plus } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmtDate } from '../format';
import { Badge, ErrorAlert, Field, Loading, Modal, useAsync, useToast } from '../components/ui';

const ROLE_TONE = { superadmin: 'ink', owner: 'purple', admin: 'green', agent: 'amber' };
const ROLE_HELP = {
  owner: 'Full business visibility: sales, profit, bookings, expenses, rooms and pricing.',
  admin: 'Finance: expenses, deposits and sales reports. Can see bookings but not change them.',
  agent: 'Book clients and see only their own bookings. No financial reports or expenses.',
  superadmin: 'Everything, including accounts, permissions, settings and audit logs. Only a superadmin can create or change superadmin accounts.',
};

export default function Users() {
  const { can, user: me } = useAuth();
  const toast = useToast();
  const manage = can('users.manage');
  const isSuper = me.role === 'superadmin';
  // Owners manage staff; superadmin accounts are locked to superadmins
  const canTouch = (u) => manage && (isSuper || u.role !== 'superadmin');
  const [filters, setFilters] = useState({ q: '', role: '', status: '' });
  const { data, loading, error, reload } = useAsync(() => api('/users', { query: filters }), [filters]);
  const [editing, setEditing] = useState(null);
  const [resetting, setResetting] = useState(null);

  const toggle = async (u) => {
    const verb = u.is_active ? 'Deactivate' : 'Reactivate';
    if (!window.confirm(`${verb} ${u.full_name}? ${u.is_active ? 'They will be signed out and unable to log in.' : ''}`)) return;
    try { await api(`/users/${u.id}/status`, { method: 'PATCH', body: { is_active: !u.is_active } }); toast(`${u.full_name} ${u.is_active ? 'deactivated' : 'reactivated'}`); reload(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Users & roles</h1>
          <p>{manage ? 'Create accounts, reset passwords and deactivate staff who leave.' : 'Staff and agent accounts (view only).'}</p>
        </div>
        {manage && <button className="btn btn-primary" onClick={() => setEditing({})}><Plus size={16} /> New user</button>}
      </div>
      <div className="card">
        <div className="card-head">
          <div className="toolbar">
            <input className="input" placeholder="Search name, email, username…" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} style={{ minWidth: 240 }} />
            <select className="input" value={filters.role} onChange={(e) => setFilters({ ...filters, role: e.target.value })}>
              <option value="">All roles</option><option value="superadmin">Superadmin</option><option value="owner">Owner</option><option value="admin">Admin</option><option value="agent">Agent</option>
            </select>
            <select className="input" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
              <option value="">Any status</option><option value="active">Active</option><option value="inactive">Inactive</option>
            </select>
          </div>
        </div>
        <ErrorAlert error={error} />
        {loading && !data ? <Loading /> : (
          <div className="table-wrap">
            <table className="table table-fit">
              <thead><tr><th>Name</th><th>Role</th><th className="right">Bookings</th><th>Status</th>{manage && <th />}</tr></thead>
              <tbody>
                {data?.map((u) => (
                  <tr key={u.id}>
                    <td data-label="Name" className="cell-guest"><span className="cell-main">{u.full_name}</span><span className="cell-sub">@{u.username}{u.email ? ' · ' + u.email : ''}</span></td>
                    <td data-label="Role"><Badge tone={ROLE_TONE[u.role]}>{u.role_label}</Badge>{u.role === 'agent' && <span className="cell-sub">{Number(u.commission_rate)}% commission</span>}</td>
                    <td data-label="Bookings" className="right num">{u.bookings_created}</td>
                    <td data-label="Status"><Badge tone={u.is_active ? 'green' : 'gray'}>{u.is_active ? 'Active' : 'Inactive'}</Badge>
                      <span className="cell-sub">Last login {u.last_login_at ? fmtDate(u.last_login_at) : 'never'}</span></td>
                    {manage && (
                      <td data-label="Actions" className="right nowrap">{canTouch(u) && <>
                        <button className="btn btn-ghost icon-btn btn-sm" onClick={() => setEditing(u)} aria-label="Edit"><Pencil size={15} /></button>
                        <button className="btn btn-ghost icon-btn btn-sm" onClick={() => setResetting(u)} aria-label="Reset password"><KeyRound size={15} /></button>
                        {u.id !== me.id && <button className="btn btn-ghost btn-sm" onClick={() => toggle(u)}>{u.is_active ? 'Deactivate' : 'Activate'}</button>}
                      </>}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {editing && <UserForm user={editing.id ? editing : null} allowSuper={isSuper} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {resetting && <ResetPassword user={resetting} onClose={() => setResetting(null)} />}
    </>
  );
}

function UserForm({ user, allowSuper, onClose, onSaved }) {
  const toast = useToast();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    full_name: user?.full_name || '', username: user?.username || '', email: user?.email || '', phone: user?.phone || '',
    role: user?.role || 'agent', commission_rate: user?.commission_rate ?? 10, password: '',
  });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { ...f, commission_rate: Number(f.commission_rate) };
    if (user) delete body.password;
    try {
      if (user) await api(`/users/${user.id}`, { method: 'PATCH', body });
      else await api('/users', { method: 'POST', body });
      toast(user ? 'User updated' : 'User created');
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  return (
    <Modal title={user ? `Edit ${user.full_name}` : 'New user'} onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="user-form" disabled={busy}>Save</button></>}>
      <form id="user-form" className="stack" onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="form-grid">
          <Field label="Full name" className="span-2"><input className="input" value={f.full_name} onChange={set('full_name')} required /></Field>
          <Field label="Username"><input className="input" value={f.username} onChange={set('username')} required /></Field>
          <Field label="Email"><input type="email" className="input" value={f.email} onChange={set('email')} required /></Field>
          <Field label="Phone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Role">
            <select className="input" value={f.role} onChange={set('role')}>
              <option value="agent">Agent</option><option value="admin">Admin</option><option value="owner">Owner</option>{allowSuper && <option value="superadmin">Superadmin</option>}
            </select>
          </Field>
          <p className="small muted span-2">{ROLE_HELP[f.role]}</p>
          {f.role === 'agent' && <Field label="Commission rate (%)"><input type="number" min="0" max="100" step="0.5" className="input" value={f.commission_rate} onChange={set('commission_rate')} /></Field>}
          {!user && <Field label="Temporary password"><input type="text" className="input" value={f.password} onChange={set('password')} minLength={8} required /></Field>}
        </div>
      </form>
    </Modal>
  );
}

function ResetPassword({ user, onClose }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    try { await api(`/users/${user.id}/reset-password`, { method: 'POST', body: { password } }); toast('Password reset'); onClose(); }
    catch (err) { setError(err); }
  };
  return (
    <Modal title={`Reset password · ${user.full_name}`} onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="reset-form">Set password</button></>}>
      <form id="reset-form" className="stack" onSubmit={submit}>
        <ErrorAlert error={error} />
        <Field label="New password (min. 8 characters)"><input className="input" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required /></Field>
      </form>
    </Modal>
  );
}
