import { useState } from 'react';
import { Text, View } from 'react-native';
import { api } from '../api';
import { colors } from '../theme';
import { addDays, compactMoney, EXPENSE_CATS, money, todayStr } from '../format';
import { Button, Card, ErrorBox, H2, Loading, Muted, Row, Screen, Segmented, Stat, useAsync } from '../components/ui';

const PERIODS = [
  { value: 'daily', label: 'Day' }, { value: 'weekly', label: 'Week' },
  { value: 'monthly', label: 'Month' }, { value: 'annual', label: 'Year' },
];
function shift(period, date, n) {
  if (period === 'daily') return addDays(date, n);
  if (period === 'weekly') return addDays(date, 7 * n);
  const d = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + (period === 'annual' ? 12 : 1) * n);
  return d.toISOString().slice(0, 10);
}

/** Lightweight bar chart drawn with Views (no native chart dependency). */
function Bars({ data }) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.gross, d.expenses)));
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 140, gap: 4 }}>
        {data.map((d) => (
          <View key={d.start} style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 1, height: '100%' }}>
            <View style={{ flex: 1, height: `${(d.gross / max) * 100}%`, backgroundColor: colors.purple700, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
            <View style={{ flex: 1, height: `${(d.expenses / max) * 100}%`, backgroundColor: '#e6be4f', borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 4, marginTop: 6 }}>
        {data.map((d, i) => (
          <Text key={d.start} style={{ flex: 1, fontSize: 9, color: colors.muted, textAlign: 'center' }} numberOfLines={1}>
            {i % 2 === 0 ? d.label.replace('Wk ', '') : ''}
          </Text>
        ))}
      </View>
      <Row style={{ marginTop: 8, gap: 14 }}>
        <Row style={{ gap: 4 }}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.purple700 }} /><Muted style={{ fontSize: 12 }}>Gross</Muted></Row>
        <Row style={{ gap: 4 }}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#e6be4f' }} /><Muted style={{ fontSize: 12 }}>Expenses</Muted></Row>
        <Muted style={{ fontSize: 12, marginLeft: 'auto' }}>peak {compactMoney(max)}</Muted>
      </Row>
    </View>
  );
}

export default function SalesScreen() {
  const [period, setPeriod] = useState('monthly');
  const [date, setDate] = useState(todayStr());
  const { data, loading, error, reload } = useAsync(() => api('/reports/sales', { query: { period, date } }), [period, date]);
  const t = data?.totals;

  return (
    <Screen refreshing={loading && !!data} onRefresh={reload}>
      <Segmented options={PERIODS} value={period} onChange={setPeriod} />
      <Row>
        <Button small variant="secondary" icon="chevron-back" title="" onPress={() => setDate(shift(period, date, -1))} />
        <Text style={{ flex: 1, textAlign: 'center', fontWeight: '700', fontSize: 16, color: colors.ink900 }}>{data?.range.label || '…'}</Text>
        <Button small variant="secondary" icon="chevron-forward" title="" onPress={() => setDate(shift(period, date, 1))} />
      </Row>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : t && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Stat style={{ width: '47%' }} label="Gross sales" value={money(t.gross)} sub={`${t.bookings} bookings`} />
            <Stat style={{ width: '47%' }} label="Expenses" value={money(t.expenses)} accent={colors.red} />
            <Stat style={{ width: '47%' }} label="Net profit" value={money(t.net)} sub={`${(t.margin * 100).toFixed(1)}% margin`} accent={t.net >= 0 ? colors.green : colors.red} />
            <Stat style={{ width: '47%' }} label="Collected" value={money(t.collected)} accent="#d9901a" />
          </View>

          <Card style={{ gap: 12 }}>
            <H2>Trend</H2>
            <Bars data={data.trend} />
          </Card>

          <Card style={{ gap: 10 }}>
            <H2>Expenses by category</H2>
            {data.byCategory.map((c) => (
              <View key={c.code} style={{ gap: 4 }}>
                <Row style={{ justifyContent: 'space-between' }}><Muted>{EXPENSE_CATS[c.code]?.label}</Muted><Text style={{ fontWeight: '600' }}>{money(c.total)}</Text></Row>
                <View style={{ height: 6, backgroundColor: colors.purple100, borderRadius: 3 }}>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: EXPENSE_CATS[c.code]?.color, width: `${t.expenses ? (c.total / t.expenses) * 100 : 0}%` }} />
                </View>
              </View>
            ))}
          </Card>

          <Card style={{ gap: 10 }}>
            <H2>Bookings by agent</H2>
            {data.byAgent.length === 0 && <Muted>No bookings in this period.</Muted>}
            {data.byAgent.map((a) => (
              <Row key={a.agent_id ?? 'direct'} style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '600', color: colors.text }}>{a.agent_name}</Text>
                  <Muted>{a.bookings} bookings · {a.nights} nights{a.agent_id ? ` · comm. ${money(a.commission)}` : ''}</Muted>
                </View>
                <Text style={{ fontWeight: '700', color: colors.ink900 }}>{money(a.gross)}</Text>
              </Row>
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}
