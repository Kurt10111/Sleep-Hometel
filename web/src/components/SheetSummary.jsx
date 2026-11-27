import { money } from '../format';

function Tile({ tone, label, value, sub, big }) {
  return (
    <div className={`sheet-tile tile-${tone}${big ? ' big' : ''}`}>
      <span className="sheet-label">{label}</span>
      <span className="sheet-value num">{value}</span>
      {sub && <span className="sheet-sub">{sub}</span>}
    </div>
  );
}

/** The spreadsheet's summary block for one month (data from GET /reports/summary). */
export default function SheetSummary({ data: s }) {
  const pct = Math.round((s.target_pct || 0) * 100);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="sheet-grid">
        <Tile tone="sales" label="Total sales" value={money(s.total_sales)} sub={`As of ${s.label}`} />
        <Tile tone="pay" label="Downpayment" value={money(s.downpayment)} />
        <Tile tone="pay" label="Walk-in collection" value={money(s.walkin)} />
        <Tile tone="cash" label="Total cash collected" value={money(s.total_cash_collected)} />
        <Tile tone="recv" label="Balance receivable" value={money(s.balance_receivable)} />
      </div>
      <div className="sheet-grid sheet-grid-2">
        <div className="sheet-tile tile-target">
          <span className="sheet-label">Target sales</span>
          <span className="sheet-value num">{money(s.target_sales)}</span>
          <div className="sheet-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Target reached">
            <i style={{ width: `${Math.min(pct, 100)}%` }} />
          </div>
          <span className="sheet-sub">{pct}% reached</span>
        </div>
        <Tile tone="cash" label="Total cash less expenses" value={money(s.cash_less_expenses)} />
        <Tile tone="cash" label="Cash in bank" value={money(s.cash_in_bank)} />
        <Tile tone="hand" label="Cash on hand" value={money(s.cash_on_hand)} big />
      </div>
    </div>
  );
}
