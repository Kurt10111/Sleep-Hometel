import { useEffect, useState } from 'react';
import { api } from '../api';
import { BadgePercent } from 'lucide-react';
import { ErrorAlert, Field, Loading, useAsync, useToast } from '../components/ui';
import { money } from '../format';

/** Every permission the API checks, grouped for the matrix. */
const PERMISSIONS = {
  General: ['dashboard.view'],
  Bookings: ['bookings.view_all', 'bookings.view_own', 'bookings.create', 'bookings.update', 'bookings.update_own', 'bookings.approve', 'bookings.cancel', 'bookings.cancel_own', 'payments.record'],
  Rooms: ['rooms.view', 'rooms.manage'],
  Finance: ['reports.view', 'expenses.view', 'expenses.manage', 'commissions.manage'],
  Rates: ['rates.request', 'rates.approve'],
  Inquiries: ['inquiries.manage'],
  System: ['users.view', 'users.manage', 'settings.manage', 'audit.view'],
};
const FIELDS = [
  ['business_name', 'Business name'], ['currency', 'Currency'], ['contact_email', 'Contact email'], ['contact_phone', 'Contact phone'],
  ['address', 'Address'], ['map_location', 'Map pin (latitude, longitude)'], ['facebook_url', 'Facebook page link'], ['tiktok_url', 'TikTok link'], ['default_check_in_time', 'Default check-in time'], ['default_check_out_time', 'Default check-out time'],
  ['down_payment_percent', 'Suggested down payment (%)'],
];

export default function Settings() {
  const toast = useToast();
  const settings = useAsync(() => api('/admin/settings'), []);
  const roles = useAsync(() => api('/users/roles'), []);
  const [form, setForm] = useState({});
  const [error, setError] = useState(null);
  useEffect(() => { if (settings.data) setForm(settings.data); }, [settings.data]);

  const save = async (e) => {
    e.preventDefault();
    setError(null);
    const body = Object.fromEntries(FIELDS.map(([k]) => [k, form[k] ?? '']));
    try { await api('/admin/settings', { method: 'PUT', body }); toast('Settings saved'); } catch (err) { setError(err); }
  };

  const togglePerm = async (role, perm) => {
    const next = role.permissions.includes(perm) ? role.permissions.filter((p) => p !== perm) : [...role.permissions, perm];
    try { await api(`/users/roles/${role.id}/permissions`, { method: 'PUT', body: { permissions: next } }); roles.reload(); toast(`${role.label}: ${perm} ${next.includes(perm) ? 'granted' : 'revoked'}`); }
    catch (err) { toast(err.message, 'error'); }
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div><h1>System settings</h1><p>Business details and what each role is allowed to do.</p></div>
      </div>

      <form className="card" onSubmit={save}>
        <div className="card-head"><h3>Business</h3><button className="btn btn-primary btn-sm">Save settings</button></div>
        <div className="card-body stack">
          <ErrorAlert error={error || settings.error} />
          {settings.loading ? <Loading /> : (
            <div className="form-grid">
              {FIELDS.map(([k, label]) => (
                <Field key={k} label={label}><input className="input" value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></Field>
              ))}
            </div>
          )}
        </div>
      </form>

      {settings.data && <LongStayDiscount initial={settings.data} onSaved={settings.reload} />}

      <div className="card">
        <div className="card-head">
          <div><h3>Role permissions</h3><p className="small muted">Changes apply on the user's next request. Superadmin always has every permission.</p></div>
        </div>
        {roles.loading && !roles.data ? <Loading /> : (
          <div className="table-wrap">
            <table className="table table-matrix">
              <thead>
                <tr><th>Permission</th>{roles.data?.map((r) => <th key={r.id} style={{ textAlign: 'center' }}>{r.label}</th>)}</tr>
              </thead>
              <tbody>
                {Object.entries(PERMISSIONS).flatMap(([group, perms]) => [
                  <tr key={group}><td colSpan={5} style={{ background: 'var(--surface)', fontWeight: 600, color: 'var(--ink-800)' }}>{group}</td></tr>,
                  ...perms.map((p) => (
                    <tr key={p}>
                      <td><code>{p}</code></td>
                      {roles.data?.map((r) => {
                        const all = r.permissions.includes('*');
                        return (
                          <td key={r.id} style={{ textAlign: 'center' }}>
                            <input type="checkbox" style={{ width: 16, height: 16, accentColor: 'var(--purple-700)' }}
                              checked={all || r.permissions.includes(p)} disabled={all} onChange={() => togglePerm(r, p)}
                              aria-label={`${r.label} ${p}`} />
                          </td>
                        );
                      })}
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/** Superadmin: discount for long stays (percent off the room rate from N nights). */
function LongStayDiscount({ initial, onSaved }) {
  const toast = useToast();
  const [pct, setPct] = useState(String(initial.long_stay_discount_percent ?? '10'));
  const [minN, setMinN] = useState(String(initial.long_stay_min_nights ?? '3'));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const p = Number(pct);
  const n = Number(minN);
  const pctOk = pct !== '' && Number.isFinite(p) && p >= 0 && p <= 90;
  const nOk = Number.isInteger(n) && n >= 2 && n <= 30;
  const on = pctOk && p > 0;
  // Example with a ₱1,499 room so the owner sees what guests will pay
  const rate = 1499;
  const before = rate * (nOk ? n : 3);
  const off = Math.round(before * (pctOk ? p : 0) / 100);

  const save = async (e) => {
    e.preventDefault();
    setError(null);
    if (!pctOk || !nOk) return;
    setBusy(true);
    try {
      await api('/admin/settings', { method: 'PUT', body: { long_stay_discount_percent: String(p), long_stay_min_nights: String(n) } });
      toast(on ? `Long-stay discount saved: ${p}% off from ${n} nights` : 'Long-stay discount turned off');
      onSaved?.();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <form className="card" onSubmit={save}>
      <div className="card-head">
        <div><h3><BadgePercent size={18} style={{ verticalAlign: '-3px', color: 'var(--gold-600)' }} /> Long-stay discount</h3>
          <p className="small muted">Guests who stay this many nights or more get this percent off the room rate. Extra guests, pets and extra hours are not discounted.</p></div>
        <button className="btn btn-primary btn-sm" disabled={busy || !pctOk || !nOk}>{busy ? 'Saving…' : 'Save discount'}</button>
      </div>
      <div className="card-body stack">
        <ErrorAlert error={error} />
        <div className="form-grid">
          <Field label="Discount (%)" error={!pctOk ? 'Enter 0 to 90. Use 0 to turn the discount off.' : null}>
            <input className="input" type="number" inputMode="decimal" min={0} max={90} step="1" value={pct} onChange={(e) => setPct(e.target.value)} />
          </Field>
          <Field label="Starts from (nights)" error={!nOk ? 'Enter a whole number from 2 to 30.' : null}>
            <input className="input" type="number" inputMode="numeric" min={2} max={30} step="1" value={minN} onChange={(e) => setMinN(e.target.value)} />
          </Field>
        </div>
        <div className={`discount-preview ${on ? '' : 'off'}`}>
          {on && nOk ? (
            <>
              <b>Guests see: "Stay {n}+ nights, save {p}%"</b>
              <span>Example: {n} nights in a {money(rate)} room = <s>{money(before)}</s> <strong>{money(before - off)}</strong> (saves {money(off)})</span>
            </>
          ) : (
            <><b>Discount is off</b><span>Set a percent above 0 to offer it on the booking page.</span></>
          )}
        </div>
      </div>
    </form>
  );
}
