import { useEffect, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { EXPENSE_CATS, fmtDate, METHODS, money, todayStr } from '../format';
import { Badge, Empty, ErrorAlert, Field, Loading, Modal, Pager, Stat, useAsync, useToast } from '../components/ui';

const monthStart = () => `${todayStr().slice(0, 7)}-01`;

export default function Expenses() {
  const { can } = useAuth();
  const toast = useToast();
  const [filters, setFilters] = useState({ q: '', category: '', from: monthStart(), to: todayStr() });
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // {} for new, expense for edit
  const list = useAsync(() => api('/expenses', { query: { ...filters, page, limit: 20 } }), [filters, page]);
  const summary = useAsync(() => api('/expenses/summary', { query: { from: filters.from, to: filters.to } }), [filters.from, filters.to]);
  const set = (k) => (e) => { setPage(1); setFilters((f) => ({ ...f, [k]: e.target.value })); };
  const manage = can('expenses.manage');
  const reload = () => { list.reload(); summary.reload(); };

  const remove = async (x) => {
    if (!window.confirm(`Delete this ${money(x.amount)} expense from ${fmtDate(x.expense_date)}? This cannot be undone.`)) return;
    try {
      await api(`/expenses/${x.id}`, { method: 'DELETE' });
      toast('Expense deleted');
      reload();
    } catch (e) { toast(e.message, 'error'); }
  };

  const byCat = Object.fromEntries((summary.data?.byCategory || []).map((c) => [c.code, Number(c.total)]));

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Expenses</h1>
          <p>Salaries, maintenance & operations, and bills & utilities.</p>
        </div>
        {manage && <button className="btn btn-primary" onClick={() => setEditing({})}><Plus size={16} /> Log expense</button>}
      </div>

      <div className="grid grid-4">
        <Stat label="Total for period" value={money(summary.data?.total)} sub={`${filters.from ? fmtDate(filters.from) : 'All time'} – ${filters.to ? fmtDate(filters.to) : 'today'}`} />
        {['salary', 'maintenance', 'utilities'].map((c) => (
          <Stat key={c} label={EXPENSE_CATS[c].label} value={money(byCat[c])}
            sub={summary.data?.total ? `${(((byCat[c] || 0) / summary.data.total) * 100).toFixed(0)}% of spend` : ' '} />
        ))}
      </div>

      <div className="card">
        <div className="card-head">
          <div className="toolbar">
            <div style={{ position: 'relative' }}>
              <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
              <input className="input" style={{ paddingLeft: 32, minWidth: 220 }} placeholder="Payee, receipt, notes…" value={filters.q} onChange={set('q')} />
            </div>
            <select className="input" value={filters.category} onChange={set('category')}>
              <option value="">All categories</option>
              {Object.entries(EXPENSE_CATS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <input type="date" className="input" value={filters.from} onChange={set('from')} aria-label="From" />
            <input type="date" className="input" value={filters.to} onChange={set('to')} aria-label="To" />
          </div>
          {list.data && <span className="muted small num">Filtered total <b style={{ color: 'var(--ink-900)' }}>{money(list.data.sum)}</b></span>}
        </div>
        <ErrorAlert error={list.error} />
        {list.loading && !list.data ? <Loading /> : list.data?.data.length === 0 ? <Empty title="No expenses found" /> : list.data && (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Date</th><th>Category</th><th>Payee / details</th><th>Method</th><th>Receipt</th><th className="right">Amount</th>{manage && <th />}</tr>
                </thead>
                <tbody>
                  {list.data.data.map((x) => (
                    <tr key={x.id}>
                      <td>{fmtDate(x.expense_date)}</td>
                      <td><Badge tone={x.category_code === 'salary' ? 'ink' : x.category_code === 'other' ? 'gray' : 'purple'}>{x.category_name}</Badge>
                        {x.subcategory && <div className="small muted" style={{ marginTop: 4 }}>{x.subcategory}</div>}</td>
                      <td>{x.payee || '—'}{x.room_code && <span className="muted"> · {x.room_code}</span>}
                        {x.notes && <div className="small muted">{x.notes}</div>}</td>
                      <td>{METHODS[x.payment_method]}</td>
                      <td className="small">{x.receipt_ref || '—'}</td>
                      <td className="right num"><b>{money(x.amount)}</b></td>
                      {manage && (
                        <td className="right" style={{ whiteSpace: 'nowrap' }}>
                          <button className="btn btn-ghost icon-btn btn-sm" onClick={() => setEditing(x)} aria-label="Edit"><Pencil size={15} /></button>
                          <button className="btn btn-ghost icon-btn btn-sm" onClick={() => remove(x)} aria-label="Delete"><Trash2 size={15} /></button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={list.data.page} limit={list.data.limit} total={list.data.total} onPage={setPage} />
          </>
        )}
      </div>

      {editing && <ExpenseForm expense={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

function ExpenseForm({ expense, onClose, onSaved }) {
  const toast = useToast();
  const [rooms, setRooms] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    category: expense?.category_code || 'maintenance',
    subcategory: expense?.subcategory || '',
    expense_date: expense?.expense_date || todayStr(),
    amount: expense?.amount ?? '',
    payment_method: expense?.payment_method || 'cash',
    payee: expense?.payee || '',
    receipt_ref: expense?.receipt_ref || '',
    room_id: expense?.room_id || '',
    notes: expense?.notes || '',
  });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  useEffect(() => { api('/rooms').then(setRooms).catch(() => {}); }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { ...f, amount: Number(f.amount), room_id: f.room_id ? Number(f.room_id) : null };
    try {
      if (expense) await api(`/expenses/${expense.id}`, { method: 'PATCH', body });
      else await api('/expenses', { method: 'POST', body });
      toast(expense ? 'Expense updated' : 'Expense logged');
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <Modal title={expense ? 'Edit expense' : 'Log expense'} onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="expense-form" disabled={busy}>{busy ? 'Saving…' : 'Save expense'}</button></>}>
      <form id="expense-form" className="stack" onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="form-grid">
          <Field label="Category">
            <select className="input" value={f.category} onChange={set('category')}>
              {Object.entries(EXPENSE_CATS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <Field label="Type">
            <input className="input" list="subcats" value={f.subcategory} onChange={set('subcategory')} placeholder="e.g. Electricity" />
            <datalist id="subcats">{EXPENSE_CATS[f.category].subs.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
          <Field label="Date"><input type="date" className="input" value={f.expense_date} onChange={set('expense_date')} required /></Field>
          <Field label="Amount (₱)"><input type="number" step="0.01" min="0.01" className="input" value={f.amount} onChange={set('amount')} required /></Field>
          <Field label="Payment method">
            <select className="input" value={f.payment_method} onChange={set('payment_method')}>
              {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Payee"><input className="input" value={f.payee} onChange={set('payee')} /></Field>
          <Field label="Receipt / OR no."><input className="input" value={f.receipt_ref} onChange={set('receipt_ref')} /></Field>
          <Field label="Room (optional)">
            <select className="input" value={f.room_id} onChange={set('room_id')}>
              <option value="">Whole property</option>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
            </select>
          </Field>
          <Field label="Notes" className="span-2"><textarea className="input" value={f.notes} onChange={set('notes')} /></Field>
        </div>
      </form>
    </Modal>
  );
}
