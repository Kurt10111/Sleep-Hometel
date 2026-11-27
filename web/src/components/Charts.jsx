import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { compactMoney, EXPENSE_CATS, money } from '../format';

const AXIS = { fontSize: 12, fill: '#716c7e' };
const tooltipStyle = { borderRadius: 10, border: '1px solid #e7e5ec', boxShadow: '0 8px 24px rgba(13, 11, 18,.12)', fontSize: 13 };

/** Gross vs expenses bars with a net line-like area. */
export function RevenueChart({ data, height = 300 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
        <CartesianGrid stroke="#f0eff3" vertical={false} />
        <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} interval="preserveStartEnd" />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} tickFormatter={compactMoney} width={56} />
        <Tooltip formatter={(v) => money(v)} contentStyle={tooltipStyle} cursor={{ fill: '#f5f3ff' }} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="gross" name="Gross sales" fill="#1b2a6b" radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="expenses" name="Expenses" fill="#e6be4f" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function NetTrendChart({ data, height = 220 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="netFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1b2a6b" stopOpacity={0.25} />
            <stop offset="100%" stopColor="#1b2a6b" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#f0eff3" vertical={false} />
        <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} interval="preserveStartEnd" />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} tickFormatter={compactMoney} width={56} />
        <Tooltip formatter={(v) => money(v)} contentStyle={tooltipStyle} />
        <Area type="monotone" dataKey="net" name="Net profit" stroke="#1b2a6b" strokeWidth={2} fill="url(#netFill)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function ExpenseDonut({ data, height = 240 }) {
  const rows = data.filter((d) => Number(d.total) > 0).map((d) => ({ ...d, total: Number(d.total) }));
  if (!rows.length) return <div className="empty">No expenses in this period.</div>;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={rows} dataKey="total" nameKey="name" innerRadius="58%" outerRadius="85%" paddingAngle={2} stroke="none">
          {rows.map((r) => <Cell key={r.code} fill={EXPENSE_CATS[r.code]?.color || '#ddd6fe'} />)}
        </Pie>
        <Tooltip formatter={(v) => money(v)} contentStyle={tooltipStyle} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}
