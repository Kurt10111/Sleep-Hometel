import { useState } from 'react';
import { Landmark, Target, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { fmtDate, money, thisMonth, todayStr } from '../format';
import { ExpenseDonut, RevenueChart } from '../components/Charts';
import MonthPicker from '../components/MonthPicker';
import SheetSummary from '../components/SheetSummary';
import { ErrorAlert, Field, Loading, Modal, useAsync, useToast } from '../components/ui';

/** Sales Report: the spreadsheet's summary for a month, then trend, agents and expenses. */
export default function Reports() {
  const { can } = useAuth();
  const owner = can('commissions.manage');
  const [month, setMonth] = useState(thisMonth());
  const [modal, setModal] = useState(null); // 'deposit' | 'target'
  const summary = useAsync(() => api('/reports/summary', { query: { month } }), [month]);
  const sales = useAsync(() => api('/reports/sales', { query: { period: 'monthly', date: `${month}-01` } }), [month]);
  const reload = () => { summary.reload(); sales.reload(); };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Sales report</h1>
          <p>Stays are counted in the month they check in. Total sales = cash collected + balance receivable.</p>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <MonthPicker value={month} onChange={setMonth} />
          {owner && (
            <>
              <button className="btn btn-secondary" onClick={() => setModal('deposit')}><Landmark size={16} /> Bank deposits</button>
              <button className="btn btn-secondary" onClick={() => setModal('target')}><Target size={16} /> Edit target</button>
            </>
          )}
        </div>
      </div>
      <ErrorAlert error={summary.error || sales.error} />
      {summary.loading && !summary.data ? <Loading /> : summary.data && <SheetSummary data={summary.data} />}

      {sales.data && (
        <>
          <div className="grid grid-2-1">
            <div className="card">
              <div className="card-head"><h3>Sales vs. expenses</h3><span className="small muted">12 months ending {sales.data.range.label}</span></div>
              <div className="card-body"><RevenueChart data={sales.data.trend} /></div>
            </div>
            <div className="card">
              <div className="card-head"><h3>Expenses by category</h3></div>
              <div className="card-body"><ExpenseDonut data={sales.data.byCategory} /></div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>Bookings by agent</h3><span className="small muted">Commission is set per booking by the owner</span></div>
            <div className="table-wrap">
              <table className="table table-fit">
                <thead>
                  <tr><th>Agent</th><th className="right">Bookings</th><th className="right">Sales</th><th className="right">Commission</th><th className="right">Released</th></tr>
                </thead>
                <tbody>
                  {sales.data.byAgent.length === 0 && <tr><td colSpan={5} className="muted cell-guest">No bookings this month.</td></tr>}
                  {sales.data.byAgent.map((a) => (
                    <tr key={a.agent_name}>
                      <td data-label="Agent" className="cell-guest"><span className="cell-main">{a.agent_name}</span></td>
                      <td data-label="Bookings" className="right num">{a.bookings}</td>
                      <td data-label="Sales" className="right num"><b>{money(a.gross)}</b></td>
                      <td data-label="Commission" className="right num">{money(a.commission)}</td>
                      <td data-label="Released" className="right num">{money(a.released)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {modal === 'deposit' && <DepositsModal month={month} onClose={() => setModal(null)} onChanged={reload} />}
      {modal === 'target' && <TargetModal current={summary.data?.target_sales} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
    </div>
  );
}

function DepositsModal({ month, onClose, onChanged }) {
  const toast = useToast();
  const list = useAsync(() => api('/reports/deposits', { query: { month } }), [month]);
  const [f, setF] = useState({ deposit_date: todayStr(), amount: '', notes: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const add = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api('/reports/deposits', { method: 'POST', body: { ...f, amount: Number(f.amount) } });
      toast('Deposit recorded');
      setF({ ...f, amount: '', notes: '' });
      list.reload(); onChanged();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const remove = async (dep) => {
    if (!window.confirm(`Delete the ${money(dep.amount)} deposit from ${fmtDate(dep.deposit_date)}?`)) return;
    try { await api(`/reports/deposits/${dep.id}`, { method: 'DELETE' }); list.reload(); onChanged(); } catch (err) { setError(err); }
  };

  return (
    <Modal title="Bank deposits" onClose={onClose} footer={<button className="btn btn-secondary" onClick={onClose}>Done</button>}>
      <div className="stack">
        <p className="muted">Cash you put in the bank. It moves from Cash on hand to Cash in bank.</p>
        <ErrorAlert error={error} />
        <form className="form-grid" onSubmit={add}>
          <Field label="Date"><input type="date" className="input" value={f.deposit_date} onChange={(e) => setF({ ...f, deposit_date: e.target.value })} required /></Field>
          <Field label="Amount (₱)"><input type="number" min="0.01" step="0.01" className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required /></Field>
          <Field label="Notes" className="span-2"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={255} /></Field>
          <div className="span-2"><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Record deposit'}</button></div>
        </form>
        <div className="table-wrap">
          <table className="table table-fit">
            <thead><tr><th>Date</th><th>Notes</th><th className="right">Amount</th><th /></tr></thead>
            <tbody>
              {list.data?.length === 0 && <tr><td colSpan={4} className="muted cell-guest">No deposits this month.</td></tr>}
              {list.data?.map((dep) => (
                <tr key={dep.id}>
                  <td data-label="Date" className="date cell-guest"><span className="cell-main">{fmtDate(dep.deposit_date)}</span></td>
                  <td data-label="Notes">{dep.notes || <span className="muted">—</span>}</td>
                  <td data-label="Amount" className="right num"><b>{money(dep.amount)}</b></td>
                  <td data-label="Action"><div className="actions"><button className="btn btn-ghost icon-btn btn-sm" onClick={() => remove(dep)} aria-label="Delete deposit"><Trash2 size={15} /></button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

function TargetModal({ current, onClose, onSaved }) {
  const toast = useToast();
  const [amount, setAmount] = useState(current ?? '');
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    try { await api('/reports/target', { method: 'PUT', body: { amount: Number(amount) } }); toast('Target saved'); onSaved(); } catch (err) { setError(err); }
  };
  return (
    <Modal title="Monthly sales target" onClose={onClose}
      footer={<><button className="btn btn-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="target-form">Save target</button></>}>
      <form id="target-form" className="stack" onSubmit={submit}>
        <ErrorAlert error={error} />
        <Field label="Target sales per month (₱)"><input type="number" min="0" step="1" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
      </form>
    </Modal>
  );
}
