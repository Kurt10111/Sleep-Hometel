import { useState } from 'react';
import { ImagePlus, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { api, assetUrl } from '../api';
import { money } from '../format';
import { shrinkImage } from '../shrinkImage';
import { Badge, Empty, ErrorAlert, Field, Loading, Modal, useAsync, useToast } from '../components/ui';

const STATUS_TONE = { available: 'green', maintenance: 'amber', inactive: 'gray' };

export default function Rooms() {
  const { data, loading, error, reload } = useAsync(() => api('/rooms'), []);
  const [editing, setEditing] = useState(null);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Rooms & rates</h1>
          <p>Room details, photos, nightly rates and whether a room can be booked.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing({})}><Plus size={16} /> Add room</button>
      </div>
      <ErrorAlert error={error} />
      {loading && !data ? <Loading /> : data?.length === 0 ? <Empty title="No rooms yet" /> : (
        <div className="grid grid-3">
          {data?.map((r) => (
            <div key={r.id} className="card" style={{ overflow: 'hidden' }}>
              <div className="room-photo" style={{ backgroundImage: r.images[0] ? `url(${assetUrl(r.images[0].url)})` : undefined }}>
                <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
              </div>
              <div className="room-info">
                <div className="row"><h3>{r.code} · {r.name}</h3></div>
                <div className="row muted small"><span>{r.room_type}</span>·<Users size={13} /> good for {r.max_occupancy}{r.max_capacity > r.max_occupancy ? `, max ${r.max_capacity}` : ''}·<span>{r.images.length} photo{r.images.length === 1 ? '' : 's'}</span></div>
                <div className="row">
                  <span className="price">{r.rate_12h ? <>{money(r.rate_12h)} <small>/ 12h</small> · </> : null}{money(r.rate_per_night)} <small>/ 22h</small>{r.rate_monthly ? <> · {money(r.rate_monthly)} <small>/ month</small></> : null}</span>
                  <div className="spacer" />
                  <button className="btn btn-secondary btn-sm" onClick={() => setEditing(r)}><Pencil size={14} /> Edit</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <RoomForm room={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} onImages={reload} />}
    </>
  );
}

function RoomForm({ room, onClose, onSaved, onImages }) {
  const toast = useToast();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [images, setImages] = useState(room?.images || []);
  const [imgUrl, setImgUrl] = useState('');
  const [f, setF] = useState({
    code: room?.code || '', name: room?.name || '', room_type: room?.room_type || 'Standard',
    rate_per_night: room?.rate_per_night ?? '', rate_12h: room?.rate_12h ?? '', rate_monthly: room?.rate_monthly ?? '', max_occupancy: room?.max_occupancy ?? 2, max_capacity: room?.max_capacity ?? '',
    status: room?.status || 'available', description: room?.description || '',
    amenities: (room?.amenities || []).join(', '),
  });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      ...f,
      rate_per_night: Number(f.rate_per_night),
      rate_12h: f.rate_12h === '' || f.rate_12h === null ? null : Number(f.rate_12h),
      rate_monthly: f.rate_monthly === '' || f.rate_monthly === null ? null : Number(f.rate_monthly),
      max_occupancy: Number(f.max_occupancy),
      max_capacity: f.max_capacity === '' || f.max_capacity === null ? null : Number(f.max_capacity),
      amenities: f.amenities.split(',').map((s) => s.trim()).filter(Boolean),
    };
    try {
      if (room) await api(`/rooms/${room.id}`, { method: 'PATCH', body });
      else await api('/rooms', { method: 'POST', body });
      toast(room ? 'Room updated' : 'Room added');
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  const addImage = async (file) => {
    setError(null);
    try {
      let r;
      if (file) {
        const form = new FormData();
        form.append('image', await shrinkImage(file));
        r = await api(`/rooms/${room.id}/images`, { method: 'POST', form });
      } else {
        r = await api(`/rooms/${room.id}/images`, { method: 'POST', body: { url: imgUrl } });
        setImgUrl('');
      }
      setImages((xs) => [...xs, { id: r.id, url: r.url }]);
      onImages();
    } catch (err) { setError(err); }
  };
  const removeImage = async (img) => {
    await api(`/rooms/${room.id}/images/${img.id}`, { method: 'DELETE' });
    setImages((xs) => xs.filter((x) => x.id !== img.id));
    onImages();
  };
  const removeRoom = async () => {
    if (!window.confirm(`Delete room ${room.code}? Rooms with booking history cannot be deleted; set them inactive instead.`)) return;
    try { await api(`/rooms/${room.id}`, { method: 'DELETE' }); toast('Room deleted'); onSaved(); } catch (err) { setError(err); }
  };

  return (
    <Modal title={room ? `Edit ${room.code}` : 'Add room'} onClose={onClose} size="lg"
      footer={<>
        {room && <button className="btn btn-danger" onClick={removeRoom}><Trash2 size={15} /> Delete</button>}
        <div className="spacer" />
        <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" form="room-form" disabled={busy}>{busy ? 'Saving…' : 'Save room'}</button>
      </>}>
      <form id="room-form" className="stack" onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="form-grid">
          <Field label="Room code"><input className="input" value={f.code} onChange={set('code')} required /></Field>
          <Field label="Name"><input className="input" value={f.name} onChange={set('name')} required /></Field>
          <Field label="Type"><input className="input" list="room-types" value={f.room_type} onChange={set('room_type')} />
            <datalist id="room-types"><option value="Standard" /><option value="Deluxe" /><option value="Suite" /><option value="Family" /></datalist></Field>
          <Field label="Status">
            <select className="input" value={f.status} onChange={set('status')}>
              <option value="available">Available for booking</option>
              <option value="maintenance">Under maintenance</option>
              <option value="inactive">Inactive (hidden)</option>
            </select>
          </Field>
          <Field label="22-hour rate (₱)"><input type="number" min="1" step="0.01" className="input" value={f.rate_per_night} onChange={set('rate_per_night')} required /></Field>
          <Field label="12-hour rate (₱, optional)"><input type="number" min="1" step="0.01" className="input" value={f.rate_12h ?? ''} onChange={set('rate_12h')} /></Field>
          <Field label="Monthly rate (₱, 30 nights, optional)" className="span-2"><input type="number" min="1" step="0.01" className="input" value={f.rate_monthly ?? ''} onChange={set('rate_monthly')} placeholder="Leave empty if this room has no monthly stays" /></Field>
          <Field label="Good for (standard guests)"><input type="number" min="1" max="50" className="input" value={f.max_occupancy} onChange={set('max_occupancy')} required /></Field>
          <Field label="Max guests with extra charge"><input type="number" min={f.max_occupancy || 1} max="50" className="input" value={f.max_capacity ?? ''} onChange={set('max_capacity')} placeholder="Same as good for" /></Field>
          <Field label="Amenities (comma-separated)" className="span-2"><input className="input" value={f.amenities} onChange={set('amenities')} placeholder="Wi-Fi, Air conditioning, Smart TV" /></Field>
          <Field label="Description" className="span-2"><textarea className="input" value={f.description} onChange={set('description')} /></Field>
        </div>
      </form>

      {room && (
        <div className="stack" style={{ marginTop: 22 }}>
          <h3>Photos</h3>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {images.map((img) => (
              <div key={img.id} style={{ position: 'relative' }}>
                <img src={assetUrl(img.url)} alt="" style={{ width: 132, height: 92, objectFit: 'cover', borderRadius: 8, display: 'block' }} />
                <button className="btn btn-danger icon-btn btn-sm" style={{ position: 'absolute', top: 4, right: 4 }} onClick={() => removeImage(img)} aria-label="Remove photo"><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
          <div className="toolbar">
            <input className="input" style={{ flex: 1, minWidth: 240 }} placeholder="Paste an image URL…" value={imgUrl} onChange={(e) => setImgUrl(e.target.value)} />
            <button className="btn btn-secondary" disabled={!imgUrl} onClick={() => addImage()}>Add URL</button>
            <label className="btn btn-secondary"><ImagePlus size={15} /> Upload
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => e.target.files[0] && addImage(e.target.files[0])} />
            </label>
          </div>
        </div>
      )}
      {!room && <p className="small muted" style={{ marginTop: 12 }}>Save the room first, then add photos.</p>}
    </Modal>
  );
}
