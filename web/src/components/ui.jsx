import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { STATUS, PAYMENT } from '../format';

export const Spinner = () => <div className="spinner" role="status" aria-label="Loading" />;
export const Loading = () => <div className="center"><Spinner /></div>;

export function Badge({ tone = 'purple', children }) {
  return <span className={`badge ${tone === 'purple' ? '' : `badge-${tone}`}`}>{children}</span>;
}
export const StatusBadge = ({ status }) => {
  const s = STATUS[status] || { label: status, tone: 'gray' };
  return <Badge tone={s.tone}>{s.label}</Badge>;
};
export const PaymentBadge = ({ status }) => {
  const s = PAYMENT[status] || { label: status, tone: 'gray' };
  return <Badge tone={s.tone}>{s.label}</Badge>;
};

export function Stat({ label, value, sub, icon: Icon, accent }) {
  return (
    <div className={`card stat ${accent ? `accent-${accent}` : ''}`}>
      <div className="stat-label">{Icon && <Icon size={14} />}{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export function Field({ label, error, children, className = '', style }) {
  return (
    <label className={`field ${className}`} style={style}>
      <span>{label}</span>
      {children}
      {error && <small className="error-text">{error}</small>}
    </label>
  );
}

export function Modal({ title, onClose, children, footer, size }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${size === 'lg' ? 'modal-lg' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn btn-ghost icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Empty({ title = 'Nothing here yet', children }) {
  return (
    <div className="empty">
      <h3 style={{ color: 'var(--text-2)' }}>{title}</h3>
      {children && <p style={{ marginTop: 6 }}>{children}</p>}
    </div>
  );
}

export function ErrorAlert({ error }) {
  if (!error) return null;
  const conflicts = error.body?.details?.conflicts;
  const fields = Array.isArray(error.body?.details) ? error.body.details : null;
  return (
    <div className="alert alert-error">
      <b>{error.message}</b>
      {conflicts && (
        <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
          {conflicts.map((c) => (
            <li key={c.reference}>
              {c.reference} · {c.check_in.slice(0, 16)} → {c.check_out.slice(0, 16)} ({c.status}){c.guest_name ? ` · ${c.guest_name}` : ''}
            </li>
          ))}
        </ul>
      )}
      {fields && (
        <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
          {fields.map((f, i) => <li key={i}>{f.field}: {f.message}</li>)}
        </ul>
      )}
    </div>
  );
}

export function Pager({ page, limit, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="row" style={{ justifyContent: 'flex-end', padding: '12px 16px' }}>
      <span className="muted small">Page {page} of {pages} · {total} records</span>
      <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <button className="btn btn-secondary btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

/* ---------- Toasts ---------- */
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, type = 'info') => {
    const id = Math.random();
    setItems((xs) => [...xs, { id, message, type }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => <div key={t.id} className={`toast ${t.type}`}>{t.message}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* ---------- Data hook ---------- */
export function useAsync(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn()
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((error) => alive && setState({ data: null, error, loading: false }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}
