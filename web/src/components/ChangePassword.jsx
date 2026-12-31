import { useState } from 'react';
import { api } from '../api';
import { ErrorAlert, Field, Modal, useToast } from './ui';

/** Signed-in user changes their own password (needs the current one). */
export default function ChangePassword({ onClose }) {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const mismatch = f.again.length > 0 && f.next !== f.again;

  const submit = async (e) => {
    e.preventDefault();
    if (f.next !== f.again) return;
    setBusy(true);
    setError(null);
    try {
      await api('/auth/change-password', { method: 'POST', body: { current_password: f.current, new_password: f.next } });
      toast('Password changed. Use the new one next time you sign in.');
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Change my password" onClose={onClose}
      footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" form="pw-form" disabled={busy || mismatch}>{busy ? 'Saving…' : 'Change password'}</button></>}>
      <form id="pw-form" className="stack" onSubmit={submit}>
        <ErrorAlert error={error} />
        <Field label="Current password">
          <input type="password" className="input" autoComplete="current-password" value={f.current} onChange={set('current')} required autoFocus />
        </Field>
        <Field label="New password (at least 8 characters)">
          <input type="password" className="input" autoComplete="new-password" value={f.next} onChange={set('next')} minLength={8} required />
        </Field>
        <Field label="New password again" error={mismatch ? 'The two new passwords do not match.' : null}>
          <input type="password" className="input" autoComplete="new-password" value={f.again} onChange={set('again')} minLength={8} required />
        </Field>
      </form>
    </Modal>
  );
}
