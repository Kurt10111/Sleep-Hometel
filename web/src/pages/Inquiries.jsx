import { useEffect, useState } from 'react';
import { api } from '../api';
import { fmtDate, fmtShort, money, METHODS } from '../format';
import { Badge, Empty, ErrorAlert, Field, Loading, Modal, useAsync, useToast } from '../components/ui';

const TONE = { new: 'purple', contacted: 'amber', converted: 'green', declined: 'gray' };

export default function Inquiries() {
  const toast = useToast();
  const [status, setStatus] = useState('');
  const { data, loading, error, reload } = useAsync(() => api('/inquiries', { query: { status } }), [status]);
  const [converting, setConverting] = useState(null);

  const mark = async (i, s) => {
    try { await api(`/inquiries/${i.id}`, { method: 'PATCH', body: { status: s } }); toast(`Marked as ${s}`); reload(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Guest inquiries</h1>
          <p>Questions from the guest site. Online booking requests appear directly in Bookings as Pending, holding the room.</p>
        </div>
        <div className="segmented">
          {['', 'new', 'contacted', 'converted', 'declined'].map((s) => (
            <button key={s} className={status === s ? 'active' : ''} onClick={() => setStatus(s)}>{s ? s[0].toUpperCase() + s.slice(1) : 'All'}</button>
          ))}
        </div>
      </div>
      <div className="card">
        <ErrorAlert error={error} />
        {loading && !data ? <Loading /> : data?.length === 0 ? <Empty title="No inquiries">New guest requests will show up here.</Empty> : (
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 960 }}>
              <colgroup>
                <col style={{ width: 120 }} /><col /><col style={{ width: 190 }} /><col style={{ width: 190 }} />
                <col style={{ width: 70 }} /><col style={{ width: 130 }} /><col style={{ width: 290 }} />
              </colgroup>
              <thead>
                <tr><th>Received</th><th>Guest</th><th>Room</th><th>Dates</th><th className="right">Pax</th><th>Status</th><th className="right">Actions</th></tr>
              </thead>
              <tbody>
                {data?.map((i) => (
                  <tr key={i.id}>
                    <td className="date">{fmtDate(i.created_at)}</td>
                    <td>
                      <span className="cell-main">{i.guest_name}</span> {i.kind === 'question' && <Badge tone="gray">Question</Badge>}
                      <span className="cell-sub">{[i.guest_phone, i.guest_email].filter(Boolean).join(' · ') || 'No contact given'}</span>
                      {i.notes && <Notes text={i.notes} />}
                    </td>
                    <td>
                      {i.room_code ? <><span className="cell-main">{i.room_code}</span><span className="cell-sub">{i.room_name}</span></> : <span className="muted">Any room</span>}
                      {i.room_available === false && <div style={{ marginTop: 6 }}><Badge tone="red">Room now taken</Badge></div>}
                      {i.room_available === true && <div style={{ marginTop: 6 }}><Badge tone="green">Still free</Badge></div>}
                    </td>
                    <td className="date">{i.check_in ? <>{fmtShort(i.check_in)} → {fmtDate(i.check_out)}</> : <span className="muted">No date</span>}</td>
                    <td className="right num">{i.guests_count}</td>
                    <td><Badge tone={TONE[i.status]}>{i.status}</Badge>{i.booking_reference && <span className="cell-sub">{i.booking_reference}</span>}</td>
                    <td>
                      {['new', 'contacted'].includes(i.status) ? (
                        <div className="actions">
                          {i.status === 'new' && <button className="btn btn-secondary btn-sm" onClick={() => mark(i, 'contacted')}>Contacted</button>}
                          <button className="btn btn-ghost btn-sm" onClick={() => mark(i, 'declined')}>Decline</button>
                          {i.check_in && <button className="btn btn-primary btn-sm" onClick={() => setConverting(i)}>Book</button>}
                        </div>
                      ) : <div className="actions muted small">—</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {converting && <ConvertModal inquiry={converting} onClose={() => setConverting(null)} onDone={() => { setConverting(null); reload(); }} />}
    </>
  );
}

/** Guest note, one line until expanded. */
function Notes({ text }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 70 || text.includes('\n');
  return (
    <div style={{ marginTop: 6, fontSize: 13, color: 'var(--text-2)' }}>
      <span className={open ? '' : 'clamp-1'} style={{ whiteSpace: open ? 'pre-line' : undefined }}>{text}</span>
      {long && <button type="button" className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Less' : 'More'}</button>}
    </div>
  );
}

function ConvertModal({ inquiry, onClose, onDone }) {
  const toast = useToast();
  const [rooms, setRooms] = useState([]);
  const [f, setF] = useState({ room_id: inquiry.room_id || '', status: 'confirmed', amount_paid: '', payment_method: 'cash' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/rooms').then((r) => setRooms(r.filter((x) => x.status === 'available'))); }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const b = await api(`/inquiries/${inquiry.id}/convert`, {
        method: 'POST',
        body: { room_id: Number(f.room_id), status: f.status, amount_paid: f.amount_paid ? Number(f.amount_paid) : undefined, payment_method: f.payment_method },
      });
      toast(`Booking ${b.reference} created`);
      onDone();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <Modal title={`Convert inquiry from ${inquiry.guest_name}`} onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="convert-form" disabled={busy}>{busy ? 'Booking…' : 'Create booking'}</button></>}>
      <form id="convert-form" className="stack" onSubmit={submit}>
        <p className="muted">{fmtDate(inquiry.check_in)} → {fmtDate(inquiry.check_out)} · {inquiry.guests_count} guest(s)</p>
        <ErrorAlert error={error} />
        <div className="form-grid">
          <Field label="Room" className="span-2">
            <select className="input" value={f.room_id} onChange={(e) => setF({ ...f, room_id: e.target.value })} required>
              <option value="">Choose a room…</option>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name} · {money(r.rate_per_night)} · max {Math.max(r.max_occupancy, r.max_capacity || 0)}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="confirmed">Confirmed</option><option value="pending">Pending</option>
            </select>
          </Field>
          <Field label="Down payment">
            <div className="row">
              <input className="input" type="number" min="0" step="0.01" value={f.amount_paid} onChange={(e) => setF({ ...f, amount_paid: e.target.value })} />
              <select className="input" style={{ width: 140 }} value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })}>
                {Object.entries(METHODS).filter(([k]) => k !== 'check').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </Field>
        </div>
      </form>
    </Modal>
  );
}
