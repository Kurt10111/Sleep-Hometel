import { useEffect, useMemo, useState } from 'react';
import { Download, Printer, Wifi, Globe } from 'lucide-react';
import { api } from '../api';
import { ErrorAlert, Field, Loading, useAsync, useToast } from '../components/ui';
import { roomLabel } from '../components/GuestInfo';

/** Where the QR code sends the guest. */
const PAGES = [
  { id: 'home', label: 'Home page', path: '/', title: 'Scan to book', sub: 'Check rooms, rates and book your stay on your phone.' },
  { id: 'book', label: 'Book a room', path: '/book', title: 'Scan to book a room', sub: 'Pick your dates and reserve in a few easy steps.' },
  { id: 'chat', label: 'Chat with us', path: '/ask', title: 'Scan to ask us', sub: 'Questions about rooms, rates or pets? Chat with us.' },
];

/**
 * QR codes for clients: pick a page, print a sign or download the code.
 * On the hometel Wi-Fi the link uses this computer's address; once the site is online, use the online address instead.
 */
export default function QrCodes() {
  const toast = useToast();
  const net = useAsync(() => api('/admin/qr/network'), []);
  const rooms = useAsync(() => api('/public/rooms'), []);
  const [page, setPage] = useState('home');
  const [mode, setMode] = useState('wifi'); // wifi | online
  const [ip, setIp] = useState('');
  const [online, setOnline] = useState('');
  const [qr, setQr] = useState(null);
  const [error, setError] = useState(null);

  const addresses = net.data?.addresses || [];
  useEffect(() => { if (!ip && addresses[0]) setIp(addresses[0].address); }, [addresses, ip]);

  const port = window.location.port;
  const roomList = Array.isArray(rooms.data) ? rooms.data : rooms.data?.rooms || [];
  const choice = PAGES.find((p) => p.id === page)
    || (() => {
      const r = roomList.find((x) => `room-${x.id}` === page);
      return r ? { id: page, path: `/rooms/${r.id}`, title: `Scan to see ${roomLabel(r)}`, sub: `${r.name}: photos, rates and open nights.` } : PAGES[0];
    })();

  const base = mode === 'wifi'
    ? (ip ? `http://${ip}${port ? `:${port}` : ''}` : '')
    : online.trim().replace(/\/+$/, '');
  const link = base ? `${base}${choice.path === '/' ? '' : choice.path}` : '';
  const validLink = /^https?:\/\/\S+$/i.test(link);

  useEffect(() => {
    if (!validLink) { setQr(null); return undefined; }
    let live = true;
    const t = setTimeout(async () => {
      try { const r = await api('/admin/qr', { query: { text: link } }); if (live) { setQr(r); setError(null); } }
      catch (e) { if (live) { setQr(null); setError(e); } }
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [link, validLink]);

  const fileName = `sleep-hometel-qr-${choice.id}`;

  const downloadPng = async () => {
    try {
      const S = 1200;
      const canvas = document.createElement('canvas');
      canvas.width = S; canvas.height = S;
      const g = canvas.getContext('2d');
      const load = (src) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
      const code = await load(URL.createObjectURL(new Blob([qr.svg], { type: 'image/svg+xml' })));
      g.imageSmoothingEnabled = false;
      g.drawImage(code, 0, 0, S, S);
      const logo = await load('/logo.webp');
      const L = S * qr.logo;
      g.save(); g.beginPath(); g.arc(S / 2, S / 2, L / 2, 0, Math.PI * 2); g.clip();
      g.imageSmoothingEnabled = true;
      g.drawImage(logo, S / 2 - L / 2, S / 2 - L / 2, L, L);
      g.restore();
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `${fileName}.png`;
      a.click();
      toast('QR code downloaded');
    } catch { toast('Could not make the picture. Try again.', 'error'); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch { toast('Copy is blocked in this browser', 'error'); }
  };

  const logoStyle = useMemo(() => (qr ? { width: `${qr.logo * 100}%`, height: `${qr.logo * 100}%` } : {}), [qr]);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div><h1>QR code for clients</h1><p>Print it at the front desk or post it. Clients scan it with their phone camera to open the booking site.</p></div>
      </div>

      <div className="qr-layout">
        <div className="card">
          <div className="card-head"><h3>What should it open?</h3></div>
          <div className="card-body stack">
            <Field label="Page">
              <select className="input" value={page} onChange={(e) => setPage(e.target.value)}>
                {PAGES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                {roomList.length > 0 && (
                  <optgroup label="A specific room">
                    {roomList.map((r) => <option key={r.id} value={`room-${r.id}`}>{roomLabel(r)} · {r.name}</option>)}
                  </optgroup>
                )}
              </select>
            </Field>

            <div className="qr-mode" role="radiogroup" aria-label="Where clients will scan it">
              <button type="button" role="radio" aria-checked={mode === 'wifi'} className={mode === 'wifi' ? 'active' : ''} onClick={() => setMode('wifi')}>
                <Wifi size={18} /><span><b>Hometel Wi-Fi</b><small>Works only on your Wi-Fi</small></span>
              </button>
              <button type="button" role="radio" aria-checked={mode === 'online'} className={mode === 'online' ? 'active' : ''} onClick={() => setMode('online')}>
                <Globe size={18} /><span><b>Online address</b><small>Once the site is on the internet</small></span>
              </button>
            </div>

            {mode === 'wifi' && (
              net.loading ? <Loading /> : addresses.length === 0 ? (
                <div className="alert alert-error">This computer is not connected to a network. Connect it to the hometel Wi-Fi first.</div>
              ) : (
                <Field label="This computer's Wi-Fi address">
                  <select className="input" value={ip} onChange={(e) => setIp(e.target.value)}>
                    {addresses.map((a) => <option key={a.address} value={a.address}>{a.address} ({a.name})</option>)}
                  </select>
                </Field>
              )
            )}
            {mode === 'online' && (
              <Field label="Website address">
                <input className="input" value={online} onChange={(e) => setOnline(e.target.value)} placeholder="https://sleephometel.com" inputMode="url" />
              </Field>
            )}

            <div className="qr-link">
              <small>Link in the QR code</small>
              <code>{link || '—'}</code>
              {validLink && <button type="button" className="btn btn-secondary btn-sm" onClick={copy}>Copy link</button>}
            </div>

            {mode === 'wifi' && (
              <p className="small muted">
                Clients must be on the hometel Wi-Fi, and this computer must be on with the website running.
                If the router gives this computer a new address, come back here and print a new code.
              </p>
            )}
            <ErrorAlert error={error || net.error} />
          </div>
        </div>

        <div className="stack" style={{ gap: 12 }}>
          <div className="qr-sign" id="qr-sign">
            <div className="qr-sign-head">
              <img src="/logo.webp" alt="" />
              <div><b>Sleep Hometel</b><small>NAGA CITY</small></div>
            </div>
            <h2>{choice.title}</h2>
            <p>{choice.sub}</p>
            <div className="qr-code">
              {qr ? (
                <>
                  <div className="qr-svg" dangerouslySetInnerHTML={{ __html: qr.svg }} />
                  <img className="qr-logo" src="/logo.webp" alt="" style={logoStyle} />
                </>
              ) : <div className="qr-empty">{validLink ? <Loading /> : 'Enter an address to make the code'}</div>}
            </div>
            <div className="qr-sign-url">{link}</div>
            <ol>
              {mode === 'wifi' && <li>Connect to the hometel Wi-Fi.</li>}
              <li>Open your phone camera and point it at the code.</li>
              <li>Tap the link that appears.</li>
            </ol>
          </div>
          <div className="qr-actions">
            <button type="button" className="btn btn-primary" disabled={!qr} onClick={() => window.print()}><Printer size={16} /> Print sign</button>
            <button type="button" className="btn btn-secondary" disabled={!qr} onClick={downloadPng}><Download size={16} /> Download picture</button>
          </div>
        </div>
      </div>
    </div>
  );
}
