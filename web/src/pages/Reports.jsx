import { useState } from 'react';
import { ChevronLeft, ChevronRight, Receipt, TrendingUp, Wallet, Banknote } from 'lucide-react';
import { api } from '../api';
import { addDays, money, todayStr } from '../format';
import { ExpenseDonut, RevenueChart } from '../components/Charts';
import { ErrorAlert, Loading, Stat, useAsync } from '../components/ui';

const PERIODS = [
  { key: 'daily', label: 'Daily', step: (d, n) => addDays(d, n) },
  { key: 'weekly', label: 'Weekly', step: (d, n) => addDays(d, 7 * n) },
  { key: 'monthly', label: 'Monthly', step: (d, n) => shiftMonth(d, n) },
  { key: 'annual', label: 'Annual', step: (d, n) => shiftMonth(d, 12 * n) },
];
function shiftMonth(d, n) {
  const x = new Date(`${d.slice(0, 7)}-01T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + n);
  return x.toISOString().slice(0, 10);
}

export default function Reports() {
  const [period, setPeriod] = useState('monthly');
  const [date, setDate] = useState(todayStr());
  const { data, loading, error } = useAsync(() => api('/reports/sales', { query: { period, date } }), [period, date]);
  const p = PERIODS.find((x) => x.key === period);
  const t = data?.totals;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Sales & profit</h1>
          <p>Gross sales are counted on check-in date for confirmed, checked-in and completed stays.</p>
        </div>
        <div className="period-controls">
          <div className="segmented">
            {PERIODS.map((x) => <button key={x.key} className={period === x.key ? 'active' : ''} onClick={() => setPeriod(x.key)}>{x.label}</button>)}
          </div>
          <div className="period-nav">
            <button className="btn btn-secondary icon-btn" onClick={() => setDate(p.step(date, -1))} aria-label="Previous period"><ChevronLeft size={16} /></button>
            <b>{data?.range.label || '…'}</b>
            <button className="btn btn-secondary icon-btn" onClick={() => setDate(p.step(date, 1))} aria-label="Next period"><ChevronRight size={16} /></button>
          </div>
        </div>
      </div>
      <ErrorAlert error={error} />
      {loading && !data ? <Loading /> : t && (
        <>
          <div className="grid grid-4">
            <Stat icon={TrendingUp} label="Gross sales" value={money(t.gross)} sub={`${t.bookings} booking${t.bookings === 1 ? '' : 's'}`} />
            <Stat icon={Receipt} label="Expenses" value={money(t.expenses)} accent="red" />
            <Stat icon={Wallet} label="Net profit" value={money(t.net)} sub={`${(t.margin * 100).toFixed(1)}% margin`} accent={t.net >= 0 ? 'green' : 'red'} />
            <Stat icon={Banknote} label="Cash collected" value={money(t.collected)} sub={`Agent commissions ${money(t.commissions)}`} accent="amber" />
          </div>

          <div className="grid grid-2-1">
            <div className="card">
              <div className="card-head"><h3>Revenue vs. expenses</h3><span className="small muted">Trend ending {data.range.label}</span></div>
              <div className="card-body"><RevenueChart data={data.trend} /></div>
            </div>
            <div className="card">
              <div className="card-head"><h3>Expenses by category</h3></div>
              <div className="card-body"><ExpenseDonut data={data.byCategory} /></div>
            </div>
          </div>

          <div className="grid grid-2">
            <div className="card">
              <div className="card-head"><h3>Bookings by agent</h3></div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Agent</th><th className="right">Bookings</th><th className="right">Nights</th><th className="right">Gross</th><th className="right">Commission</th></tr></thead>
                  <tbody>
                    {data.byAgent.length === 0 && <tr><td colSpan={5} className="muted">No bookings in this period.</td></tr>}
                    {data.byAgent.map((a) => (
                      <tr key={a.agent_id ?? 'direct'}>
                        <td>{a.agent_name}{a.agent_id && <div className="small muted">{Number(a.commission_rate)}% rate</div>}</td>
                        <td className="right num">{a.bookings}</td>
                        <td className="right num">{a.nights}</td>
                        <td className="right num"><b>{money(a.gross)}</b></td>
                        <td className="right num">{money(a.commission)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card">
              <div className="card-head"><h3>Sales by room</h3></div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Room</th><th className="right">Bookings</th><th className="right">Gross</th><th style={{ width: '35%' }}>Share</th></tr></thead>
                  <tbody>
                    {data.byRoom.map((r) => (
                      <tr key={r.code}>
                        <td><b>{r.code}</b> <span className="muted">{r.name}</span></td>
                        <td className="right num">{r.bookings}</td>
                        <td className="right num">{money(r.gross)}</td>
                        <td>
                          <div style={{ height: 8, background: 'var(--purple-100)', borderRadius: 4 }}>
                            <div style={{ height: 8, borderRadius: 4, background: 'var(--purple-600)', width: `${t.gross ? (r.gross / t.gross) * 100 : 0}%` }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>Period breakdown</h3></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Period</th><th className="right">Gross sales</th><th className="right">Expenses</th><th className="right">Net profit</th></tr></thead>
                <tbody>
                  {[...data.trend].reverse().map((r) => (
                    <tr key={r.start}>
                      <td>{r.label}</td>
                      <td className="right num">{money(r.gross)}</td>
                      <td className="right num">{money(r.expenses)}</td>
                      <td className="right num" style={{ color: r.net < 0 ? 'var(--red)' : 'var(--ink-900)', fontWeight: 600 }}>{money(r.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
