import { useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { EXPENSE_CATS, fmtDate, money, thisMonth, todayStr } from '../format';
import MonthPicker from '../components/MonthPicker';
import { Badge, Empty, ErrorAlert, Field, Loading, Modal, Pager, Stat, useAsync, useToast } from '../components/ui';

/** Operations expenses: Date / Category / Particulars / Amount, like the spreadsheet. */
export default function Expenses() {
  const { can } = useAuth();
  const toast = useToast();
  const [filters, setFilters] = useState({ q: '', category: '', month: thisMonth() });
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null); // {} for new, expense for edit
  const list = useAsync(() => api('/expenses', { query: { ...filters, page, limit: 25 } }), [filters, page]);
  const summary = useAsync(() => api('/expenses/summary', { query: { month: filters.month } }), [filters.month]);
  const set = (k) => (v) => { setPage(1); setFilters((f) => ({ ...f, [k]: v })); };
  const manage = can('expenses.manage');
  const owner = can('commissions.manage');
  const mayTouch = (x) => manage && !x.from_commission && (owner || !EXPENSE_CATS[x.category_code]?.ownerOnly);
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
          <h1>Operations expenses</h1>
          <p>Date, category, particulars and amount, like the spreadsheet.{owner ? '' : ' Salary and agent commission are recorded by the owner.'}</p>
        </div>
        {manage && <button className="btn btn-primary" onClick={() => setEditing({})}><Plus size={16} /> Add expense</button>}
      </div>

      <div className="grid grid-4">
        <Stat label="Total this month" value={money(summary.data?.total)} />
        <Stat label="General" value={money(byCat.general)} />
        <Stat label="Food" value={money(byCat.food)} />
        <Stat label="Agent incentive expense" value={money(byCat.agent_commission)} sub="Agent commissions released" accent="amber" />
      </div>

      <div className="card">
        <div className="card-head">
          <div className="toolbar">
            <MonthPicker value={filters.month} onChange={set('month')} />
            <div style={{ position: 'relative' }}>
              <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
              <input className="input" style={{ paddingLeft: 32, minWidth: 220 }} placeholder="Search particulars…" aria-label="Search expenses"
                value={filters.q} onChange={(e) => set('q')(e.target.value)} />
            </div>
            <select className="input" value={filters.category} onChange={(e) => set('category')(e.target.value)} aria-label="Category">
              <option value="">All categories</option>
              {Object.entries(EXPENSE_CATS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
        </div>
        <ErrorAlert error={list.error} />
        {list.loading && !list.data ? <Loading /> : list.data?.data.length === 0 ? <Empty title="No expenses this month" /> : list.data && (
          <>
            <div className="table-wrap">
              <table className="table table-fit">
                <colgroup>
                  <col style={{ width: 120 }} /><col style={{ width: 170 }} /><col /><col style={{ width: 130 }} />
                  {manage && <col style={{ width: 100 }} />}
                </colgroup>
                <thead>
                  <tr><th>Date</th><th>Category</th><th>Particulars</th><th className="right">Amount</th>{manage && <th className="right">Actions</th>}</tr>
                </thead>
                <tbody>
                  {list.data.data.map((x) => (
                    <tr key={x.id}>
                      <td data-label="Date" className="date">{fmtDate(x.expense_date)}</td>
                      <td data-label="Category"><Badge tone={EXPENSE_CATS[x.category_code]?.ownerOnly ? 'ink' : x.category_code === 'food' ? 'amber' : 'purple'}>{x.category_name}</Badge></td>
                      <td data-label="Particulars" className="cell-guest"><span className="cell-main">{x.notes || x.subcategory || x.payee || <span className="muted">—</span>}</span>{x.payee && x.notes ? <span className="cell-sub">{x.payee}</span> : null}</td>
                      <td data-label="Amount" className="right num"><b>{money(x.amount)}</b></td>
                      {manage && (
                        <td data-label="Actions">
                          {mayTouch(x) ? (
                            <div className="actions">
                              <button className="btn btn-ghost icon-btn btn-sm" onClick={() => setEditing(x)} aria-label="Edit expense"><Pencil size={15} /></button>
                              <button className="btn btn-ghost icon-btn btn-sm" onClick={() => remove(x)} aria-label="Delete expense"><Trash2 size={15} /></button>
                            </div>
                          ) : <div className="actions small muted">{x.from_commission ? 'From Commissions' : 'Owner only'}</div>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>Total{filters.category || filters.q ? ' (filtered)' : ''}</td>
                    <td data-label="Total" className="right num">{money(list.data.sum)}</td>
                    {manage && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
            <Pager page={list.data.page} limit={list.data.limit} total={list.data.total} onPage={setPage} />
          </>
        )}
      </div>

      {editing && <ExpenseForm expense={editing.id ? editing : null} owner={owner} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

function ExpenseForm({ expense, owner, onClose, onSaved }) {
  const toast = useToast();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    category: expense?.category_code || 'general',
    expense_date: expense?.expense_date || todayStr(),
    amount: expense?.amount ?? '',
    notes: expense?.notes || expense?.subcategory || '',
  });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const cats = Object.entries(EXPENSE_CATS).filter(([, v]) => owner || !v.ownerOnly);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { ...f, amount: Number(f.amount) };
    try {
      if (expense) await api(`/expenses/${expense.id}`, { method: 'PATCH', body });
      else await api('/expenses', { method: 'POST', body: { ...body, payment_method: 'cash' } });
      toast(expense ? 'Expense updated' : 'Expense added');
      onSaved();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <Modal title={expense ? 'Edit expense' : 'Add expense'} onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="expense-form" disabled={busy}>{busy ? 'Saving…' : 'Save expense'}</button></>}>
      <form id="expense-form" className="stack" onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="form-grid">
          <Field label="Date"><input type="date" className="input" value={f.expense_date} onChange={set('expense_date')} required /></Field>
          <Field label="Category">
            <select className="input" value={f.category} onChange={set('category')}>
              {cats.map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <Field label="Particulars" className="span-2">
            <input className="input" list="particulars" value={f.notes} onChange={set('notes')} placeholder="e.g. Laundry (440), Snack (150)" required maxLength={2000} />
            <datalist id="particulars">{(EXPENSE_CATS[f.category]?.subs || []).map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
          <Field label="Amount (₱)"><input type="number" step="0.01" min="0.01" className="input" value={f.amount} onChange={set('amount')} required /></Field>
        </div>
      </form>
    </Modal>
  );
}
