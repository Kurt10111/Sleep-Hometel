import { useEffect, useState } from 'react';
import { api, assetUrl } from '../api';
import { BadgePercent, QrCode, Wallet } from 'lucide-react';
import { Badge, ErrorAlert, Field, Loading, useAsync, useToast } from '../components/ui';
import { money } from '../format';
import { shrinkImage } from '../shrinkImage';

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

      {settings.data && <PaymentMethods initialPercent={settings.data.dp_percent} onSaved={settings.reload} />}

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

/** Superadmin: how guests pay the online down payment. Only methods switched on are shown to guests. */
function PaymentMethods({ initialPercent, onSaved }) {
  const toast = useToast();
  const list = useAsync(() => api('/admin/payment-methods'), []);
  const [pct, setPct] = useState(String(initialPercent ?? '50'));
  const [error, setError] = useState(null);
  const p = Number(pct);
  const pctOk = Number.isInteger(p) && p >= 1 && p <= 100;
  const onCount = list.data?.filter((m) => m.is_active).length ?? 0;

  const savePct = async (e) => {
    e.preventDefault();
    setError(null);
    if (!pctOk) return;
    try { await api('/admin/settings', { method: 'PUT', body: { dp_percent: String(p) } }); toast(`Down payment set to ${p}%`); onSaved?.(); }
    catch (err) { setError(err); }
  };

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3><Wallet size={18} style={{ verticalAlign: '-3px', color: 'var(--gold-600)' }} /> Payment methods for online booking</h3>
          <p className="small muted">Guests pay the down payment with a method that is <b>on</b>, then upload the receipt. Switch a method off when it isn't available, and back on when it is.</p>
        </div>
      </div>
      <div className="card-body stack">
        <ErrorAlert error={error || list.error} />
        {onCount === 0 && list.data && <div className="alert alert-error">Every method is off, so guests cannot book online right now. They see your contact details instead.</div>}
        <form className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={savePct}>
          <Field label="Down payment required (%)" error={!pctOk ? 'Enter a whole number from 1 to 100.' : null} style={{ maxWidth: 240 }}>
            <input className="input" type="number" min={1} max={100} step="1" value={pct} onChange={(e) => setPct(e.target.value)} />
          </Field>
          <button className="btn btn-secondary" disabled={!pctOk}>Save percent</button>
        </form>
        {list.loading && !list.data ? <Loading /> : (
          <div className="grid grid-2">
            {list.data?.map((m) => <MethodCard key={m.id} m={m} onChanged={list.reload} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function MethodCard({ m, onChanged }) {
  const toast = useToast();
  const [f, setF] = useState({ account_name: m.account_name || '', account_number: m.account_number || '', bank_name: m.bank_name || '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const bank = m.code === 'bank_transfer';
  const dirty = f.account_name !== (m.account_name || '') || f.account_number !== (m.account_number || '') || f.bank_name !== (m.bank_name || '');

  const call = async (fn, msg) => {
    setBusy(true);
    setError(null);
    try { await fn(); toast(msg); onChanged(); } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const body = () => ({ account_name: f.account_name.trim() || null, account_number: f.account_number.trim() || null, ...(bank ? { bank_name: f.bank_name.trim() || null } : {}) });
  const save = (e) => { e.preventDefault(); call(() => api(`/admin/payment-methods/${m.id}`, { method: 'PATCH', body: body() }), `${m.label} details saved`); };
  const toggle = () => call(
    () => api(`/admin/payment-methods/${m.id}`, { method: 'PATCH', body: { ...body(), is_active: !m.is_active } }),
    m.is_active ? `${m.label} switched off. Guests won't see it.` : `${m.label} switched on for guests`,
  );
  const uploadQr = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    call(async () => {
      const form = new FormData();
      form.append('qr', await shrinkImage(file));
      return api(`/admin/payment-methods/${m.id}/qr`, { method: 'POST', form });
    }, `${m.label} QR code updated`);
  };
  const removeQr = () => { if (window.confirm(`Remove the ${m.label} QR code?`)) call(() => api(`/admin/payment-methods/${m.id}/qr`, { method: 'DELETE' }), 'QR code removed'); };

  return (
    <form className="pm-card" onSubmit={save}>
      <div className="pm-head">
        <div className="row"><b>{m.label}</b> <Badge tone={m.is_active ? 'green' : 'gray'}>{m.is_active ? 'On' : 'Off'}</Badge></div>
        <button type="button" className={`btn btn-sm ${m.is_active ? 'btn-secondary' : 'btn-primary'}`} onClick={toggle} disabled={busy}>
          {m.is_active ? 'Switch off' : 'Switch on'}
        </button>
      </div>
      <ErrorAlert error={error} />
      <div className="row" style={{ alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
        <div className="stack" style={{ gap: 6, alignItems: 'center' }}>
          <div className="pm-qr">{m.qr_image ? <img src={assetUrl(m.qr_image)} alt={`${m.label} QR code`} /> : <QrCode size={30} />}</div>
          <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
            {m.qr_image ? 'Change QR' : 'Upload QR'}
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={uploadQr} style={{ display: 'none' }} />
          </label>
          {m.qr_image && <button type="button" className="btn btn-ghost btn-sm" onClick={removeQr} disabled={busy}>Remove</button>}
        </div>
        <div className="stack" style={{ gap: 10, flex: 1, minWidth: 200 }}>
          {bank && <Field label="Bank"><input className="input" value={f.bank_name} onChange={set('bank_name')} placeholder="e.g. BDO" maxLength={80} /></Field>}
          <Field label="Account name"><input className="input" value={f.account_name} onChange={set('account_name')} placeholder="e.g. Sleep Hometel" maxLength={120} /></Field>
          <Field label={bank ? 'Account number' : 'Mobile number'}><input className="input" value={f.account_number} onChange={set('account_number')} placeholder={bank ? 'Account number' : '09XX XXX XXXX'} maxLength={60} /></Field>
          <button className="btn btn-primary btn-sm" disabled={busy || !dirty} style={{ alignSelf: 'flex-start' }}>Save details</button>
        </div>
      </div>
    </form>
  );
}
